// Use npm test: API suites must never run against the application's real data/.
if (process.env.ISOLATED_TEST_RUN !== '1') throw new Error('Run npm test to use a fresh isolated database');

/**
 * The public demo has no login, so writes are limited per client and request
 * sizes are capped. Covers the 429 path on every write route and the caps.
 */
process.env.WRITE_RATE_LIMIT_PER_MINUTE = '3';

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { POST } from '../../app/api/estimates/route';
import { PUT, DELETE } from '../../app/api/estimates/[id]/route';
import { POST as duplicate } from '../../app/api/estimates/[id]/duplicate/route';
import { PATCH } from '../../app/api/estimates/[id]/status/route';
import { writeLimitFromEnv } from '../../lib/write-limit';
import { MAX_ITEMS, MAX_NOTES_CHARS, validateBody } from '../../lib/estimate-validation';

const input = { title: 'Limit test', client_name: 'Test client', tax_rate: 10, items: [{ description: 'Item', quantity: 1, unit_price: 100 }] };
const req = (method: string, ip: string, body?: unknown) =>
  new NextRequest('http://localhost/api/estimates', {
    method,
    headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const ctx = (id: unknown) => ({ params: Promise.resolve({ id: String(id) }) });

describe('writeLimitFromEnv', () => {
  it('limits only on Vercel or when set', () => {
    assert.equal(writeLimitFromEnv({}), null, 'a local install is not limited');
    assert.equal(writeLimitFromEnv({ VERCEL: '1' }), 30);
    assert.equal(writeLimitFromEnv({ WRITE_RATE_LIMIT_PER_MINUTE: '5' }), 5);
    assert.equal(writeLimitFromEnv({ WRITE_RATE_LIMIT_PER_MINUTE: '0', VERCEL: '1' }), 30);
    assert.equal(writeLimitFromEnv({ WRITE_RATE_LIMIT_PER_MINUTE: 'x' }), null);
  });
});

describe('write rate limit', () => {
  it('returns 429 with Retry-After after the limit, per client', async () => {
    for (let i = 0; i < 3; i++) assert.equal((await POST(req('POST', '10.0.0.1', input))).status, 201);
    const limited = await POST(req('POST', '10.0.0.1', input));
    assert.equal(limited.status, 429);
    assert.equal((await limited.json()).code, 'rate_limited');
    assert.ok(Number(limited.headers.get('Retry-After')) > 0);
    assert.equal((await POST(req('POST', '10.0.0.2', input))).status, 201, 'other clients are independent');
  });

  it('covers update, delete, duplicate and status changes too', async () => {
    const created = await (await POST(req('POST', '10.0.0.3', input))).json();
    const ip = '10.0.0.4';
    for (let i = 0; i < 3; i++) assert.notEqual((await PATCH(req('PATCH', ip, { status: 'sent' }), ctx(created.id))).status, 429);
    assert.equal((await PUT(req('PUT', ip, input), ctx(created.id))).status, 429);
    assert.equal((await DELETE(req('DELETE', ip), ctx(created.id))).status, 429);
    assert.equal((await duplicate(req('POST', ip), ctx(created.id))).status, 429);
    assert.equal((await PATCH(req('PATCH', ip, { status: 'won' }), ctx(created.id))).status, 429);
  });
});

describe('size caps', () => {
  it('refuses notes over the limit', () => {
    assert.ok('data' in validateBody({ ...input, notes: 'x'.repeat(MAX_NOTES_CHARS) }));
    assert.deepEqual(validateBody({ ...input, notes: 'x'.repeat(MAX_NOTES_CHARS + 1) }), { error: 'notes_too_long' });
  });

  it('refuses more line items than the limit', () => {
    const item = input.items[0];
    assert.ok('data' in validateBody({ ...input, items: Array(MAX_ITEMS).fill(item) }));
    assert.deepEqual(validateBody({ ...input, items: Array(MAX_ITEMS + 1).fill(item) }), { error: 'too_many_items' });
  });

  it('answers 400 with the code through the API', async () => {
    const res = await POST(req('POST', '10.0.0.5', { ...input, notes: 'x'.repeat(MAX_NOTES_CHARS + 1) }));
    assert.equal(res.status, 400);
    assert.equal((await res.json()).code, 'notes_too_long');
  });
});
