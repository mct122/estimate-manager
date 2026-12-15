// Use npm test: API suites must never run against the application's real data/.
if (process.env.ISOLATED_TEST_RUN !== '1') throw new Error('Run npm test to use a fresh isolated database');

/** Local model (Ollama / OpenAI-compatible) provider, with fake fetch and a fake local HTTP server only. */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'local-model-db-'));
delete process.env.ANTHROPIC_API_KEY;

import {
  DRAFT_JSON_SCHEMA, DraftError, OLLAMA_DEFAULTS, SYSTEM_PROMPT,
  draftEstimate, localModelConfig, readChatCompletion, resolveMode,
} from '../../lib/ai-estimate';
import { GET as draftMode } from '../../app/api/estimates/draft/route';

const good = { title: 'Web site', client_name: '', items: [{ description: 'Design (person-days)', quantity: 3, unit_price: 800 }], assumptions: ['Page count assumed'] };
const env = { AI_PROVIDER: 'ollama' };
const completion = (content: string) =>
  new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] }), { headers: { 'Content-Type': 'application/json' } });

type Call = { url: string; init: RequestInit };
function fakeFetch(respond: () => Response | Promise<Response>, calls: Call[] = []): typeof fetch {
  return (async (url: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return respond();
  }) as typeof fetch;
}
async function quietly<T>(fn: () => Promise<T>): Promise<T> {
  const original = console.error;
  console.error = () => {};
  try { return await fn(); } finally { console.error = original; }
}

describe('resolveMode and config for a local model', () => {
  it('selects ollama with AI_PROVIDER=ollama (any case), ahead of a Claude key', () => {
    assert.equal(resolveMode({ AI_PROVIDER: 'ollama' }), 'ollama');
    assert.equal(resolveMode({ AI_PROVIDER: ' Ollama ', ANTHROPIC_API_KEY: 'k' }), 'ollama');
    assert.equal(resolveMode({ AI_PROVIDER: 'other' }), 'demo');
  });
  it('still lets AI_DEMO_MODE=1 win (the public demo never calls a model)', () =>
    assert.equal(resolveMode({ AI_PROVIDER: 'ollama', AI_DEMO_MODE: '1' }), 'demo'));
  it('uses free local defaults with a generous timeout for CPU-only PCs', () => {
    assert.deepEqual(localModelConfig({}), { baseUrl: 'http://localhost:11434/v1', model: 'qwen2.5:7b-instruct', timeoutMs: 600_000 });
    assert.equal(OLLAMA_DEFAULTS.timeoutMs, 600_000);
  });
  it('reads OLLAMA_BASE_URL, OLLAMA_MODEL and OLLAMA_TIMEOUT_MS, ignoring bad timeouts', () => {
    assert.deepEqual(localModelConfig({ OLLAMA_BASE_URL: 'http://127.0.0.1:9999/v1/', OLLAMA_MODEL: 'llama3.2:3b', OLLAMA_TIMEOUT_MS: '1000' }), { baseUrl: 'http://127.0.0.1:9999/v1', model: 'llama3.2:3b', timeoutMs: 1000 });
    assert.equal(localModelConfig({ OLLAMA_TIMEOUT_MS: 'soon' }).timeoutMs, 600_000);
    assert.equal(localModelConfig({ OLLAMA_TIMEOUT_MS: '-5' }).timeoutMs, 600_000);
  });
  it('reports ollama mode to the UI', async () => {
    const saved = process.env.AI_PROVIDER;
    process.env.AI_PROVIDER = 'ollama';
    try {
      assert.deepEqual(await (await draftMode()).json(), { mode: 'ollama' });
    } finally {
      if (saved === undefined) delete process.env.AI_PROVIDER; else process.env.AI_PROVIDER = saved;
    }
  });
});

describe('draftEstimate with a local model (fake fetch)', () => {
  it('posts an OpenAI-style streaming request with the JSON schema and the text as data', async () => {
    const calls: Call[] = [];
    const result = await draftEstimate('6-page site', { env, lang: 'en', currency: 'CAD', fetch: fakeFetch(() => completion(JSON.stringify(good)), calls) });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'http://localhost:11434/v1/chat/completions');
    assert.equal(calls[0].init.method, 'POST');
    assert.ok(calls[0].init.signal instanceof AbortSignal, 'a timeout signal is set');
    const body = JSON.parse(String(calls[0].init.body));
    assert.equal(body.model, 'qwen2.5:7b-instruct');
    assert.equal(body.stream, true);
    assert.equal(body.temperature, 0);
    assert.ok(body.messages[0].content.startsWith(SYSTEM_PROMPT));
    assert.equal(body.messages[1].content, '<output_language>English</output_language>\n<currency>CAD</currency>\n<request>\n6-page site\n</request>');
    assert.equal(body.response_format.type, 'json_schema');
    assert.deepEqual(body.response_format.json_schema.schema, DRAFT_JSON_SCHEMA);
    assert.deepEqual(result, { mode: 'ollama', model: 'qwen2.5:7b-instruct', draft: good, sources: [[]] });
  });
  it('applies the same sanitising as the Claude path', async () => {
    const raw = { ...good, title: '', items: [{ description: '  A  ', quantity: 0, unit_price: 5 }, { description: ' ', quantity: 1, unit_price: 1 }] };
    const result = await draftEstimate('x', { env, lang: 'ja', fetch: fakeFetch(() => completion(JSON.stringify(raw))) });
    assert.equal(result.draft.title, 'AI下書きの見積');
    assert.deepEqual(result.draft.items, [{ description: 'A', quantity: 1, unit_price: 5 }]);
  });
  it('accepts JSON wrapped in a ```json fence', async () => {
    const result = await draftEstimate('x', { env, fetch: fakeFetch(() => completion('```json\n' + JSON.stringify(good) + '\n```')) });
    assert.equal(result.draft.items.length, 1);
  });
  const failures: [string, () => Response | Promise<Response>, DraftError['code'], number][] = [
    ['an HTTP error', () => new Response('model not found', { status: 404 }), 'apiError', 502],
    ['a connection error', () => Promise.reject(new TypeError('fetch failed')), 'apiError', 502],
    ['a timeout', () => Promise.reject(new DOMException('The operation was aborted due to timeout', 'TimeoutError')), 'apiError', 502],
    ['text that is not JSON', () => completion('Sure! Here is your estimate.'), 'unparseable', 502],
    ['JSON that breaks the schema', () => completion(JSON.stringify({ ...good, items: [{ description: 'A', quantity: 1.5, unit_price: 1 }] })), 'unparseable', 502],
    ['an empty reply', () => completion(''), 'unparseable', 502],
    ['a reply with no usable rows', () => completion(JSON.stringify({ ...good, items: [] })), 'noItems', 422],
    ['a body without choices', () => new Response('{}', { headers: { 'Content-Type': 'application/json' } }), 'unparseable', 502],
  ];
  for (const [name, respond, code, status] of failures) {
    it(`maps ${name} to ${code} (${status})`, async () => {
      await quietly(() => assert.rejects(draftEstimate('x', { env, fetch: fakeFetch(respond) }), (e: unknown) => e instanceof DraftError && e.code === code && e.status === status));
    });
  }
});

