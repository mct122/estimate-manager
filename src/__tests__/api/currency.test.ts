if (process.env.ISOLATED_TEST_RUN !== '1') throw new Error('Use npm test: original data must never be opened');
/** Currency support (JPY / CAD): formatting, validation, saving, migration and AI drafts. */
import { before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { NextRequest } from 'next/server';
import { defaultCurrencyFor, defaultTaxRate, formatMoney, isCurrency } from '../../lib/currency';
import { formatYen } from '../../lib/i18n';
import { validateBody } from '../../lib/estimate-validation';
import { demoDraft } from '../../lib/demo-drafter';
import { draftEstimate, type ParseClient } from '../../lib/ai-estimate';

// This file gets its own empty database.
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'em-currency-'));

const body = (extra: Record<string, unknown> = {}) => ({
  title: 'Bakery site', client_name: 'Harbor Lane', tax_rate: 5,
  items: [{ description: 'Design (person-days)', quantity: 3, unit_price: 800 }], ...extra,
});
const req = (method: string, url: string, data?: unknown) =>
  new NextRequest(`http://localhost${url}`, {
    method, headers: { 'Content-Type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data),
  });
const ctx = (id: number) => ({ params: Promise.resolve({ id: String(id) }) });

describe('currency helpers', () => {
  it('formats JPY and CAD in both languages', () => {
    assert.equal(formatMoney('en', 1234567, 'CAD'), 'CA$1,234,567');
    assert.equal(formatMoney('en', 1234567, 'JPY'), '¥1,234,567');
    assert.equal(formatMoney('ja', 1234567, 'CAD'), '1,234,567 カナダドル');
    assert.equal(formatMoney('ja', 1234567), '1,234,567 円');
    assert.equal(formatYen('en', 5), '¥5', 'the old yen helper still works');
  });
  it('picks the usual tax rate and the starting currency for each language', () => {
    assert.equal(defaultTaxRate('JPY'), 10);
    assert.equal(defaultTaxRate('CAD'), 5);
    assert.equal(defaultCurrencyFor('en'), 'CAD');
    assert.equal(defaultCurrencyFor('ja'), 'JPY');
    assert.ok(isCurrency('CAD') && !isCurrency('USD') && !isCurrency(undefined));
  });
  it('validates the currency field and defaults to JPY', () => {
    const ok = validateBody(body({ currency: 'CAD' }));
    assert.ok('data' in ok && ok.data.currency === 'CAD');
    const missing = validateBody(body());
    assert.ok('data' in missing && missing.data.currency === 'JPY');
    for (const currency of ['USD', 'cad', 1, null]) {
      assert.deepEqual(validateBody(body({ currency })), { error: 'currencyはJPYかCADを指定してください' }, String(currency));
    }
  });
});

describe('saving estimates with a currency', () => {
  let routes: {
    create: typeof import('../../app/api/estimates/route').POST;
    get: typeof import('../../app/api/estimates/[id]/route').GET;
    put: typeof import('../../app/api/estimates/[id]/route').PUT;
    duplicate: typeof import('../../app/api/estimates/[id]/duplicate/route').POST;
  };
  before(async () => {
    const list = await import('../../app/api/estimates/route');
    const one = await import('../../app/api/estimates/[id]/route');
    const dup = await import('../../app/api/estimates/[id]/duplicate/route');
    routes = { create: list.POST, get: one.GET, put: one.PUT, duplicate: dup.POST };
  });
  beforeEach(async () => {
    const db = (await import('../../lib/db')).default();
    db.exec('DELETE FROM estimate_items; DELETE FROM estimates;');
  });

  it('stores CAD, computes GST, and keeps the currency on update and duplicate', async () => {
    const created = await (await routes.create(req('POST', '/api/estimates', body({ currency: 'CAD' })))).json();
    assert.equal(created.currency, 'CAD');
    assert.equal(created.subtotal, 2400);
    assert.equal(created.tax_amount, 120);
    assert.equal(created.total_amount, 2520);

    // An update that leaves currency out keeps CAD.
    const updated = await (await routes.put(req('PUT', `/api/estimates/${created.id}`, body({ title: 'Renamed' })), ctx(created.id))).json();
    assert.equal(updated.currency, 'CAD');
    assert.equal(updated.title, 'Renamed');

    const copy = await (await routes.duplicate(req('POST', `/api/estimates/${created.id}/duplicate`), ctx(created.id))).json();
    const copied = await (await routes.get(req('GET', `/api/estimates/${copy.id}`), ctx(copy.id))).json();
    assert.equal(copied.currency, 'CAD');

    const switched = await (await routes.put(req('PUT', `/api/estimates/${created.id}`, body({ currency: 'JPY', tax_rate: 10 })), ctx(created.id))).json();
    assert.equal(switched.currency, 'JPY');
  });

  it('rejects an unknown currency without saving', async () => {
    const response = await routes.create(req('POST', '/api/estimates', body({ currency: 'EUR' })));
    assert.equal(response.status, 400);
    const db = (await import('../../lib/db')).default();
    assert.deepEqual({ ...db.prepare('SELECT COUNT(*) AS n FROM estimates').get() }, { n: 0 });
  });

  it('refuses an invalid currency even in direct SQL', async () => {
    const db = (await import('../../lib/db')).default();
    assert.throws(() => db.prepare("INSERT INTO estimates (title, client_name, currency) VALUES ('a', 'b', 'USD')").run(), /CHECK/);
  });
});

describe('currency column migration', () => {
  it('adds currency to an older estimates table and marks old rows as JPY', async () => {
    const { addCurrencyColumn } = await import('../../lib/db');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'em-cur-mig-'));
    const db = new DatabaseSync(path.join(dir, 'old.db'));
    db.exec(`CREATE TABLE estimates (id INTEGER PRIMARY KEY, title TEXT NOT NULL, client_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft', tax_rate REAL NOT NULL DEFAULT 10, notes TEXT, total_amount INTEGER NOT NULL DEFAULT 0);
      INSERT INTO estimates (title, client_name) VALUES ('Old', 'Client');`);
    addCurrencyColumn(db);
    addCurrencyColumn(db); // running again is a no-op
    assert.deepEqual({ ...db.prepare('SELECT currency FROM estimates').get() }, { currency: 'JPY' });
    assert.throws(() => db.prepare("UPDATE estimates SET currency = 'USD'").run(), /CHECK/);
    db.close();
  });
  it('does nothing when the table does not exist yet', async () => {
    const { addCurrencyColumn } = await import('../../lib/db');
    const db = new DatabaseSync(':memory:');
    addCurrencyColumn(db);
    assert.equal(db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'estimates'").get(), undefined);
    db.close();
  });
});

