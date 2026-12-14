// Use npm test: API suites must never run against the application's real data/.
if (process.env.ISOLATED_TEST_RUN !== '1') throw new Error('Run npm test to use a fresh isolated database');

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { POST } from '../../app/api/estimates/route';
import { GET, PUT, DELETE } from '../../app/api/estimates/[id]/route';
import { POST as duplicate } from '../../app/api/estimates/[id]/duplicate/route';
import { PATCH } from '../../app/api/estimates/[id]/status/route';
import { getEstimateWithItems } from '../../lib/db';

const input = { title: 'Boundary test', client_name: 'Test client', tax_rate: 10, items: [{ description: 'Item', quantity: 1, unit_price: 100 }] };
const req = (method: string, body?: unknown) => new NextRequest('http://localhost/api/estimates', { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
const ctx = (id: unknown) => ({ params: Promise.resolve({ id: String(id) }) });
async function create(body = input) {
  const response = await POST(req('POST', body));
  assert.equal(response.status, 201);
  return response.json();
}
describe('Estimate boundaries', () => {
  for (const suffix of ['abc', '.5', 'e2']) {
    for (const method of ['GET', 'PUT', 'DELETE', 'DUPLICATE', 'PATCH']) {
      it(`${method} refuses a valid ID followed by ${suffix}`, async () => {
        const source = await create();
        const context = ctx(`${source.id}${suffix}`);
        const response = method === 'GET' ? await GET(req('GET'), context)
          : method === 'PUT' ? await PUT(req('PUT', { ...input, title: 'Wrong target' }), context)
          : method === 'DELETE' ? await DELETE(req('DELETE'), context)
          : method === 'DUPLICATE' ? await duplicate(req('POST'), context)
          : await PATCH(req('PATCH', { status: 'sent' }), context);
        assert.equal(response.status, 404);
        assert.deepEqual(JSON.parse(JSON.stringify(getEstimateWithItems(source.id))), source);
      });
    }
  }
  for (const title of ['x'.repeat(200), 'x'.repeat(194) + '😀' + 'tail']) {
    it(`duplicates a maximum-length title (${title.length}) without modifying the source`, async () => {
      const source = await create({ ...input, title });
      const response = await duplicate(req('POST'), ctx(source.id));
      assert.equal(response.status, 201);
      const result = await response.json();
      assert.ok(result.title.startsWith('Copy of '));
      assert.ok(result.title.length <= 200);
      assert.ok(result.title.isWellFormed());
      const japanese = await (await duplicate(req('POST', { lang: 'ja' }), ctx(source.id))).json();
      assert.ok(japanese.title.startsWith('[複製] '));
      assert.ok(japanese.title.length <= 200);
      assert.ok(japanese.title.isWellFormed());
      assert.equal(result.total_amount, source.total_amount);
      assert.deepEqual(JSON.parse(JSON.stringify(getEstimateWithItems(source.id))), source);
      assert.equal(result.items.length, source.items.length);
    });
  }
  for (const body of [
    { ...input, items: [{ ...input.items[0], quantity: Number.MAX_SAFE_INTEGER + 1 }] },
    { ...input, items: [{ ...input.items[0], unit_price: Number.MAX_SAFE_INTEGER + 1 }] },
    { ...input, items: [{ ...input.items[0], quantity: 2, unit_price: Number.MAX_SAFE_INTEGER }] },
    { ...input, tax_rate: 0, items: [{ ...input.items[0], unit_price: Number.MAX_SAFE_INTEGER }, input.items[0]] },
    { ...input, tax_rate: 100, items: [{ ...input.items[0], unit_price: Number.MAX_SAFE_INTEGER }] },
  ]) {
    for (const method of ['POST', 'PUT']) {
      it(`${method} rejects unsafe amounts ${JSON.stringify(body.items)}`, async () => {
        const source = await create();
        const response = method === 'POST' ? await POST(req('POST', body)) : await PUT(req('PUT', body), ctx(source.id));
        assert.equal(response.status, 400);
        assert.deepEqual(JSON.parse(JSON.stringify(getEstimateWithItems(source.id))), source);
      });
    }
  }
  it('accepts the largest safe integer amount with zero tax', async () => {
    const result = await create({ ...input, tax_rate: 0, items: [{ ...input.items[0], unit_price: Number.MAX_SAFE_INTEGER }] });
    assert.equal(result.total_amount, Number.MAX_SAFE_INTEGER);
  });
});
