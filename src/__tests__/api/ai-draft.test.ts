// Use npm test: API suites must never run against the application's real data/.
if (process.env.ISOLATED_TEST_RUN !== '1') throw new Error('Run npm test to use a fresh isolated database');

import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';

// This suite gets its own empty database and must never reach the real API.
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-draft-db-'));
process.env.SEED_SAMPLE_DATA = '1';
process.env.AI_DEMO_MODE = '1';
delete process.env.ANTHROPIC_API_KEY;

import {
  DEFAULT_MODEL, DRAFT_MESSAGES, DraftError, MAX_INPUT_CHARS, MAX_ITEMS, SYSTEM_PROMPT,
  draftEstimate, resolveMode, sanitizeDraft, validateDraftInput, type ParseClient,
} from '../../lib/ai-estimate';
import { demoDraft } from '../../lib/demo-drafter';
import { SAMPLE_REQUESTS } from '../../lib/sample-requests';
import { validateBody } from '../../lib/estimate-validation';
import { GET as draftMode, POST as draftRoute } from '../../app/api/estimates/draft/route';

const req = (body: unknown, raw = false) => new NextRequest('http://localhost/api/estimates/draft', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: raw ? (body as string) : JSON.stringify(body),
});
const draftItem = { description: 'フロントエンド開発（人日）', quantity: 10, unit_price: 70000 };
const goodOutput = { title: 'サイト制作', client_name: '株式会社テスト', items: [draftItem], assumptions: ['ページ数は5と仮定'] };

/** Fake SDK client that records the request and returns a canned response. */
function fakeClient(response: unknown, calls: unknown[] = []): ParseClient {
  return { beta: { messages: { parse: (async (params: unknown) => { calls.push(params); if (response instanceof Error) throw response; return response; }) as unknown as ParseClient['beta']['messages']['parse'] } } };
}

describe('validateDraftInput', () => {
  for (const body of [null, 'text', {}, { text: 1 }, { text: '' }, { text: '   \n' }]) {
    it(`rejects ${JSON.stringify(body)}`, () => assert.ok('error' in validateDraftInput(body)));
  }
  it('rejects input over the character limit and accepts it at the limit', () => {
    assert.ok('error' in validateDraftInput({ text: 'a'.repeat(MAX_INPUT_CHARS + 1) }));
    assert.deepEqual(validateDraftInput({ text: 'a'.repeat(MAX_INPUT_CHARS) }), { text: 'a'.repeat(MAX_INPUT_CHARS), lang: 'en', currency: 'JPY' });
  });
  it('trims the text', () => assert.deepEqual(validateDraftInput({ text: '  LP制作  ' }), { text: 'LP制作', lang: 'en', currency: 'JPY' }));
  it('keeps a supported language and falls back to English otherwise', () => {
    assert.deepEqual(validateDraftInput({ text: 'LP', lang: 'ja' }), { text: 'LP', lang: 'ja', currency: 'JPY' });
    assert.deepEqual(validateDraftInput({ text: 'LP', lang: 'fr' }), { text: 'LP', lang: 'en', currency: 'JPY' });
    assert.deepEqual(validateDraftInput({ text: 'LP', currency: 'CAD' }), { text: 'LP', lang: 'en', currency: 'CAD' });
    assert.deepEqual(validateDraftInput({ text: 'LP', currency: 'USD' }), { text: 'LP', lang: 'en', currency: 'JPY' });
    assert.deepEqual(validateDraftInput({ text: '', lang: 'ja' }), { error: 'empty' });
  });
});

describe('resolveMode', () => {
  it('uses demo mode without a key', () => assert.equal(resolveMode({}), 'demo'));
  it('uses Claude when a key is set', () => assert.equal(resolveMode({ ANTHROPIC_API_KEY: 'k' }), 'claude'));
  it('lets AI_DEMO_MODE=1 override a key (public demo never spends credits)', () =>
    assert.equal(resolveMode({ ANTHROPIC_API_KEY: 'k', AI_DEMO_MODE: '1' }), 'demo'));
});