describe('AI drafts in CAD', () => {
  const text = 'We need a 5-page corporate site with a contact form and 6 months of maintenance.';
  it('demo mode prices CAD at 1/100 of the yen table with the same quantities', () => {
    const jpy = demoDraft(text, 'en', 'JPY');
    const cad = demoDraft(text, 'en', 'CAD');
    assert.deepEqual(cad.items.map((i) => i.quantity), jpy.items.map((i) => i.quantity));
    assert.deepEqual(cad.items.map((i) => i.unit_price), jpy.items.map((i) => i.unit_price / 100));
    assert.ok(cad.items.every((i) => Number.isInteger(i.unit_price)));
  });
  it('the draft API takes the currency', async () => {
    const { POST } = await import('../../app/api/estimates/draft/route');
    const prev = process.env.AI_DEMO_MODE;
    process.env.AI_DEMO_MODE = '1';
    try {
      const cad = await (await POST(req('POST', '/api/estimates/draft', { text, lang: 'en', currency: 'CAD' }))).json();
      const jpy = await (await POST(req('POST', '/api/estimates/draft', { text, lang: 'en' }))).json();
      assert.equal(cad.draft.items[0].unit_price * 100, jpy.draft.items[0].unit_price);
    } finally {
      if (prev === undefined) delete process.env.AI_DEMO_MODE; else process.env.AI_DEMO_MODE = prev;
    }
  });
  it('live mode tells Claude the currency (fake client, no API call)', async () => {
    let sent: { messages: { content: string }[]; system: string } | undefined;
    const client = { beta: { messages: { parse: async (params: never) => {
      sent = params;
      return { stop_reason: 'end_turn', model: 'fake', parsed_output: { title: 'T', client_name: '', items: [{ description: 'D', quantity: 1, unit_price: 900 }], assumptions: [] } };
    } } } } as unknown as ParseClient;
    const result = await draftEstimate('A site', { client, lang: 'en', currency: 'CAD', env: {} });
    assert.equal(result.draft.items[0].unit_price, 900);
    assert.ok(sent!.messages[0].content.includes('<currency>CAD</currency>'));
    assert.match(sent!.system, /for CAD use typical Canadian market rates/);
  });
});
