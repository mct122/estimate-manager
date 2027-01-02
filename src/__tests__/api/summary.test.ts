if (process.env.ISOLATED_TEST_RUN !== '1') throw new Error('Use npm test: original data must never be opened');
/** Pipeline summary above the list: won this month, awaiting reply, win rate, per currency. */
import { before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { NextRequest } from 'next/server';
import { monthKey, pipelineSummary, winRate } from '../../lib/summary';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'em-summary-'));

const body = (title: string, currency: 'CAD' | 'JPY', unit_price: number) => ({
  title, client_name: 'Summary Client', currency, tax_rate: currency === 'CAD' ? 5 : 10,
  items: [{ description: 'Work (person-days)', quantity: 1, unit_price }],
});
const req = (method: string, url: string, data?: unknown) =>
  new NextRequest(`http://localhost${url}`, {
    method, headers: { 'Content-Type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data),
  });
const ctx = (id: number) => ({ params: Promise.resolve({ id: String(id) }) });

describe('summary helpers', () => {
  it('computes the win rate from decided estimates only', () => {
    assert.equal(winRate(0, 0), null);
    assert.equal(winRate(2, 1), 67);
    assert.equal(winRate(1, 1), 50);
    assert.equal(winRate(0, 3), 0);
  });
  it('uses the UTC calendar month', () => {
    assert.equal(monthKey(new Date('2026-12-31T23:59:59Z')), '2026-12');
    assert.equal(monthKey(new Date('2027-01-01T00:00:00Z')), '2027-01');
  });
});

describe('GET /api/estimates/summary', () => {
  let api: {
    create: typeof import('../../app/api/estimates/route').POST;
    status: typeof import('../../app/api/estimates/[id]/status/route').PATCH;
    summary: typeof import('../../app/api/estimates/summary/route').GET;
  };
  let db: DatabaseSync;
  before(async () => {
    const list = await import('../../app/api/estimates/route');
    const status = await import('../../app/api/estimates/[id]/status/route');
    const summary = await import('../../app/api/estimates/summary/route');
    api = { create: list.POST, status: status.PATCH, summary: summary.GET };
    db = (await import('../../lib/db')).default();
  });
  beforeEach(() => db.exec('DELETE FROM estimate_items; DELETE FROM estimates;'));

  const make = async (title: string, currency: 'CAD' | 'JPY', price: number, status?: string) => {
    const created = await (await api.create(req('POST', '/api/estimates', body(title, currency, price)))).json();
    if (status) await api.status(req('PATCH', `/api/estimates/${created.id}/status`, { status }), ctx(created.id));
    return created.id as number;
  };
  const get = async (query = '') => (await api.summary(req('GET', `/api/estimates/summary${query}`))).json();

  it('returns nothing for an empty database', async () => {
    assert.deepEqual(await get(), []);
  });

  it('keeps each currency separate, CAD first, with tax-inclusive totals', async () => {
    await make('CAD won', 'CAD', 1000, 'won');      // 1,050
    await make('CAD sent', 'CAD', 2000, 'sent');    // 2,100
    await make('CAD sent 2', 'CAD', 100, 'sent');   // 105
    await make('CAD lost', 'CAD', 500, 'lost');
    await make('CAD draft', 'CAD', 900);
    await make('JPY won', 'JPY', 10000, 'won');     // 11,000
    const [cad, jpy] = await get();
    assert.equal(cad.currency, 'CAD');
    assert.deepEqual(cad.won_this_month, { amount: 1050, count: 1 });
    assert.deepEqual(cad.pending, { amount: 2205, count: 2 });
    assert.equal(cad.won_count, 1);
    assert.equal(cad.lost_count, 1);
    assert.equal(cad.win_rate, 50);
    assert.equal(jpy.currency, 'JPY');
    assert.deepEqual(jpy.won_this_month, { amount: 11000, count: 1 });
    assert.deepEqual(jpy.pending, { amount: 0, count: 0 });
    assert.equal(jpy.win_rate, 100);
    assert.equal(cad.month, new Date().toISOString().slice(0, 7));
  });

  it('counts a win in the month it was won, not later months', async () => {
    const id = await make('Old win', 'CAD', 1000, 'won');
    db.prepare("UPDATE estimates SET won_at = '2026-10-15T10:00:00Z' WHERE id = ?").run(id);
    const [cad] = pipelineSummary(db, { now: new Date('2026-12-14T00:00:00Z') });
    assert.deepEqual(cad.won_this_month, { amount: 0, count: 0 });
    assert.equal(cad.win_rate, 100, 'older wins still count toward the win rate');
    const [october] = pipelineSummary(db, { now: new Date('2026-10-01T00:00:00Z') });
    assert.deepEqual(october.won_this_month, { amount: 1050, count: 1 });
  });

  it('sets won_at when won, keeps it on a repeated "won", and clears it otherwise', async () => {
    const id = await make('Deal', 'CAD', 1000, 'won');
    const wonAt = () => (db.prepare('SELECT won_at FROM estimates WHERE id = ?').get(id) as { won_at: string | null }).won_at;
    db.prepare("UPDATE estimates SET won_at = '2026-11-02T00:00:00Z' WHERE id = ?").run(id);
    await api.status(req('PATCH', `/api/estimates/${id}/status`, { status: 'won' }), ctx(id));
    assert.equal(wonAt(), '2026-11-02T00:00:00Z', 'choosing won again keeps the original date');
    await api.status(req('PATCH', `/api/estimates/${id}/status`, { status: 'sent' }), ctx(id));
    assert.equal(wonAt(), null);
    await api.status(req('PATCH', `/api/estimates/${id}/status`, { status: 'won' }), ctx(id));
    assert.match(wonAt()!, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  });

  it('splits out sent estimates already past their last valid day, by the same rule as the list hint', async () => {
    const { expiryOf } = await import('../../lib/estimate-terms');
    const now = new Date('2026-12-29T09:00:00Z');
    const expired = await make('Expired', 'CAD', 1000, 'sent');      // 1,050, valid to 12-11
    const lastDay = await make('Last day', 'CAD', 2000, 'sent');     // 2,100, valid to 12-29 (still valid today)
    const fresh = await make('Fresh', 'CAD', 100, 'sent');           // 105, created today
    const wonOld = await make('Won old', 'CAD', 500, 'won');         // decided: never "expired pending"
    const set = db.prepare('UPDATE estimates SET created_at = ?, valid_days = ? WHERE id = ?');
    set.run('2026-11-11T23:00:00Z', 30, expired);
    set.run('2026-11-29T05:00:00Z', 30, lastDay);
    set.run('2026-12-29T01:00:00Z', 30, fresh);
    set.run('2026-01-01T00:00:00Z', 30, wonOld);
    const [cad] = pipelineSummary(db, { now });
    assert.deepEqual(cad.pending, { amount: 3255, count: 3 });
    assert.deepEqual(cad.pending_expired, { amount: 1050, count: 1 });
    // The SQL count matches the list's per-row hint.
    const rows = db.prepare('SELECT status, created_at, valid_days FROM estimates').all() as {
      status: string; created_at: string; valid_days: number;
    }[];
    const hinted = rows.filter((r) => expiryOf(r, '2026-12-29')?.kind === 'expired').length;
    assert.equal(hinted, cad.pending_expired.count);
    // One day later the "last day" estimate joins it.
    const [next] = pipelineSummary(db, { now: new Date('2026-12-30T00:00:00Z') });
    assert.deepEqual(next.pending_expired, { amount: 3150, count: 2 });
  });

  it('splits out sent estimates whose last valid day is within 7 days, by the same rule as the list hint', async () => {
    const { expiryOf } = await import('../../lib/estimate-terms');
    const today = '2026-12-29';
    const set = db.prepare('UPDATE estimates SET created_at = ?, valid_days = ? WHERE id = ?');
    const lastDay = await make('Last day', 'CAD', 1000, 'sent');     // 1,050, valid to 12-29 (0 days left)
    const inWeek = await make('In a week', 'CAD', 2000, 'sent');     // 2,100, valid to 01-05 (7 days left)
    const later = await make('Later', 'CAD', 100, 'sent');           // 105, valid to 01-06 (8 days left)
    const gone = await make('Gone', 'CAD', 500, 'sent');             // 525, valid to 12-28 (expired, not "soon")
    const wonSoon = await make('Won soon', 'CAD', 700, 'won');       // decided: never counted
    set.run('2026-11-29T05:00:00Z', 30, lastDay);
    set.run('2026-12-06T10:00:00Z', 30, inWeek);
    set.run('2026-12-07T10:00:00Z', 30, later);
    set.run('2026-11-28T10:00:00Z', 30, gone);
    set.run('2026-12-06T10:00:00Z', 30, wonSoon);
    const [cad] = pipelineSummary(db, { now: new Date(today + 'T22:00:00Z') });
    assert.deepEqual(cad.pending_soon, { amount: 3150, count: 2 });
    assert.deepEqual(cad.pending_expired, { amount: 525, count: 1 });
    const rows = db.prepare('SELECT status, created_at, valid_days FROM estimates').all() as {
      status: string; created_at: string; valid_days: number;
    }[];
    assert.equal(rows.filter((r) => expiryOf(r, today)?.kind === 'soon').length, cad.pending_soon.count);
  });

  it('reports no expired amount when nothing is past its date', async () => {
    await make('New', 'JPY', 1000, 'sent');
    const [jpy] = await get();
    assert.deepEqual(jpy.pending_expired, { amount: 0, count: 0 });
    assert.deepEqual(jpy.pending_soon, { amount: 0, count: 0 });
  });

  it('narrows to one currency and rejects unknown ones', async () => {
    await make('CAD', 'CAD', 1000, 'sent');
    await make('JPY', 'JPY', 1000, 'sent');
    const only = await get('?currency=JPY');
    assert.deepEqual(only.map((r: { currency: string }) => r.currency), ['JPY']);
    const bad = await api.summary(req('GET', '/api/estimates/summary?currency=USD'));
    assert.equal(bad.status, 400);
  });

  it('backfills won_at for estimates won before the column existed', async () => {
    const { addWonAtColumn } = await import('../../lib/db');
    const old = new DatabaseSync(':memory:');
    old.exec("CREATE TABLE estimates (id INTEGER PRIMARY KEY, status TEXT, updated_at TEXT)");
    old.exec("INSERT INTO estimates VALUES (1, 'won', '2026-11-30T12:00:00Z'), (2, 'sent', '2026-12-01T00:00:00Z')");
    addWonAtColumn(old);
    addWonAtColumn(old); // a second run changes nothing
    const rows = old.prepare('SELECT id, won_at FROM estimates ORDER BY id').all() as { id: number; won_at: string | null }[];
    assert.deepEqual(rows.map((r) => r.won_at), ['2026-11-30T12:00:00Z', null]);
  });
});
