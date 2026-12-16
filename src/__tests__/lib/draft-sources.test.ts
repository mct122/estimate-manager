// Use npm test: the route test opens a database, which must be a fresh isolated one.
if (process.env.ISOLATED_TEST_RUN !== '1') throw new Error('Run npm test to use a fresh isolated database');

/** Where drafted rows came from: span checks, quote lookup, demo keywords and the API response. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'draft-sources-db-'));
delete process.env.ANTHROPIC_API_KEY;

import {
  MAX_SPANS_PER_ITEM, MAX_SPAN_CHARS, isBackReference, locateQuote, matchSpans, sourceSegments, validateSpans,
} from '../../lib/draft-sources';
import {
  DRAFT_JSON_SCHEMA, SYSTEM_PROMPT, draftEstimate, draftSources, sanitizeDraft, type ParseClient,
} from '../../lib/ai-estimate';
import { demoDraft } from '../../lib/demo-drafter';
import { SAMPLE_REQUESTS } from '../../lib/sample-requests';
import { POST as draftRoute } from '../../app/api/estimates/draft/route';

const slice = (text: string, spans: { start: number; end: number }[]) => spans.map((s) => text.slice(s.start, s.end));

describe('isBackReference (a quote that only points at an earlier order)', () => {
  it('flags phrases that refer back to a past order, in English and Japanese', () => {
    for (const q of ['same setup as last quarter', 'Same as last time', 'as usual', 'like last year', 'same as before', '前回と同じ構成で', '昨年と同様の内容', 'いつものプラン', '従来通り']) {
      assert.equal(isBackReference(q), true, q);
    }
  });
  it('leaves quotes that state the specs themselves alone', () => {
    for (const q of ['5-page site', 'Stripe checkout', 'last updated in May', 'same-day delivery', '前払い', '5ページ', 'ロゴ制作']) {
      assert.equal(isBackReference(q), false, q);
    }
  });
});

describe('validateSpans (server-side check of every source range)', () => {
  const text = 'Build a shop with Stripe checkout 😀 and a blog.';
  it('keeps whole-number ranges inside the text, sorted', () => {
    assert.deepEqual(validateSpans(text, [{ start: 18, end: 24 }, { start: 8, end: 12 }]), [{ start: 8, end: 12 }, { start: 18, end: 24 }]);
  });
  it('drops anything that is not a valid range', () => {
    const bad = [
      null, 'x', 3, {}, { start: 1 }, { start: '1', end: '3' }, { start: 1.5, end: 3 }, { start: -1, end: 3 },
      { start: 3, end: 3 }, { start: 5, end: 2 }, { start: 0, end: text.length + 1 }, { start: 0, end: MAX_SPAN_CHARS + 1 },
    ];
    assert.deepEqual(validateSpans(text, bad), []);
    assert.deepEqual(validateSpans(text, 'not an array'), []);
    assert.deepEqual(validateSpans(text, undefined), []);
  });
  it('never splits an emoji (surrogate pair)', () => {
    const emoji = text.indexOf('😀');
    assert.deepEqual(validateSpans(text, [{ start: emoji + 1, end: emoji + 2 }, { start: emoji, end: emoji + 1 }]), []);
    assert.deepEqual(validateSpans(text, [{ start: emoji, end: emoji + 2 }]), [{ start: emoji, end: emoji + 2 }]);
  });
  it('merges overlapping ranges and caps the count', () => {
    assert.deepEqual(validateSpans(text, [{ start: 0, end: 5 }, { start: 3, end: 10 }, { start: 10, end: 12 }]), [{ start: 0, end: 12 }]);
    const many = Array.from({ length: 12 }, (_, i) => ({ start: i * 2, end: i * 2 + 1 }));
    assert.equal(validateSpans(text, many).length, MAX_SPANS_PER_ITEM);
  });
});

describe('locateQuote (Claude and local-model quotes)', () => {
  const text = 'We need an online shop with Stripe Checkout and a news blog.';
  it('finds an exact quote', () => {
    assert.deepEqual(slice(text, [locateQuote(text, 'Stripe Checkout')!]), ['Stripe Checkout']);
  });
  it('finds a quote with different letter case and returns the text as written', () => {
    assert.deepEqual(slice(text, [locateQuote(text, '  stripe checkout ')!]), ['Stripe Checkout']);
  });
  it('returns null instead of guessing when the quote is not in the text', () => {
    assert.equal(locateQuote(text, 'Stripe payments'), null);
    assert.equal(locateQuote(text, 'a'), null, 'too short to point anywhere');
    assert.equal(locateQuote(text, 42), null);
    assert.equal(locateQuote(text, 'x'.repeat(MAX_SPAN_CHARS + 1)), null);
  });
  it('finds Japanese quotes', () => {
    const ja = 'コーポレートサイトを5ページでリニューアルしたいです。';
    assert.deepEqual(slice(ja, [locateQuote(ja, '5ページ')!]), ['5ページ']);
  });
  it('only matches exactly when lower-casing would move positions', () => {
    const turkish = 'İstanbul office site';
    assert.equal(turkish.toLowerCase().length, turkish.length + 1);
    assert.equal(locateQuote(turkish, 'OFFICE'), null);
    assert.deepEqual(slice(turkish, [locateQuote(turkish, 'office')!]), ['office']);
  });
});

describe('matchSpans and sourceSegments', () => {
  it('lists every keyword match', () => {
    const text = 'Design the logo, then design the site.';
    assert.deepEqual(slice(text, matchSpans(text, /design/i)), ['Design', 'design']);
    assert.deepEqual(matchSpans(text, /x*/), [], 'empty matches are ignored');
  });
  it('splits the text so each highlighted piece lists the rows it supports', () => {
    const segments = sourceSegments('abcdef', [[{ start: 1, end: 4 }], [{ start: 3, end: 5 }], []]);
    assert.deepEqual(segments, [
      { text: 'a', start: 0, items: [] },
      { text: 'bc', start: 1, items: [0] },
      { text: 'd', start: 3, items: [0, 1] },
      { text: 'e', start: 4, items: [1] },
      { text: 'f', start: 5, items: [] },
    ]);
    assert.equal(segments.map((s) => s.text).join(''), 'abcdef');
    assert.deepEqual(sourceSegments('', [[]]), []);
  });
});

