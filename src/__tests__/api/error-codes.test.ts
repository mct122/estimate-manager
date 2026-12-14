if (process.env.ISOLATED_TEST_RUN !== '1') throw new Error('Use npm test: original data must never be opened');
/** API errors carry a stable code; the screens translate it, so no language leaks into the other. */
import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { API_ERRORS, API_ERROR_CODES, errorBody, isApiErrorCode } from '../../lib/api-errors';
import { MESSAGES, apiErrorMessage } from '../../lib/i18n';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'em-errors-'));

const JAPANESE = /[぀-ヿ一-鿿]/;
const req = (method: string, url: string, data?: unknown, raw?: string) =>
  new NextRequest(`http://localhost${url}`, {
    method, headers: { 'Content-Type': 'application/json' },
    body: raw ?? (data === undefined ? undefined : JSON.stringify(data)),
  });
const ctx = (id: number | string) => ({ params: Promise.resolve({ id: String(id) }) });
const valid = { title: 'Site', client_name: 'Client', tax_rate: 5, currency: 'CAD', items: [{ description: 'Work', quantity: 1, unit_price: 100 }] };

describe('error codes and their translations', () => {
  it('has an English and a Japanese message for every code', () => {
    for (const code of API_ERROR_CODES) {
      const en = MESSAGES.en[`apiError.${code}`];
      const ja = MESSAGES.ja[`apiError.${code}`];
      assert.ok(en && !JAPANESE.test(en), `en ${code}`);
      assert.ok(ja && JAPANESE.test(ja), `ja ${code}`);
      assert.ok(!JAPANESE.test(API_ERRORS[code]), `API text ${code} is English`);
    }
  });
  it('translates a code, and falls back for anything unknown', () => {
    assert.equal(apiErrorMessage('en', { code: 'title_required' }, 'form.saveError'), 'Enter a project name (up to 200 characters).');
    assert.equal(apiErrorMessage('ja', { code: 'title_required' }, 'form.saveError'), '案件名を入力してください（200文字以内）');
    for (const data of [null, undefined, 'x', {}, { code: 'nope' }, { code: 'toString' }, { error: '日本語の文' }]) {
      assert.equal(apiErrorMessage('en', data, 'form.saveError'), 'Could not save.', JSON.stringify(data));
    }
    assert.equal(isApiErrorCode('hasOwnProperty'), false);
    assert.deepEqual(errorBody('not_found'), { error: 'Estimate not found.', code: 'not_found' });
  });
  it('keeps Japanese text out of the API code, comments included', () => {
    const files = [
      'lib/estimate-validation.ts', 'lib/list-query.ts', 'lib/api-errors.ts',
      'app/api/estimates/route.ts', 'app/api/estimates/[id]/route.ts', 'app/api/estimates/[id]/status/route.ts',
      'app/api/estimates/[id]/duplicate/route.ts', 'app/api/estimates/summary/route.ts',
    ];
    for (const file of files) {
      const code = fs.readFileSync(path.join(__dirname, '../..', file), 'utf8')
        .replace("'[複製] '", '') // the copy label is data, not a message
        .replace('"[複製] "', ''); // the same label quoted in a comment
      const line = code.split('\n').findIndex((l) => JAPANESE.test(l));
      assert.equal(line, -1, `${file}:${line + 1}`);
    }
  });
  it('writes every code comment in src/ in English', () => {
    // Japanese is fine in strings (dictionaries, sample data, test input) and in a quoted
    // example inside a comment, e.g. a comment showing the "1,234 円" output.
    const src = path.join(__dirname, '../..');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|tsx|css)$/.test(entry.name)) files.push(full);
      }
    };
    walk(src);
    assert.ok(files.length > 40, `found ${files.length} files`);
    const bad: string[] = [];
    for (const file of files) {
      const text = fs.readFileSync(file, 'utf8');
      const comments = /\.css$/.test(file)
        ? text.match(/\/\*[\s\S]*?\*\//g) ?? []
        : [...(text.match(/\/\*[\s\S]*?\*\//g) ?? []), ...(text.match(/(?<![:'"`\\])\/\/.*$/gm) ?? [])];
      for (const comment of comments) {
        if (JAPANESE.test(comment.replace(/"[^"\n]*"/g, ''))) bad.push(`${path.relative(src, file)}: ${comment.trim().slice(0, 80)}`);
      }
    }
    assert.deepEqual(bad, []);
  });
});

describe('server-generated text in English mode has no Japanese', () => {
  it('duplicate names, draft texts and draft errors returned by the API', async () => {
    process.env.AI_DEMO_MODE = '1';
    try {
      const list = await import('../../app/api/estimates/route');
      const dup = await import('../../app/api/estimates/[id]/duplicate/route');
      const draft = await import('../../app/api/estimates/draft/route');
      const { SAMPLE_REQUESTS } = await import('../../lib/sample-requests');
      const created = await (await list.POST(req('POST', '/api/estimates', valid))).json();
      const copy = await dup.POST(req('POST', `/api/estimates/${created.id}/duplicate`, { lang: 'en' }), ctx(created.id));
      assert.equal(copy.status, 201);
      const copied = await copy.json();
      assert.equal(copied.title, 'Copy of Site');
      assert.doesNotMatch(copied.title, JAPANESE);
      for (const sample of SAMPLE_REQUESTS) {
        const res = await draft.POST(req('POST', '/api/estimates/draft', { text: sample.text, lang: 'en', currency: 'CAD' }));
        assert.equal(res.status, 200, sample.key);
        const { draft: d } = await res.json();
        // The client name is kept as written in the request, so it is not checked.
        for (const text of [d.title, ...d.items.map((i: { description: string }) => i.description), ...d.assumptions]) {
          assert.doesNotMatch(text, JAPANESE, `${sample.key}: ${text}`);
        }
      }
      for (const body of [{ text: '', lang: 'en' }, { text: 'x'.repeat(9000), lang: 'en' }]) {
        const res = await draft.POST(req('POST', '/api/estimates/draft', body));
        assert.equal(res.status, 400);
        assert.doesNotMatch((await res.json()).error, JAPANESE);
      }
    } finally {
      delete process.env.AI_DEMO_MODE;
    }
  });
});

describe('every API error response is { error (English), code }', () => {
  let api: Record<string, (...args: never[]) => Promise<Response>>;
  before(async () => {
    const list = await import('../../app/api/estimates/route');
    const one = await import('../../app/api/estimates/[id]/route');
    const status = await import('../../app/api/estimates/[id]/status/route');
    const dup = await import('../../app/api/estimates/[id]/duplicate/route');
    const summary = await import('../../app/api/estimates/summary/route');
    api = { list: list.GET, create: list.POST, get: one.GET, put: one.PUT, del: one.DELETE, status: status.PATCH, dup: dup.POST, summary: summary.GET } as never;
  });

  const cases: [string, () => Promise<Response>, number, string][] = [
    ['POST bad JSON', () => api.create(req('POST', '/api/estimates', undefined, '{oops') as never), 400, 'bad_json'],
    ['POST no title', () => api.create(req('POST', '/api/estimates', { ...valid, title: '' }) as never), 400, 'title_required'],
    ['POST bad quantity', () => api.create(req('POST', '/api/estimates', { ...valid, items: [{ description: 'x', quantity: 0, unit_price: 1 }] }) as never), 400, 'quantity_invalid'],
    ['POST huge total', () => api.create(req('POST', '/api/estimates', { ...valid, items: [{ description: 'x', quantity: 2, unit_price: Number.MAX_SAFE_INTEGER }] }) as never), 400, 'total_too_large'],
    ['GET bad status', () => api.list(req('GET', '/api/estimates?status=open') as never), 400, 'status_invalid'],
    ['GET bad currency', () => api.list(req('GET', '/api/estimates?currency=USD') as never), 400, 'currency_invalid'],
    ['GET bad sort', () => api.list(req('GET', '/api/estimates?sort=password') as never), 400, 'sort_invalid'],
    ['GET bad per_page', () => api.list(req('GET', '/api/estimates?per_page=500') as never), 400, 'per_page_invalid'],
    ['GET missing', () => api.get(req('GET', '/api/estimates/999999') as never, ctx(999999) as never), 404, 'not_found'],
    ['PUT missing', () => api.put(req('PUT', '/api/estimates/999999', valid) as never, ctx(999999) as never), 404, 'not_found'],
    ['DELETE bad id', () => api.del(req('DELETE', '/api/estimates/abc') as never, ctx('abc') as never), 404, 'not_found'],
    ['PATCH no status', () => api.status(req('PATCH', '/api/estimates/1/status', {}) as never, ctx(1) as never), 400, 'status_required'],
    ['duplicate missing', () => api.dup(req('POST', '/api/estimates/999999/duplicate') as never, ctx(999999) as never), 404, 'not_found'],
    ['summary bad currency', () => api.summary(req('GET', '/api/estimates/summary?currency=EUR') as never), 400, 'currency_invalid'],
  ];
  for (const [name, call, status, code] of cases) {
    it(name, async () => {
      const res = await call();
      assert.equal(res.status, status);
      const body = await res.json();
      assert.deepEqual(body, { error: API_ERRORS[code as keyof typeof API_ERRORS], code });
    });
  }
});