describe('sanitizeDraft', () => {
  it('clamps quantities and prices to whole numbers the form accepts', () => {
    const result = sanitizeDraft({ ...goodOutput, items: [
      { description: ' A ', quantity: 0, unit_price: -5 },
      { description: 'B', quantity: 2.6, unit_price: 1000.4 },
      { description: 'C', quantity: 1e9, unit_price: 1e12 },
      { description: 'D', quantity: Number.NaN, unit_price: Number.POSITIVE_INFINITY },
    ] });
    assert.deepEqual(result.items, [
      { description: 'A', quantity: 1, unit_price: 0 },
      { description: 'B', quantity: 3, unit_price: 1000 },
      { description: 'C', quantity: 10000, unit_price: 100000000 },
      { description: 'D', quantity: 1, unit_price: 0 },
    ]);
  });
  it('drops empty rows, caps the row count and cuts long text on character boundaries', () => {
    const many = Array.from({ length: MAX_ITEMS + 5 }, (_, i) => ({ ...draftItem, description: `行${i}` }));
    const result = sanitizeDraft({ title: '😀'.repeat(150), client_name: 'x'.repeat(300), items: [{ ...draftItem, description: '  ' }, ...many], assumptions: ['', 'ok'] });
    assert.equal(result.items.length, MAX_ITEMS);
    assert.equal(result.items[0].description, '行0');
    assert.ok(result.title.length <= 200 && result.title.isWellFormed());
    assert.equal(result.client_name.length, 200);
    assert.deepEqual(result.assumptions, ['ok']);
  });
  it('gives a default title and refuses a draft with no usable rows', () => {
    assert.equal(sanitizeDraft({ ...goodOutput, title: ' ' }).title, 'AI下書きの見積');
    assert.throws(() => sanitizeDraft({ ...goodOutput, items: [{ ...draftItem, description: '' }] }), (e: unknown) => e instanceof DraftError && e.status === 422);
  });
});

describe('demo drafter', () => {
  it('reads client, title, page count and maintenance months from a Japanese email', () => {
    const draft = demoDraft(SAMPLE_REQUESTS[0].text);
    assert.equal(draft.client_name, '株式会社ミナトベーカリー');
    assert.equal(draft.title, 'コーポレートサイトリニューアル（お知らせ更新付き）');
    const { spans: pageSpans, ...pageRow } = draft.items.find((i) => i.description.startsWith('ページ制作'))!;
    assert.deepEqual(pageRow, { description: 'ページ制作（ページ）', quantity: 5, unit_price: 30000 });
    assert.equal(pageSpans.length, 1);
    assert.equal(draft.items.find((i) => i.description.startsWith('保守'))?.quantity, 6);
    assert.ok(draft.items.some((i) => i.description.startsWith('スマートフォン対応')));
    assert.ok(draft.items.some((i) => i.description.startsWith('CMS')));
    assert.ok(draft.assumptions.some((a) => a.includes('3月末')));
  });
  it('handles an English request and full-width digits', () => {
    const en = demoDraft(SAMPLE_REQUESTS[2].text);
    assert.equal(en.client_name, 'Northwind Trading Inc.');
    assert.ok(en.items.some((i) => i.description.startsWith('決済')));
    assert.equal(demoDraft('ＬＰを３ページ作りたい').items[0].quantity, 3);
  });
  it('reads hyphenated page counts and contact forms (found by the demo smoke test)', () => {
    const en = demoDraft('We need a 5-page corporate website with a contact form and 6 months of maintenance.', 'en');
    const rows = en.items.map((i) => i.description);
    const { spans: pageSpans, ...pageRow } = en.items[0];
    assert.deepEqual(pageRow, { description: 'Page production (pages)', quantity: 5, unit_price: 30000 });
    assert.deepEqual(pageSpans, [{ start: 10, end: 16 }]); // "5-page"
    assert.ok(rows.includes('Contact form (person-days)'), JSON.stringify(rows));
    assert.ok(en.items.some((i) => i.description.startsWith('Maintenance') && i.quantity === 6));
    assert.ok(en.items.length >= 4);
    assert.ok(!en.assumptions.some((a) => a.includes('No page count')));
    assert.ok(demoDraft('お問い合わせフォームを付けたい').items.some((i) => i.description.startsWith('お問い合わせ')));
  });
  it('does not match acronyms inside ordinary words', () => {
    const draft = demoDraft('Please send the details by email. We want to build it quickly.');
    assert.ok(!draft.items.some((i) => /AI|UI|API|決済/.test(i.description)), JSON.stringify(draft.items));
  });
  it('falls back to requirements definition when no work is recognised', () => {
    const draft = demoDraft('よろしくお願いします');
    assert.deepEqual(draft.items.map((i) => i.description), ['要件定義・ヒアリング（人日）']);
  });
  it('adds project management at 10% of the work, rounded to 1,000 yen', () => {
    const draft = demoDraft('ログイン機能とテスト');
    const pm = draft.items.at(-1)!;
    const work = draft.items.slice(0, -1).reduce((s, i) => s + i.quantity * i.unit_price, 0);
    assert.equal(pm.description, 'プロジェクト管理（一式）');
    assert.equal(pm.unit_price, Math.round(work * 0.1 / 1000) * 1000);
  });
  for (const sample of SAMPLE_REQUESTS) {
    it(`produces a draft the estimate API accepts: ${sample.label}`, () => {
      const draft = sanitizeDraft(demoDraft(sample.text));
      const result = validateBody({ title: draft.title, client_name: draft.client_name || '未設定', tax_rate: 10, items: draft.items });
      assert.ok('data' in result, JSON.stringify(result));
    });
  }
});