describe('readChatCompletion', () => {
  it('joins streamed deltas and skips keep-alive lines and [DONE]', async () => {
    const sse = [': ping', 'data: {"choices":[{"delta":{"role":"assistant"}}]}', 'data: {"choices":[{"delta":{"content":"{\\"a\\""}}]}', '', 'data: {"choices":[{"delta":{"content":":1}"}}]}', 'data: [DONE]', ''].join('\n');
    const res = new Response(sse, { headers: { 'Content-Type': 'text/event-stream' } });
    assert.equal(await readChatCompletion(res), '{"a":1}');
  });
  it('returns an empty string when the message has no text', async () => {
    assert.equal(await readChatCompletion(new Response('{"choices":[{"message":{"content":null}}]}', { headers: { 'Content-Type': 'application/json' } })), '');
  });
});

describe('draftEstimate against a fake OpenAI-compatible server (real HTTP, streaming)', () => {
  let server: http.Server;
  let baseUrl = '';
  const seen: { url?: string; body?: Record<string, unknown> } = {};
  before(async () => {
    server = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (chunk) => (raw += chunk));
      req.on('end', () => {
        seen.url = req.url;
        seen.body = JSON.parse(raw);
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        const text = JSON.stringify(good);
        // Send the JSON in small pieces, as a slow model would.
        for (let i = 0; i < text.length; i += 7) {
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: text.slice(i, i + 7) } }] })}\n\n`);
        }
        res.end('data: [DONE]\n\n');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  });
  after(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it('streams, validates and returns the draft with the configured model', async () => {
    const result = await draftEstimate('A 3-page web site', { lang: 'en', env: { AI_PROVIDER: 'ollama', OLLAMA_BASE_URL: baseUrl, OLLAMA_MODEL: 'fake-local' } });
    assert.equal(seen.url, '/v1/chat/completions');
    assert.equal(seen.body?.model, 'fake-local');
    assert.deepEqual(result, { mode: 'ollama', model: 'fake-local', draft: good, sources: [[]] });
  });
  it('reports a closed port (Ollama not running) as an API error', async () => {
    const closed = http.createServer();
    await new Promise<void>((resolve) => closed.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${(closed.address() as AddressInfo).port}/v1`;
    await new Promise<void>((resolve) => closed.close(() => resolve()));
    await quietly(() => assert.rejects(draftEstimate('x', { env: { AI_PROVIDER: 'ollama', OLLAMA_BASE_URL: url } }), (e: unknown) => e instanceof DraftError && e.code === 'apiError'));
  });
  it('waits past the first response byte instead of a fixed header timeout (only OLLAMA_TIMEOUT_MS stops it)', async () => {
    // Headers arrive late, as with a CPU-only model; Node's fetch would give up after 300 s.
    const slow = http.createServer((req, res) => {
      req.resume();
      setTimeout(() => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(good) } }] }));
      }, 150);
    });
    await new Promise<void>((resolve) => slow.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${(slow.address() as AddressInfo).port}/v1`;
    try {
      const result = await draftEstimate('x', { env: { AI_PROVIDER: 'ollama', OLLAMA_BASE_URL: url, OLLAMA_TIMEOUT_MS: '5000' } });
      assert.equal(result.draft.items.length, 1);
    } finally {
      await new Promise<void>((resolve) => slow.close(() => resolve()));
    }
  });
  it('gives up after OLLAMA_TIMEOUT_MS when the server never answers', async () => {
    const silent = http.createServer(() => {});
    await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${(silent.address() as AddressInfo).port}/v1`;
    try {
      await quietly(() => assert.rejects(draftEstimate('x', { env: { AI_PROVIDER: 'ollama', OLLAMA_BASE_URL: url, OLLAMA_TIMEOUT_MS: '200' } }), (e: unknown) => e instanceof DraftError && e.code === 'apiError'));
    } finally {
      silent.closeAllConnections();
      await new Promise<void>((resolve) => silent.close(() => resolve()));
    }
  });
});
