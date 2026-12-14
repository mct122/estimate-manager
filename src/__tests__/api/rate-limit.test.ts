/**
 * Live-mode protections: per-client rate limit on the AI endpoint, and the
 * security headers list. The route test points the SDK at a closed local
 * port, so it never reaches (or pays for) the real Anthropic API.
 */
process.env.ANTHROPIC_API_KEY = 'test-key-never-sent';
process.env.ANTHROPIC_BASE_URL = 'http://127.0.0.1:9';
process.env.AI_RATE_LIMIT_PER_MINUTE = '2';
delete process.env.AI_DEMO_MODE;

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { clientKey, createRateLimiter, rateLimitFromEnv } from '../../lib/rate-limit';
import { SECURITY_HEADERS } from '../../lib/security-headers';
import { DRAFT_MESSAGES } from '../../lib/ai-estimate';
import { GET as draftMode, POST as draftRoute } from '../../app/api/estimates/draft/route';

describe('createRateLimiter', () => {
  it('allows the limit per window, then reports the wait', () => {
    const limiter = createRateLimiter(2, 60_000);
    assert.deepEqual(limiter.take('a', 0), { ok: true });
    assert.deepEqual(limiter.take('a', 1_000), { ok: true });
    assert.deepEqual(limiter.take('a', 15_000), { ok: false, retryAfterSeconds: 45 });
    assert.deepEqual(limiter.take('b', 15_000), { ok: true }, 'other clients are independent');
    assert.deepEqual(limiter.take('a', 60_000), { ok: true }, 'a new window starts');
  });
  it('never asks to wait less than one second', () => {
    const limiter = createRateLimiter(1, 1_000);
    limiter.take('a', 0);
    assert.deepEqual(limiter.take('a', 999), { ok: false, retryAfterSeconds: 1 });
  });
  it('keeps memory bounded', () => {
    const limiter = createRateLimiter(1, 60_000, 3);
    for (const k of ['a', 'b', 'c', 'd', 'e']) assert.deepEqual(limiter.take(k, 0), { ok: true });
    assert.deepEqual(limiter.take('a', 1), { ok: true }, 'oldest key was evicted');
    assert.deepEqual(limiter.take('d', 70_000), { ok: true }, 'expired windows are reused');
  });
  it('reads the limit from the environment with a safe default', () => {
    assert.equal(rateLimitFromEnv({}), 10);
    assert.equal(rateLimitFromEnv({ AI_RATE_LIMIT_PER_MINUTE: '30' }), 30);
    for (const v of ['0', '-1', '1.5', 'x']) assert.equal(rateLimitFromEnv({ AI_RATE_LIMIT_PER_MINUTE: v }), 10);
  });
  it('identifies the client by the first forwarded address', () => {
    assert.equal(clientKey(new Headers({ 'x-forwarded-for': '203.0.113.5, 10.0.0.1' })), '203.0.113.5');
    assert.equal(clientKey(new Headers({ 'x-real-ip': '198.51.100.7' })), '198.51.100.7');
    assert.equal(clientKey(new Headers()), 'local');
  });
});

describe('POST /api/estimates/draft in live mode', () => {
  const req = (ip: string) => new NextRequest('http://localhost/api/estimates/draft', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify({ text: 'Landing page', lang: 'en' }),
  });

  it('reports live mode', async () => assert.deepEqual(await (await draftMode()).json(), { mode: 'claude' }));

  it('returns 429 with Retry-After after the limit, per client', async () => {
    const original = console.error;
    console.error = () => {};
    try {
      // The first two calls pass the limiter and fail at the closed port (502).
      for (let i = 0; i < 2; i++) assert.equal((await draftRoute(req('203.0.113.9'))).status, 502);
      const limited = await draftRoute(req('203.0.113.9'));
      assert.equal(limited.status, 429);
      assert.ok(Number(limited.headers.get('retry-after')) >= 1);
      assert.equal((await limited.json()).error, DRAFT_MESSAGES.en.rateLimited);
      assert.equal((await draftRoute(req('198.51.100.1'))).status, 502, 'another client is not limited');
    } finally {
      console.error = original;
    }
  });
});

describe('security headers', () => {
  const byKey = Object.fromEntries(SECURITY_HEADERS.map((h) => [h.key.toLowerCase(), h.value]));
  it('blocks framing, MIME sniffing and plugins', () => {
    assert.equal(byKey['x-frame-options'], 'DENY');
    assert.equal(byKey['x-content-type-options'], 'nosniff');
    assert.match(byKey['content-security-policy'], /frame-ancestors 'none'/);
    assert.match(byKey['content-security-policy'], /object-src 'none'/);
    assert.match(byKey['permissions-policy'], /camera=\(\)/);
    assert.ok(byKey['referrer-policy']);
  });
});
