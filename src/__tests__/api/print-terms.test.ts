if (process.env.ISOLATED_TEST_RUN !== '1') throw new Error('Use npm test: original data must never be opened');
/** Printed estimate terms: validity period ("Valid until") and payment terms, with CAD/GST and JPY/consumption tax totals. */
import { before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { NextRequest } from 'next/server';
import {
  DEFAULT_VALID_DAYS, PAYMENT_TERMS, defaultPaymentTerms, isPaymentTerms, isValidDays, validUntil,
} from '../../lib/estimate-terms';
import { validateBody } from '../../lib/estimate-validation';
import { MESSAGES } from '../../lib/i18n';

// This file gets its own empty database.
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'em-terms-'));

const body = (extra: Record<string, unknown> = {}) => ({
  title: 'E-commerce site', client_name: 'Northwind Trading Inc.', currency: 'CAD', tax_rate: 5,
  items: [{ description: 'Payment integration (person-days)', quantity: 5, unit_price: 850 }], ...extra,
});
const req = (method: string, url: string, data?: unknown) =>
  new NextRequest(`http://localhost${url}`, {
    method, headers: { 'Content-Type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data),
  });
const ctx = (id: number) => ({ params: Promise.resolve({ id: String(id) }) });
const addDays = (iso: string, days: number) =>
  new Date(Date.parse(iso.slice(0, 10) + 'T00:00:00Z') + days * 86_400_000).toISOString().slice(0, 10);

describe('estimate terms helpers', () => {
  it('valid until is the printed issue date plus the period, across month and year ends', () => {
    assert.equal(validUntil('2026-12-14T23:30:00Z', 30), '2027-01-13');
    assert.equal(validUntil('2026-12-14T00:00:00Z', 1), '2026-12-15');
    assert.equal(validUntil('2028-02-01T09:00:00Z', 30), '2028-03-02', 'leap year');
    assert.equal(validUntil('not a date', 30), '');
  });
  it('defaults follow the currency: Net 30 for CAD, end of the following month for JPY', () => {
    assert.equal(DEFAULT_VALID_DAYS, 30);
    assert.equal(defaultPaymentTerms('CAD'), 'net30');
    assert.equal(defaultPaymentTerms('JPY'), 'month_end_next');
  });
  it('accepts 1-365 whole days and only known payment terms', () => {
    for (const ok of [1, 30, 365]) assert.ok(isValidDays(ok), String(ok));
    for (const bad of [0, 366, 1.5, '30', null, -1, Number.NaN]) assert.ok(!isValidDays(bad), String(bad));
    for (const code of PAYMENT_TERMS) assert.ok(isPaymentTerms(code), code);
    assert.ok(!isPaymentTerms('net90'));
    assert.ok(!isPaymentTerms(30));
  });
  it('every payment term has an English and a Japanese label', () => {
    assert.equal(MESSAGES.en['terms.net30'], 'Net 30');
    assert.equal(MESSAGES.ja['terms.month_end_next'], '月末締め翌月末払い');
    for (const code of PAYMENT_TERMS) {
      assert.ok(MESSAGES.en[`terms.${code}`], code);
      assert.ok(MESSAGES.ja[`terms.${code}`], code);
    }
  });
  it('the issuer is a fictional demo company with an example.com address and a demo GST/HST number', () => {
    for (const lang of ['en', 'ja'] as const) {
      assert.match(MESSAGES[lang]['issuer.name'], /Northshore Web Studio.*(demo|デモ)/);
      assert.match(MESSAGES[lang]['issuer.email'], /@example\.com$/);
      assert.match(MESSAGES[lang]['issuer.address'], /fictional|架空/);
      assert.match(MESSAGES[lang]['issuer.gstNumber'], /^123456789 RT0001.*(demo|デモ)/, 'GST/HST number is a labelled demo value');
    }
    assert.equal(MESSAGES.en['issuer.gstLabel'], 'GST/HST No.');
    assert.equal(MESSAGES.ja['issuer.gstLabel'], 'GST/HST 登録番号');
  });
  it('validation leaves the terms undefined when they are not sent', () => {
    const result = validateBody(body());
    assert.ok('data' in result);
    assert.equal(result.data.valid_days, undefined);
    assert.equal(result.data.payment_terms, undefined);
    assert.deepEqual(validateBody(body({ valid_days: 0 })), { error: 'valid_days_invalid' });
    assert.deepEqual(validateBody(body({ payment_terms: 'net90' })), { error: 'payment_terms_invalid' });
  });
});

describe('saving estimates with terms', () => {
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

  it('a CAD estimate: GST 5%, valid for 30 days, Net 30', async () => {
    const response = await routes.create(req('POST', '/api/estimates', body({
      items: [
        { description: 'UI design (person-days)', quantity: 4, unit_price: 750 },
        { description: 'Payment integration (person-days)', quantity: 5, unit_price: 850 },
        { description: 'Admin dashboard (person-days)', quantity: 6, unit_price: 800 },
      ],
    })));
    assert.equal(response.status, 201);
    const created = await response.json();
    // 3,000 + 4,250 + 4,800 = 12,050; GST 602.5 -> 603; total 12,653
    assert.equal(created.subtotal, 12050);
    assert.equal(created.tax_amount, 603);
    assert.equal(created.pst_amount, 0);
    assert.equal(created.total_amount, 12653);
    assert.equal(created.valid_days, 30);
    assert.equal(created.payment_terms, 'net30');
    assert.equal(created.valid_until, addDays(created.created_at, 30));
  });

  it('a JPY estimate: consumption tax 10%, valid for 30 days, end of the following month', async () => {
    const created = await (await routes.create(req('POST', '/api/estimates', body({
      currency: 'JPY', tax_rate: 10, items: [{ description: 'Design', quantity: 3, unit_price: 50000 }],
    })))).json();
    assert.equal(created.subtotal, 150000);
    assert.equal(created.tax_amount, 15000);
    assert.equal(created.total_amount, 165000);
    assert.equal(created.payment_terms, 'month_end_next');
    assert.equal(created.valid_until, addDays(created.created_at, 30));
  });

  it('stores custom terms, keeps them on an update that leaves them out, and copies them', async () => {
    const created = await (await routes.create(req('POST', '/api/estimates', body({ valid_days: 14, payment_terms: 'net15' })))).json();
    assert.equal(created.valid_days, 14);
    assert.equal(created.payment_terms, 'net15');
    assert.equal(created.valid_until, addDays(created.created_at, 14));

    const kept = await (await routes.put(req('PUT', `/api/estimates/${created.id}`, body({ title: 'Renamed' })), ctx(created.id))).json();
    assert.equal(kept.valid_days, 14);
    assert.equal(kept.payment_terms, 'net15');

    const changed = await (await routes.put(req('PUT', `/api/estimates/${created.id}`, body({ valid_days: 60, payment_terms: 'due_on_receipt' })), ctx(created.id))).json();
    assert.equal(changed.valid_days, 60);
    assert.equal(changed.payment_terms, 'due_on_receipt');
    assert.equal(changed.valid_until, addDays(changed.created_at, 60));

    const copy = await (await routes.duplicate(req('POST', `/api/estimates/${created.id}/duplicate`), ctx(created.id))).json();
    assert.equal(copy.valid_days, 60);
    assert.equal(copy.payment_terms, 'due_on_receipt');
    assert.equal(copy.valid_until, addDays(copy.created_at, 60));
  });

  it('rejects invalid terms with a stable code and saves nothing', async () => {
    for (const [extra, code] of [
      [{ valid_days: 0 }, 'valid_days_invalid'],
      [{ valid_days: 366 }, 'valid_days_invalid'],
      [{ valid_days: 7.5 }, 'valid_days_invalid'],
      [{ valid_days: '30' }, 'valid_days_invalid'],
      [{ payment_terms: 'net90' }, 'payment_terms_invalid'],
    ] as const) {
      const response = await routes.create(req('POST', '/api/estimates', body(extra)));
      assert.equal(response.status, 400, JSON.stringify(extra));
      assert.equal((await response.json()).code, code);
    }
    const db = (await import('../../lib/db')).default();
    assert.deepEqual({ ...db.prepare('SELECT COUNT(*) AS n FROM estimates').get() }, { n: 0 });
    assert.throws(() => db.prepare("INSERT INTO estimates (title, client_name, payment_terms) VALUES ('a', 'b', 'net90')").run(), /CHECK/);
    assert.throws(() => db.prepare("INSERT INTO estimates (title, client_name, valid_days) VALUES ('a', 'b', 0)").run(), /CHECK/);
  });
});

describe('terms column migration', () => {
  it('adds valid_days and payment_terms to older tables, with JPY rows on Japanese terms', async () => {
    const { addTermsColumns } = await import('../../lib/db');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'em-terms-mig-'));
    const db = new DatabaseSync(path.join(dir, 'old.db'));
    db.exec(`CREATE TABLE estimates (id INTEGER PRIMARY KEY, title TEXT NOT NULL, client_name TEXT NOT NULL,
      currency TEXT NOT NULL DEFAULT 'JPY', tax_rate REAL NOT NULL DEFAULT 10, total_amount INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT '2026-12-01T00:00:00Z');
      INSERT INTO estimates (title, client_name, currency) VALUES ('Old JPY', 'A', 'JPY'), ('Old CAD', 'B', 'CAD');`);
    addTermsColumns(db);
    addTermsColumns(db); // running again is a no-op
    const rows = db.prepare('SELECT title, valid_days, payment_terms FROM estimates ORDER BY id').all().map((r) => ({ ...r }));
    assert.deepEqual(rows, [
      { title: 'Old JPY', valid_days: 30, payment_terms: 'month_end_next' },
      { title: 'Old CAD', valid_days: 30, payment_terms: 'net30' },
    ]);
    assert.throws(() => db.prepare("UPDATE estimates SET payment_terms = 'net90'").run(), /CHECK/);
    db.close();
  });
  it('does nothing when the table does not exist yet', async () => {
    const { addTermsColumns } = await import('../../lib/db');
    const db = new DatabaseSync(':memory:');
    addTermsColumns(db);
    assert.equal(db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'estimates'").get(), undefined);
    db.close();
  });
});
