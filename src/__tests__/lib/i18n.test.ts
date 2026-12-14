/**
 * English / Japanese UI dictionary: both languages must cover the same keys
 * with the same placeholders, and no screen may hard-code Japanese text.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_LANG, LANGS, LANG_STORAGE_KEY, MESSAGES, formatYen, isLang, translate, type MessageKey,
} from '../../lib/i18n';
import { DRAFT_MESSAGES, requestLang, sanitizeDraft } from '../../lib/ai-estimate';
import { API_ERRORS } from '../../lib/api-errors';
import { demoDraft } from '../../lib/demo-drafter';
import { COPY_PREFIX, duplicateTitle } from '../../lib/estimate-validation';
import { SAMPLE_REQUESTS } from '../../lib/sample-requests';

const CJK = new RegExp('[\\u3000-\\u30ff\\u4e00-\\u9fff\\uff00-\\uffef]');
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const keys = Object.keys(MESSAGES.en) as MessageKey[];

describe('i18n dictionary', () => {
  it('defaults to English and knows exactly en and ja', () => {
    assert.equal(DEFAULT_LANG, 'en');
    assert.deepEqual(LANGS, ['en', 'ja']);
    assert.equal(LANG_STORAGE_KEY, 'lang');
  });
  it('has the same keys in both languages', () => {
    assert.deepEqual(Object.keys(MESSAGES.ja).sort(), [...keys].sort());
    assert.ok(keys.length > 100, `only ${keys.length} keys`);
  });
  it('has no empty strings and the same placeholders in both languages', () => {
    for (const key of keys) {
      assert.ok(MESSAGES.en[key].trim(), `en ${key} is empty`);
      assert.ok(MESSAGES.ja[key].trim(), `ja ${key} is empty`);
      assert.deepEqual(placeholders(MESSAGES.ja[key]), placeholders(MESSAGES.en[key]), key);
    }
  });
  it('keeps English text free of Japanese characters', () => {
    for (const key of keys) assert.doesNotMatch(MESSAGES.en[key], CJK, key);
  });
  it('keeps server-generated English text free of Japanese characters', () => {
    // API error messages, AI draft errors, the copy prefix and demo drafts in English mode.
    for (const [code, message] of Object.entries(API_ERRORS)) assert.doesNotMatch(message, CJK, code);
    for (const [code, message] of Object.entries(DRAFT_MESSAGES.en)) assert.doesNotMatch(message, CJK, code);
    assert.doesNotMatch(COPY_PREFIX.en, CJK);
    assert.doesNotMatch(duplicateTitle('Website build', 'en'), CJK);
    for (const sample of SAMPLE_REQUESTS) {
      for (const currency of ['CAD', 'JPY'] as const) {
        // The client name is copied from the request as written, so it is not checked.
        const draft = sanitizeDraft(demoDraft(sample.text, 'en', currency), 'en');
        const texts = [draft.title, ...draft.items.map((i) => i.description), ...draft.assumptions];
        for (const text of texts) assert.doesNotMatch(text, CJK, `${sample.key} ${currency}: ${text}`);
      }
    }
  });
  it('actually translates: most Japanese strings contain Japanese', () => {
    const translated = keys.filter((k) => CJK.test(MESSAGES.ja[k])).length;
    assert.ok(translated / keys.length > 0.9, `${translated}/${keys.length}`);
  });
  it('has a label for every sample request in both languages', () => {
    for (const sample of SAMPLE_REQUESTS) assert.ok(keys.includes(sample.key), sample.key);
  });
});

describe('translate', () => {
  it('fills placeholders and leaves unknown ones visible', () => {
    assert.equal(translate('en', 'ai.filled', { count: 7 }), MESSAGES.en['ai.filled'].replace('{count}', '7'));
    assert.equal(translate('ja', 'list.confirmDelete', { title: 'X' }), MESSAGES.ja['list.confirmDelete'].replace('{title}', 'X'));
    assert.ok(translate('en', 'list.confirmDelete').includes('{title}'));
  });
  it('returns the plain string when there is nothing to fill', () => {
    assert.equal(translate('en', 'app.title'), MESSAGES.en['app.title']);
    assert.equal(translate('ja', 'status.won'), MESSAGES.ja['status.won']);
  });
  it('falls back to English, then to the key itself', () => {
    assert.equal(translate('xx' as never, 'app.title'), MESSAGES.en['app.title']);
    assert.equal(translate('en', 'no.such.key' as MessageKey), 'no.such.key');
  });
});

describe('language helpers', () => {
  it('formats yen per language', () => {
    assert.equal(formatYen('en', 1234567), '¥1,234,567');
    assert.equal(formatYen('ja', 1234567), '1,234,567 円');
    assert.equal(formatYen('en', 0), '¥0');
  });
  it('recognises only supported languages', () => {
    assert.ok(isLang('en') && isLang('ja'));
    for (const v of ['EN', 'fr', '', null, undefined, 1]) assert.equal(isLang(v), false);
  });
  it('reads the language of a draft request, defaulting to English', () => {
    assert.equal(requestLang({ text: 'x', lang: 'ja' }), 'ja');
    assert.equal(requestLang({ text: 'x', lang: 'de' }), 'en');
    assert.equal(requestLang({ text: 'x' }), 'en');
    assert.equal(requestLang(null), 'en');
  });
});

/** Strip comments, then report any Japanese left in .ts/.tsx under a folder. */
function hardCodedJapanese(base: string, dir: string, allow: string[]): string[] {
  const found: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) { found.push(...hardCodedJapanese(base, file, allow)); continue; }
    if (!/\.tsx?$/.test(entry.name)) continue;
    let code = fs.readFileSync(file, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
    for (const ok of allow) code = code.split(ok).join('');
    code.split('\n').forEach((line, i) => {
      if (CJK.test(line)) found.push(`${path.relative(base, file)}:${i + 1}: ${line.trim()}`);
    });
  }
  return found;
}

describe('screens use the dictionary', () => {
  const root = path.join(__dirname, '..', '..');
  it('no page or component hard-codes Japanese text', () => {
    // The toggle's own label and the tab title (which names the app in both languages).
    const allow = ['日本語', '見積書マネージャー'];
    const app = path.join(root, 'app');
    const found = [
      ...hardCodedJapanese(app, app, allow).filter((l) => !/^api[\\/]/.test(l)),
      ...hardCodedJapanese(root, path.join(root, 'components'), allow),
    ];
    assert.deepEqual(found, []);
  });
});