describe('draftSources (aligned with the sanitised rows)', () => {
  const text = 'Shop with Stripe checkout and an admin dashboard.';
  it('keeps the same rows sanitizeDraft keeps, in the same order', () => {
    const raw = {
      title: 't', client_name: '', assumptions: [],
      items: [
        { description: 'Payment', quantity: 1, unit_price: 1, source_quotes: ['stripe checkout'] },
        { description: '   ', quantity: 1, unit_price: 1, source_quotes: ['admin dashboard'] },
        { description: 'Admin', quantity: 1, unit_price: 1, source_quotes: ['admin dashboard', 'not in the text'] },
        { description: 'PM', quantity: 1, unit_price: 1 },
        { description: 'Invented', quantity: 1, unit_price: 1, source_quotes: ['a booking system'] },
      ],
    };
    const draft = sanitizeDraft(raw, 'en');
    const sources = draftSources(text, raw);
    assert.equal(sources.length, draft.items.length);
    assert.deepEqual(sources.map((s) => slice(text, s)), [['Stripe checkout'], ['admin dashboard'], [], []]);
  });
  it('re-checks demo spans and drops bad ones', () => {
    const raw = { items: [{ description: 'Row', spans: [{ start: 10, end: 16 }, { start: 0, end: 999 }, { start: 'x', end: 2 }] }] };
    assert.deepEqual(slice(text, draftSources(text, raw)[0]), ['Stripe']);
  });
  it('caps rows at 30 like the draft', () => {
    const raw = { items: Array.from({ length: 40 }, () => ({ description: 'Row', source_quotes: ['Shop'] })) };
    assert.equal(draftSources(text, raw).length, 30);
  });
});