describe('draftEstimate with Claude (fake client)', () => {
  const env = { ANTHROPIC_API_KEY: 'test-key' };
  it('sends structured-output request with the latest model, fallbacks and the text as data', async () => {
    const calls: Record<string, any>[] = [];
    const result = await draftEstimate('5ページのサイト', { env, client: fakeClient({ stop_reason: 'end_turn', model: DEFAULT_MODEL, parsed_output: goodOutput }, calls) });
    assert.equal(calls.length, 1);
    const params = calls[0];
    assert.equal(params.model, 'claude-opus-5-5');
    assert.equal(params.system, SYSTEM_PROMPT);
    assert.deepEqual(params.betas, ['server-side-fallback-2026-07-01']);
    assert.equal(params.fallbacks, 'default');
    assert.equal(params.output_config.effort, 'medium');
    assert.ok(params.output_config.format, 'structured output format is set');
    assert.equal(params.messages[0].content, '<output_language>Japanese</output_language>\n<currency>JPY</currency>\n<request>\n5ページのサイト\n</request>');
    assert.equal(params.thinking, undefined);
    assert.deepEqual(result, { mode: 'claude', model: DEFAULT_MODEL, draft: goodOutput, sources: [[]] });
  });
  it('honours ANTHROPIC_MODEL', async () => {
    const calls: Record<string, any>[] = [];
    await draftEstimate('x', { env: { ...env, ANTHROPIC_MODEL: 'claude-sonnet-5-5' }, client: fakeClient({ stop_reason: 'end_turn', model: 'claude-sonnet-5-5', parsed_output: goodOutput }, calls) });
    assert.equal(calls[0].model, 'claude-sonnet-5-5');
  });
  it('sanitizes what Claude returns', async () => {
    const result = await draftEstimate('x', { env, client: fakeClient({ stop_reason: 'end_turn', model: DEFAULT_MODEL, parsed_output: { ...goodOutput, items: [{ description: 'A', quantity: -3, unit_price: 99.5 }] } }) });
    assert.deepEqual(result.draft.items, [{ description: 'A', quantity: 1, unit_price: 100 }]);
  });
  for (const [name, response, status] of [
    ['a refusal', { stop_reason: 'refusal', model: DEFAULT_MODEL, parsed_output: null }, 422],
    ['unparseable output', { stop_reason: 'max_tokens', model: DEFAULT_MODEL, parsed_output: null }, 502],
    ['an API error', new Error('529 overloaded'), 502],
  ] as const) {
    it(`maps ${name} to HTTP ${status}`, async () => {
      const original = console.error;
      console.error = () => {};
      try {
        await assert.rejects(draftEstimate('x', { env, client: fakeClient(response) }), (e: unknown) => e instanceof DraftError && e.status === status);
      } finally {
        console.error = original;
      }
    });
  }
});

