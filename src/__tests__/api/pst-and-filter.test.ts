if (process.env.ISOLATED_TEST_RUN !== '1') throw new Error('Use npm test: original data must never be opened');
/** BC PST (second tax line) and the list's currency filter. */
import { before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { NextRequest } from 'next/server';
import { BC_PST_RATE, taxLines } from '../../lib/currency';
import { validateBody } from '../../lib/estimate-validation';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'em-pst-'));

const body = (extra: Record<string, unknown> = {}) => ({
  title: 'Scheduling rollout', client_name: 'Maple & Pine', currency: 'CAD', tax_rate: 5,
  items: [{ description: 'Software licences (seats)', quantity: 10, unit_price: 123 }], ...extra,
});
const req = (method: string, url: string, data?: unknown) =>
  new NextRequest(`http://localhost${url}`, {
    method, headers: { 'Content-Type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data),
  });
const ctx = (id: number) => ({ params: Promise.resolve({ id: String(id) }) });

describe('tax lines', () => {
  it('rounds GST and PST separately, as printed', () => {
    // 1,230 x 5% = 61.5 -> 62; x 7% = 86.1 -> 86
    assert.deepEqual(taxLines(1230, 5, BC_PST_RATE), { tax_amount: 62, pst_amount: 86, total_amount: 1378 });
    assert.deepEqual(taxLines(1000, 10), { tax_amount: 100, pst_amount: 0, total_amount: 1100 });
  });
  it('validates pst_rate and defaults it to 0', () => {
    const ok = validateBody(body({ pst_rate: 7 }));
    assert.ok('data' in ok && ok.data.pst_rate === 7);
    const missing = validateBody(body());
    assert.ok('data' in missing && missing.data.pst_rate === 0);
    for (const pst_rate of [-1, 101, '7', null, Number.NaN]) {
      assert.deepEqual(validateBody(body({ pst_rate })), { error: 'pst_rateは0〜100の数値を指定してください' }, String(pst_rate));
    }
  });
});

describe('saving PST and filtering by currency', () => {
  let api: {
    list: typeof import('../../app/api/estimates/route').GET;
    create: typeof import('../../app/api/estimates/route').POST;
    put: typeof import('../../app/api/estimates/[id]/route').PUT;
    duplicate: typeof import('../../app/api/estimates/[id]/duplicate/route').POST;
    get: typeof import('../../app/api/estimates/[id]/route').GET;
  };
  before(async () => {
    const list = await import('../../app/api/estimates/route');
    const one = await import('../../app/api/estimates/[id]/route');
    const dup = await import('../../app/api/estimates/[id]/duplicate/route');
    api = { list: list.GET, create: list.POST, put: one.PUT, duplicate: dup.POST, get: one.GET };
  });
  beforeEach(async () => {
    (await import('../../lib/db')).default().exec('DELETE FROM estimate_items; DELETE FROM estimates;');
  });

  it('stores PST, returns it as its own line, and keeps it on update and duplicate', async () => {
    const created = await (await api.create(req('POST', '/api/estimates', body({ pst_rate: 7 })))).json();
    assert.equal(created.pst_rate, 7);
    assert.equal(created.subtotal, 1230);
    assert.equal(created.tax_amount, 62);
    assert.equal(created.pst_amount, 86);
    assert.equal(created.total_amount, 1378);

    const renamed = await (await api.put(req('PUT', `/api/estimates/${created.id}`, body({ title: 'Renamed' })), ctx(created.id))).json();
    assert.equal(renamed.pst_rate, 7, 'an update without pst_rate keeps it');
    assert.equal(renamed.total_amount, 1378);

    const copy = await (await api.duplicate(req('POST', `/api/estimates/${created.id}/duplicate`), ctx(created.id))).json();
    const copied = await (await api.get(req('GET', `/api/estimates/${copy.id}`), ctx(copy.id))).json();
    assert.equal(copied.pst_rate, 7);
    assert.equal(copied.pst_amount, 86);

    const cleared = await (await api.put(req('PUT', `/api/estimates/${created.id}`, body({ pst_rate: 0 })), ctx(created.id))).json();
    assert.equal(cleared.pst_amount, 0);
    assert.equal(cleared.total_amount, 1292);
  });

  it('filters the list by currency and rejects an unknown one', async () => {
    await api.create(req('POST', '/api/estimates', body()));
    await api.create(req('POST', '/api/estimates', body({ title: 'Tokyo site', currency: 'JPY', tax_rate: 10 })));
    const cad = await (await api.list(req('GET', '/api/estimates?currency=CAD'))).json();
    assert.deepEqual(cad.map((e: { title: string }) => e.title), ['Scheduling rollout']);
    const jpy = await (await api.list(req('GET', '/api/estimates?currency=JPY&status=draft'))).json();
    assert.deepEqual(jpy.map((e: { title: string }) => e.title), ['Tokyo site']);
    const all = await (await api.list(req('GET', '/api/estimates'))).json();
    assert.equal(all.length, 2);
    const bad = await api.list(req('GET', '/api/estimates?currency=EUR'));
    assert.equal(bad.status, 400);
  });

  it('refuses an out-of-range PST in direct SQL', async () => {
    const db = (await import('../../lib/db')).default();
    assert.throws(() => db.prepare("INSERT INTO estimates (title, client_name, pst_rate) VALUES ('a', 'b', 101)").run(), /CHECK/);
  });
});

describe('PST column migration', () => {
  it('adds pst_rate = 0 to an older table, once', async () => {
    const { addPstColumn } = await import('../../lib/db');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'em-pst-mig-'));
    const db = new DatabaseSync(path.join(dir, 'old.db'));
    db.exec(`CREATE TABLE estimates (id INTEGER PRIMARY KEY, title TEXT NOT NULL, client_name TEXT NOT NULL, tax_rate REAL NOT NULL DEFAULT 10);
      INSERT INTO estimates (title, client_name) VALUES ('Old', 'Client');`);
    addPstColumn(db);
    addPstColumn(db);
    assert.deepEqual({ ...db.prepare('SELECT pst_rate FROM estimates').get() }, { pst_rate: 0 });
    db.close();
    const empty = new DatabaseSync(':memory:');
    addPstColumn(empty);
    empty.close();
  });
});