describe('demo mode returns the keywords behind each row', () => {
  for (const lang of ['en', 'ja'] as const) {
    for (const sample of SAMPLE_REQUESTS) {
      it(`${sample.key} [${lang}]: every range is inside the text and rows line up`, async () => {
        const text = sample.text.trim();
        const result = await draftEstimate(text, { env: { AI_DEMO_MODE: '1' }, lang, currency: 'CAD' });
        assert.equal(result.sources.length, result.draft.items.length);
        assert.deepEqual(result.sources, result.sources.map((s) => validateSpans(text, s)), 'already valid');
        assert.ok(result.sources.some((s) => s.length > 0), 'at least one row has a source');
        const last = result.draft.items.length - 1;
        if (result.draft.items.length > 1) assert.deepEqual(result.sources[last], [], 'project management is the drafter\'s own row');
      });
    }
  }
  it('points the English sample\'s rows at the words that produced them', async () => {
    const sample = SAMPLE_REQUESTS.find((s) => /Stripe/.test(s.text))!;
    const text = sample.text.trim();
    const { draft, sources } = await draftEstimate(text, { env: { AI_DEMO_MODE: '1' }, lang: 'en', currency: 'CAD' });
    const of = (prefix: string) => slice(text, sources[draft.items.findIndex((i) => i.description.startsWith(prefix))]);
    assert.ok(of('Payment integration').some((q) => /stripe|payment|checkout/i.test(q)), JSON.stringify(of('Payment integration')));
    assert.ok(of('Page production').every((q) => /\d+\s*-?\s*pages?/i.test(q)));
    assert.ok(of('Admin dashboard').some((q) => /admin|dashboard/i.test(q)));
  });
  it('gives the fallback row no source when nothing was recognised', () => {
    const raw = demoDraft('Hello, could we talk next week?', 'en');
    assert.deepEqual(raw.items.map((i) => i.spans), [[]]);
  });
});

describe('model modes ask for exact quotes', () => {
  it('asks for source_quotes in the prompt and the schema', () => {
    assert.match(SYSTEM_PROMPT, /source_quotes/);
    assert.match(SYSTEM_PROMPT, /copied exactly/);
    const item = (DRAFT_JSON_SCHEMA as unknown as { properties: { items: { items: { properties: Record<string, unknown> } } } }).properties.items.items;
    assert.ok('source_quotes' in item.properties);
  });
  it('locates Claude\'s quotes, case-insensitively, and drops ones not in the text', async () => {
    const text = 'Please build a booking page with Google Calendar sync.';
    const client: ParseClient = { beta: { messages: { parse: (async () => ({
      stop_reason: 'end_turn', model: 'm',
      parsed_output: {
        title: 'Booking', client_name: '', assumptions: [],
        items: [
          { description: 'Booking page', quantity: 2, unit_price: 800, source_quotes: ['booking page'] },
          { description: 'Calendar sync', quantity: 3, unit_price: 800, source_quotes: ['google calendar SYNC'] },
          { description: 'Testing', quantity: 1, unit_price: 600, source_quotes: ['thorough testing'] },
          { description: 'Project management', quantity: 1, unit_price: 500, source_quotes: [] },
        ],
      },
    })) as unknown as ParseClient['beta']['messages']['parse'] } } };
    const result = await draftEstimate(text, { env: { ANTHROPIC_API_KEY: 'k' }, client, lang: 'en', currency: 'CAD' });
    assert.deepEqual(result.sources.map((s) => slice(text, s)), [['booking page'], ['Google Calendar sync'], [], []]);
  });
});

describe('POST /api/estimates/draft returns sources', () => {
  it('returns one source list per row, as ranges into the trimmed text', async () => {
    process.env.AI_DEMO_MODE = '1';
    try {
      const text = '  We need a 5-page website with a contact form.  ';
      const res = await draftRoute(new NextRequest('http://localhost/api/estimates/draft', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, lang: 'en', currency: 'CAD' }),
      }));
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.sources.length, body.draft.items.length);
      const trimmed = text.trim();
      const quotes = body.sources.flatMap((s: { start: number; end: number }[]) => slice(trimmed, s));
      assert.ok(quotes.includes('5-page'), JSON.stringify(quotes));
      assert.ok(quotes.includes('contact form'), JSON.stringify(quotes));
    } finally {
      delete process.env.AI_DEMO_MODE;
    }
  });
});