describe('POST /api/estimates/draft (demo mode)', () => {
  it('reports demo mode', async () => assert.deepEqual(await (await draftMode()).json(), { mode: 'demo' }));
  it('returns a demo draft without any API key', async () => {
    const response = await draftRoute(req({ text: SAMPLE_REQUESTS[1].text, lang: 'ja' }));
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.mode, 'demo');
    assert.equal(body.model, null);
    assert.ok(body.draft.items.some((i: { description: string }) => i.description.startsWith('データ移行')));
  });
  it('drafts in English when lang is en or missing, even from a Japanese email', async () => {
    for (const body of [{ text: SAMPLE_REQUESTS[1].text, lang: 'en' }, { text: SAMPLE_REQUESTS[1].text }]) {
      const { draft } = await (await draftRoute(req(body))).json();
      assert.ok(draft.items.some((i: { description: string }) => i.description.startsWith('Data migration')), JSON.stringify(draft.items));
      for (const item of draft.items) assert.doesNotMatch(item.description, /[぀-ヿ一-鿿]/);
      for (const note of draft.assumptions) assert.doesNotMatch(note, /[぀-ヿ一-鿿]/);
    }
  });
  it('rejects invalid JSON and empty text with 400', async () => {
    assert.equal((await draftRoute(req('{', true))).status, 400);
    assert.equal((await draftRoute(req({ text: '' }))).status, 400);
    assert.equal((await draftRoute(req({ text: 'a'.repeat(MAX_INPUT_CHARS + 1) }))).status, 400);
  });
  it('returns error messages in the requested language', async () => {
    const en = await (await draftRoute(req({ text: '' }))).json();
    const ja = await (await draftRoute(req({ text: '', lang: 'ja' }))).json();
    assert.equal(en.error, DRAFT_MESSAGES.en.empty);
    assert.equal(ja.error, DRAFT_MESSAGES.ja.empty);
    assert.notEqual(en.error, ja.error);
    assert.equal((await (await draftRoute(req('{', true))).json()).error, DRAFT_MESSAGES.en.badBody);
  });
});

describe('draft language', () => {
  it('asks Claude for the language of the request, or the UI language when the text cannot tell', async () => {
    const calls: Record<string, any>[] = [];
    await draftEstimate('5ページのサイト', { lang: 'en', env: { ANTHROPIC_API_KEY: 'k' }, client: fakeClient({ stop_reason: 'end_turn', model: DEFAULT_MODEL, parsed_output: goodOutput }, calls) });
    assert.ok(calls[0].messages[0].content.startsWith('<output_language>Japanese</output_language>'));
    const short: Record<string, any>[] = [];
    await draftEstimate('LP', { lang: 'en', env: { ANTHROPIC_API_KEY: 'k' }, client: fakeClient({ stop_reason: 'end_turn', model: DEFAULT_MODEL, parsed_output: { ...goodOutput, items: [{ description: 'LP', quantity: 1, unit_price: 1 }] } }, short) });
    assert.ok(short[0].messages[0].content.startsWith('<output_language>English</output_language>'));
    assert.match(SYSTEM_PROMPT, /output_language/);
  });
  it('maps Claude failures to a message in each language', async () => {
    const original = console.error;
    console.error = () => {};
    try {
      await assert.rejects(draftEstimate('x', { lang: 'en', env: { ANTHROPIC_API_KEY: 'k' }, client: fakeClient(new Error('boom')) }),
        (e: unknown) => e instanceof DraftError && e.code === 'apiError' && e.status === 502);
    } finally {
      console.error = original;
    }
    for (const code of Object.keys(DRAFT_MESSAGES.en) as (keyof typeof DRAFT_MESSAGES.en)[]) {
      assert.ok(DRAFT_MESSAGES.en[code].length > 0 && DRAFT_MESSAGES.ja[code].length > 0, code);
      assert.doesNotMatch(DRAFT_MESSAGES.en[code], /[぀-ヿ一-鿿]/, code);
    }
  });
  it('gives an English default title and English demo rows', () => {
    assert.equal(sanitizeDraft({ ...goodOutput, title: '' }, 'en').title, 'AI draft estimate');
    for (const sample of SAMPLE_REQUESTS) {
      const draft = sanitizeDraft(demoDraft(sample.text, 'en'), 'en');
      for (const item of draft.items) assert.doesNotMatch(item.description, /[぀-ヿ一-鿿]/, item.description);
      const result = validateBody({ title: draft.title, client_name: draft.client_name || 'Client', tax_rate: 10, items: draft.items });
      assert.ok('data' in result, JSON.stringify(result));
    }
  });
  it('produces the same quantities and prices in both languages', () => {
    for (const sample of SAMPLE_REQUESTS) {
      const strip = (d: ReturnType<typeof demoDraft>) => d.items.map((i) => [i.quantity, i.unit_price]);
      assert.deepEqual(strip(demoDraft(sample.text, 'en')), strip(demoDraft(sample.text, 'ja')));
    }
  });
});

