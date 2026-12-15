/** Draft language follows the request; rows in the wrong language get one stricter retry, then a flag. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  SYSTEM_PROMPT, detectTextLang, draftEstimate, draftLang, languageMismatch, strictLanguageRule, type ParseClient,
} from '../../lib/ai-estimate';

const en = { title: 'Site', client_name: '', items: [{ description: 'Design (person-days)', quantity: 3, unit_price: 800 }], assumptions: [] };
const ja = { title: 'サイト', client_name: '', items: [{ description: 'デザイン（人日）', quantity: 3, unit_price: 70000 }], assumptions: [] };

/** Fake SDK client answering each call with the next output (the last one repeats). */
function claude(outputs: unknown[], calls: Record<string, any>[] = []): ParseClient {
  let n = 0;
  const parse = async (params: Record<string, any>) => {
    calls.push(params);
    const out = outputs[Math.min(n++, outputs.length - 1)];
    if (out instanceof Error) throw out;
    return { stop_reason: 'end_turn', model: 'fake', parsed_output: out };
  };
  return { beta: { messages: { parse: parse as unknown as ParseClient['beta']['messages']['parse'] } } };
}

/** Fake local server answering each call with the next output. */
function local(outputs: unknown[], bodies: Record<string, any>[] = []): typeof fetch {
  let n = 0;
  return (async (_url: RequestInfo | URL, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)));
    const out = outputs[Math.min(n++, outputs.length - 1)];
    if (out instanceof Error) throw out;
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(out) } }] }), { headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
}

const quietly = async <T>(run: () => Promise<T>) => {
  const original = console.error;
  console.error = () => {};
  try { return await run(); } finally { console.error = original; }
};

describe('detectTextLang and draftLang', () => {
  it('tells English from Japanese, with Latin terms inside Japanese and Japanese names inside English', () => {
    assert.equal(detectTextLang('We need a 5-page website for our bakery.'), 'en');
    assert.equal(detectTextLang('WordPressサイトの保守とCSV出力をお願いします。'), 'ja');
    assert.equal(detectTextLang('Hello, we are 架空商事 and we would like a quote for a new website with a booking form.'), 'en');
    assert.equal(detectTextLang('LP'), null);
    assert.equal(detectTextLang('  123 !! '), null);
  });
  it('falls back to the UI language only when the text cannot tell', () => {
    assert.equal(draftLang('5ページのサイトをお願いします', 'en'), 'ja');
    assert.equal(draftLang('A five page site, please', 'ja'), 'en');
    assert.equal(draftLang('LP', 'ja'), 'ja');
  });
});

describe('languageMismatch', () => {
  it('flags any Japanese row in an English draft', () => {
    assert.equal(languageMismatch(en, 'en'), false);
    assert.equal(languageMismatch({ items: [...en.items, { description: 'バグ修正 (person-days)', quantity: 1, unit_price: 1 }] }, 'en'), true);
    assert.equal(languageMismatch({ items: [{ description: 'Bug fixes (人日)', quantity: 1, unit_price: 1 }] }, 'en'), false, 'a unit label is normalised, not retried');
  });
  it('flags a Japanese draft when most rows have no Japanese', () => {
    assert.equal(languageMismatch(ja, 'ja'), false);
    assert.equal(languageMismatch({ items: [{ description: 'LP制作', quantity: 1, unit_price: 1 }, { description: 'CSV', quantity: 1, unit_price: 1 }] }, 'ja'), false);
    assert.equal(languageMismatch(en, 'ja'), true);
    assert.equal(languageMismatch({ items: [{ description: 'Design（人日）', quantity: 1, unit_price: 1 }] }, 'ja'), true, 'a Japanese unit label alone does not make a row Japanese');
  });
  it('has a stricter rule for each language', () => {
    assert.match(strictLanguageRule('en'), /English only/);
    assert.match(strictLanguageRule('ja'), /Japanese only/);
  });
});

