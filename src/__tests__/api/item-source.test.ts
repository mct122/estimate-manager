// Use npm test: API suites must never run against the application's real data/.
if (process.env.ISOLATED_TEST_RUN !== '1') throw new Error('Run npm test to use a fresh isolated database');

/**
 * The request phrases an AI-drafted row came from are saved with the row,
 * returned with the estimate, kept on edit and copied on duplicate.
 * Runner: node:test + node:assert/strict
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { NextRequest } from 'next/server';

import { addItemSourceColumn } from '../../lib/db';
import { POST as createEstimate } from '../../app/api/estimates/route';
import { GET as getEstimate, PUT as updateEstimate } from '../../app/api/estimates/[id]/route';
import { POST as duplicateEstimate } from '../../app/api/estimates/[id]/duplicate/route';

const BASE = 'http://localhost:3000';
function req(method: string, path: string, body?: unknown): NextRequest {
  return new NextRequest(`${BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const ctx = (id: number) => ({ params: Promise.resolve({ id: String(id) }) });

const estimate = {
  title: 'Booking site',
  client_name: 'Example Co (fictional)',
  tax_rate: 10,
  items: [
    { description: 'Booking page', quantity: 1, unit_price: 800, source: 'booking page' },
    { description: 'Same setup as before', quantity: 1, unit_price: 0, source: 'same setup as last quarter' },
    { description: 'Project management', quantity: 1, unit_price: 500 },
  ],
};

type Saved = { id: number; items: { description: string; source: string | null }[] };

describe('item source notes through the API', () => {
  it('saves, returns, keeps on edit and copies on duplicate', async () => {
    const created = await createEstimate(req('POST', '/api/estimates', estimate));
    assert.equal(created.status, 201);
    const { id } = (await created.json()) as Saved;

    const got = (await (await getEstimate(req('GET', `/api/estimates/${id}`), ctx(id))).json()) as Saved;
    assert.deepEqual(got.items.map((i) => i.source), ['booking page', 'same setup as last quarter', null]);

    const edited = { ...estimate, items: [{ ...estimate.items[0], description: 'Booking page (2 layouts)' }, estimate.items[2]] };
    const put = (await (await updateEstimate(req('PUT', `/api/estimates/${id}`, edited), ctx(id))).json()) as Saved;
    assert.deepEqual(put.items.map((i) => [i.description, i.source]), [
      ['Booking page (2 layouts)', 'booking page'],
      ['Project management', null],
    ]);

    const dup = await duplicateEstimate(req('POST', `/api/estimates/${id}/duplicate`, {}), ctx(id));
    const copy = (await dup.json()) as Saved;
    assert.notEqual(copy.id, id);
    assert.deepEqual(copy.items.map((i) => i.source), ['booking page', null]);
  });

  it('rejects a source that is not text', async () => {
    const bad = { ...estimate, items: [{ description: 'Row', quantity: 1, unit_price: 1, source: 7 }] };
    const res = await createEstimate(req('POST', '/api/estimates', bad));
    assert.equal(res.status, 400);
  });
});

describe('addItemSourceColumn', () => {
  it('adds the column to an older estimate_items table once, and skips a missing table', () => {
    const db = new DatabaseSync(':memory:');
    addItemSourceColumn(db);
    db.exec('CREATE TABLE estimate_items (id INTEGER PRIMARY KEY, description TEXT)');
    addItemSourceColumn(db);
    addItemSourceColumn(db);
    const cols = (db.prepare('PRAGMA table_info(estimate_items)').all() as { name: string }[]).map((c) => c.name);
    assert.deepEqual(cols, ['id', 'description', 'source']);
    db.close();
  });
});