describe('demo database', () => {
  let db: typeof import('../../lib/db');
  before(async () => { db = await import('../../lib/db'); });
  it('seeds fictional sample estimates into an empty database once', async () => {
    const { seedSampleData, SAMPLES } = await import('../../lib/sample-data');
    const conn = db.default();
    const count = (conn.prepare('SELECT COUNT(*) AS n FROM estimates').get() as { n: number }).n;
    assert.equal(count, SAMPLES.length);
    assert.equal(seedSampleData(conn), 0);
    // English-first demo data, with one Japanese estimate to show both languages.
    const japanese = SAMPLES.filter((s) => /[぀-ヿ一-鿿]/.test(s.title + s.client_name));
    assert.equal(japanese.length, 1);
    assert.deepEqual(new Set(SAMPLES.map((s) => s.status)), new Set(['draft', 'sent', 'won', 'lost']));
    for (const sample of SAMPLES) assert.ok('data' in validateBody({ ...sample, tax_rate: 10, items: sample.items.map(([description, quantity, unit_price]) => ({ description, quantity, unit_price })) }), sample.title);
    for (const id of SAMPLES.map((_, i) => i + 1)) {
      const estimate = db.getEstimateWithItems(id)!;
      assert.equal(estimate.total_amount, estimate.subtotal + estimate.tax_amount + estimate.pst_amount);
      assert.equal(estimate.pst_rate, SAMPLES[id - 1].pst ?? 0);
      // Canadian clients are priced in CAD with 5% GST, Japanese-style ones in JPY with 10%.
      assert.equal(estimate.currency, SAMPLES[id - 1].currency);
      assert.equal(estimate.tax_rate, estimate.currency === 'CAD' ? 5 : 10);
    }
    assert.deepEqual(new Set(SAMPLES.map((s) => s.currency)), new Set(['CAD', 'JPY']));
    assert.ok(SAMPLES.some((s) => s.pst === 7), 'one sample shows BC PST');
  });
  it('looks like real work: no test rows, realistic prices, spread-out dates', async () => {
    const { SAMPLES } = await import('../../lib/sample-data');
    for (const sample of SAMPLES) {
      assert.doesNotMatch(sample.title + sample.client_name, /test|dummy|sample|テスト/i, sample.title);
      for (const [, quantity, unitPrice] of sample.items) {
        // At least CA$100 or ¥10,000 a unit: no 0 or placeholder prices.
        assert.ok(unitPrice >= (sample.currency === 'CAD' ? 100 : 10000), sample.title);
        assert.ok(quantity >= 1);
      }
    }
    const rows = db.default().prepare('SELECT created_at, won_at FROM estimates').all() as { created_at: string; won_at: string | null }[];
    assert.ok(new Set(rows.map((r) => r.created_at.slice(0, 10))).size >= 5, 'created dates are spread out');
    for (const row of rows) if (row.won_at) assert.ok(row.created_at <= row.won_at);
  });
  it('saves a demo draft through the normal estimate API', async () => {
    const { POST } = await import('../../app/api/estimates/route');
    const { draft } = await (await draftRoute(req({ text: SAMPLE_REQUESTS[0].text }))).json();
    const response = await POST(new NextRequest('http://localhost/api/estimates', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: draft.title, client_name: draft.client_name, tax_rate: 10, items: draft.items }) }));
    assert.equal(response.status, 201);
    const saved = await response.json();
    assert.equal(saved.items.length, draft.items.length);
  });
});