describe('draftEstimate language retry', () => {
  const env = { ANTHROPIC_API_KEY: 'k' };

  it('does not retry when the rows are already in the right language', async () => {
    const calls: Record<string, any>[] = [];
    const result = await draftEstimate('We need a website with a contact form.', { env, lang: 'ja', client: claude([en], calls) });
    assert.equal(calls.length, 1);
    assert.ok(calls[0].messages[0].content.startsWith('<output_language>English</output_language>'), 'the email language wins over the UI language');
    assert.equal(result.warnings, undefined);
  });

  it('retries Claude once with a stricter instruction and uses the corrected draft', async () => {
    const calls: Record<string, any>[] = [];
    const result = await draftEstimate('We need a website with a contact form.', { env, lang: 'en', client: claude([ja, en], calls) });
    assert.equal(calls.length, 2);
    assert.equal(calls[0].system, SYSTEM_PROMPT);
    assert.equal(calls[1].system, SYSTEM_PROMPT + strictLanguageRule('en'));
    assert.deepEqual(result.draft.items, en.items);
    assert.equal(result.warnings, undefined);
  });

  it('keeps the retried draft but flags it when the language is still wrong', async () => {
    const calls: Record<string, any>[] = [];
    const result = await draftEstimate('We need a website with a contact form.', { env, lang: 'en', client: claude([ja], calls) });
    assert.equal(calls.length, 2, 'only one retry');
    assert.equal(result.draft.items[0].description, 'デザイン (person-days)', 'the unit label is normalised, the Japanese word is not');
    assert.deepEqual(result.warnings, ['languageMismatch']);
  });

  it('keeps the first draft, flagged, when the retry fails', async () => {
    const result = await quietly(() => draftEstimate('We need a website with a contact form.', { env, lang: 'en', client: claude([ja, new Error('down')]) }));
    assert.equal(result.draft.items[0].description, 'デザイン (person-days)');
    assert.deepEqual(result.warnings, ['languageMismatch']);
  });

  it('does the same for the local model, with the stricter rule in the system message', async () => {
    const bodies: Record<string, any>[] = [];
    const result = await draftEstimate('ロゴを3案お願いします。', { env: { AI_PROVIDER: 'ollama' }, lang: 'en', fetch: local([en, ja], bodies) });
    assert.equal(bodies.length, 2);
    assert.ok(bodies[0].messages[1].content.startsWith('<output_language>Japanese</output_language>'));
    assert.ok(!bodies[0].messages[0].content.includes('IMPORTANT'));
    assert.ok(bodies[1].messages[0].content.endsWith(strictLanguageRule('ja')));
    assert.deepEqual(result.draft.items, ja.items);
    assert.equal(result.warnings, undefined);
  });

  it('demo mode still follows the UI language and is never retried', async () => {
    const result = await draftEstimate('5ページのサイトをお願いします', { env: { AI_DEMO_MODE: '1' }, lang: 'en' });
    assert.equal(result.mode, 'demo');
    assert.ok(result.draft.items.every((i) => !/[ぁ-んァ-ン]/.test(i.description)));
    assert.equal(result.warnings, undefined);
  });
});

describe('draftEstimate client name fallback', () => {
  const env = { ANTHROPIC_API_KEY: 'k' };
  it('fills an empty client name from the request', async () => {
    const result = await draftEstimate('架空工房の営業担当です。\n名刺のデザインをお願いします。', { env, client: claude([ja]) });
    assert.equal(result.draft.client_name, '架空工房');
    const local2 = await draftEstimate('バナーを3枚お願いします。\n\n架空文具店', { env: { AI_PROVIDER: 'ollama' }, fetch: local([ja]) });
    assert.equal(local2.draft.client_name, '架空文具店');
  });
  it("keeps the model's own client name and leaves it empty when the request names nobody", async () => {
    const named = await draftEstimate('架空工房の営業担当です。名刺をお願いします。', { env, client: claude([{ ...ja, client_name: '架空工房株式会社' }]) });
    assert.equal(named.draft.client_name, '架空工房株式会社');
    const none = await draftEstimate('名刺のデザインをお願いします。', { env, client: claude([ja]) });
    assert.equal(none.draft.client_name, '');
  });
});

describe('draftEstimate unit labels', () => {
  it("normalises both providers' unit labels before the language check", async () => {
    const leaked = { ...en, items: [{ description: 'Bug fixes (人日)', quantity: 2, unit_price: 800 }] };
    const calls: Record<string, any>[] = [];
    const result = await draftEstimate('Please fix the layout bugs on our dashboard.', { env: { ANTHROPIC_API_KEY: 'k' }, lang: 'en', client: claude([leaked], calls) });
    assert.equal(result.draft.items[0].description, 'Bug fixes (person-days)');
    assert.equal(calls.length, 1, 'a unit label alone does not cost a retry');
    const local2 = await draftEstimate('保守を12ヶ月お願いします。', { env: { AI_PROVIDER: 'ollama' }, fetch: local([{ ...ja, items: [{ description: '保守（ヶ月）', quantity: 12, unit_price: 20000 }] }]) });
    assert.equal(local2.draft.items[0].description, '保守（月）');
  });
});
