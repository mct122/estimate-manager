/** Scorer for the AI draft evaluation (scripts/draft-eval/score.ts); rules in docs/draft-eval.md. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectUnit, keywordHit, markdownCompare, markdownTable, matchRows, qtyFits, scoreEmail, totals, wrongLanguageRows,
  type EmailLabel, type Labels, type Row,
} from '../../scripts/draft-eval/score';

const shared: Pick<Labels, 'defaultPrices' | 'commonOptional'> = {
  defaultPrices: {
    CAD: { day: [400, 1500], hour: [50, 200], month: [100, 1500], page: [150, 2000], screen: [150, 2000] },
    JPY: { day: [40000, 120000], hour: [4000, 15000], month: [5000, 150000], page: [20000, 200000], screen: [30000, 300000] },
  },
  commonOptional: [{ name: 'pm', keywords: ['PM', 'project management', '進行管理'] }],
};

const row = (description: string, quantity: number, unit_price: number): Row => ({ description, quantity, unit_price });

const site: EmailLabel = {
  id: 't1', lang: 'en', currency: 'CAD', kind: 'test',
  expected: [
    { name: 'pages', keywords: ['page', 'development'], accept: [
      { unit: 'page', qty: { exact: [5] } },
      { unit: 'day', qty: { min: 2, max: 15 } },
    ] },
    { name: 'form', keywords: ['contact form'], accept: [{ unit: 'day', qty: null }] },
    { name: 'blog', keywords: ['blog'], accept: [{ unit: 'unit', qty: { exact: [24] }, price: [50, 600] }] },
  ],
  optional: [{ name: 'design', keywords: ['design'] }],
  mustNotAppear: [{ name: 'logo', keywords: ['logo'] }],
};

describe('draft eval: unit detection', () => {
  it('reads the unit from the last bracket, in English and Japanese', () => {
    assert.equal(detectUnit('Frontend development (person-days)'), 'day');
    assert.equal(detectUnit('Website pages (5 pages)'), 'page');
    assert.equal(detectUnit('Landing page design (days)'), 'day');
    assert.equal(detectUnit('フロントエンド開発（人日）'), 'day');
    assert.equal(detectUnit('保守（12ヶ月）'), 'month');
    assert.equal(detectUnit('軽微な修正（時間）'), 'hour');
    assert.equal(detectUnit('画面開発（画面）'), 'screen');
    assert.equal(detectUnit('Design (screens) (days)'), 'day');
  });

  it('falls back to the whole description, hours before days', () => {
    assert.equal(detectUnit('Monthly website maintenance'), 'month');
    assert.equal(detectUnit('Bug fixing, 20 hours over 3 days'), 'hour');
    assert.equal(detectUnit('Blog articles'), 'unit');
    assert.equal(detectUnit('Setup'), null);
  });

  it('counts kanji counters only after a number, alone, or as 一式', () => {
    assert.equal(detectUnit('ロゴデザイン（3案）'), 'unit');
    assert.equal(detectUnit('バナー制作（枚）'), 'unit');
    assert.equal(detectUnit('サーバー移行一式'), 'unit');
    assert.equal(detectUnit('日本語対応'), null);
    assert.equal(detectUnit('案件管理'), null);
    assert.equal(detectUnit('SSL設定（日）'), 'day');
  });
});

describe('draft eval: keyword matching', () => {
  it('needs a word start for ASCII keywords, a plain substring for Japanese', () => {
    assert.equal(keywordHit('Development', 'pm'), false);
    assert.equal(keywordHit('PM and QA', 'pm'), true);
    assert.equal(keywordHit('Optimisation', 'optimi'), true);
    assert.equal(keywordHit('物件検索ページ', '検索'), true);
  });

  it('"a+b" needs every part', () => {
    assert.equal(keywordHit('LPデザイン', 'LP+デザイン'), true);
    assert.equal(keywordHit('バナーデザイン', 'LP+デザイン'), false);
  });

  it('pairs rows so a broad keyword cannot steal a row from a narrower item', () => {
    const rows = [row('Contact form page', 1, 500), row('Pages', 5, 300)];
    // Expected 0 ("page") would grab row 0 first; row 0 is the only one for expected 1.
    assert.deepEqual(matchRows([{ keywords: ['page'] }, { keywords: ['contact form'] }], rows), [1, 0]);
    assert.deepEqual(matchRows([{ keywords: ['page'] }, { keywords: ['page'] }, { keywords: ['page'] }], rows), [1, 0, null]);
  });

  it('checks exact and bounded quantities, and skips unstated ones', () => {
    assert.equal(qtyFits(5, { exact: [5] }), true);
    assert.equal(qtyFits(6, { exact: [3, 36] }), false);
    assert.equal(qtyFits(15, { min: 2, max: 15 }), true);
    assert.equal(qtyFits(1, null), null);
  });
});

describe('draft eval: scoring one draft', () => {
  it('scores found items per field and classifies every other row', () => {
    const s = scoreEmail(site, [
      row('Website pages (5 pages)', 5, 600),
      row('Contact form (person-days)', 2, 3000),
      row('Front-end development (person-days)', 4, 800),
      row('Logo refresh (person-days)', 1, 800),
      row('UI design (person-days)', 3, 800),
      row('Project management (person-days)', 2, 800),
      row('SEO audit', 1, 500),
    ], shared);
    assert.equal(s.found, 2);
    assert.deepEqual(s.missed, ['blog']);
    assert.equal(s.unitOk, 2);
    assert.equal(s.qtyScored, 1, 'the form quantity is not stated, so it is not scored');
    assert.equal(s.qtyOk, 1);
    assert.equal(s.priceOk, 1, 'CA$3,000 a day is outside the default 400-1,500');
    assert.deepEqual(s.rows.map((r) => r.kind), ['matched', 'matched', 'split', 'forbidden', 'optional', 'optional', 'extra']);
    assert.equal(s.extra, 1);
    assert.equal(s.forbidden, 1);
  });

  it('judges a row with a wrong or missing unit against the main reading', () => {
    const s = scoreEmail(site, [row('Website pages build (months)', 5, 600)], shared);
    assert.equal(s.items[0].unit, 'month');
    assert.equal(s.items[0].unitOk, false);
    assert.equal(s.items[0].qtyOk, true, '5 still equals the 5 pages of the main reading');
    assert.equal(s.items[0].priceOk, true);
    const days = scoreEmail(site, [row('Website pages (days)', 5, 600)], shared);
    assert.equal(days.items[0].unitOk, true);
    assert.equal(days.items[0].qtyOk, true, '5 days is within 2-15');
  });

  it('uses an item price range over the default one', () => {
    const s = scoreEmail(site, [row('Blog articles (24 articles)', 24, 700)], shared);
    assert.equal(s.items[2].unitOk, true);
    assert.equal(s.items[2].qtyOk, true);
    assert.equal(s.items[2].priceOk, false);
  });

  it('counts a failed draft as everything missed', () => {
    const s = scoreEmail(site, null, shared);
    assert.equal(s.ok, false);
    assert.equal(s.found, 0);
    assert.equal(s.missed.length, 3);
  });

  it('fails loudly when a label has no price range for a reading', () => {
    const bad: EmailLabel = { ...site, expected: [{ name: 'x', keywords: ['x'], accept: [{ unit: 'unit', qty: null }] }] };
    assert.throws(() => scoreEmail(bad, [row('x', 1, 1)], shared), /no price range/);
  });
});

describe('draft eval: totals and table', () => {
  it('adds up per language and prints one column per group', () => {
    const en = scoreEmail(site, [row('Website pages (5 pages)', 5, 600), row('Logo', 1, 1)], shared);
    const ja = scoreEmail({ ...site, id: 't2', lang: 'ja', currency: 'JPY', expected: [
      { name: '保守', keywords: ['保守'], accept: [{ unit: 'month', qty: { exact: [12] } }] },
    ], optional: [], mustNotAppear: [] }, [row('保守（月）', 12, 20000), row('進行管理', 1, 50000)], shared);
    const t = totals([en, ja]);
    assert.equal(t.expected, 4);
    assert.equal(t.found, 2);
    assert.equal(t.forbidden, 1);
    assert.equal(t.emailsWithForbidden, 1);
    assert.equal(t.extra, 0);
    const table = markdownTable([en, ja]);
    assert.match(table, /\| Expected items found \(recall\) \| 2 \/ 4 \(50%\) \| 1 \/ 3 \(33%\) \| 1 \/ 1 \(100%\) \|/);
    assert.match(table, /All \(n = 2\) \| English emails \| Japanese emails/);
    assert.match(markdownTable([]), /n\/a/);
  });
});

describe('draft eval: language and before/after', () => {
  it('counts rows not in the email language', () => {
    const rows = [row('Design (person-days)', 1, 1), row('Bug fixes (人日)', 1, 1), row('LP制作', 1, 1), row('CSV', 1, 1)];
    assert.equal(wrongLanguageRows(rows, 'en'), 2);
    assert.equal(wrongLanguageRows(rows, 'ja'), 2);
    const s = scoreEmail(site, rows, shared);
    assert.equal(s.wrongLanguage, 2);
    assert.equal(totals([s]).emailsWithWrongLanguage, 1);
  });

  it('prints two runs side by side per language', () => {
    const before = [scoreEmail(site, [row('Bug fixes (人日)', 1, 1)], shared)];
    const after = [scoreEmail(site, [row('Website pages (5 pages)', 5, 600)], shared)];
    const table = markdownCompare(before, after);
    assert.match(table, /\| All \(n = 1\): before → after \| English: before → after \| Japanese: before → after \|/);
    assert.match(table, /\| Expected items found \(recall\) \| 0 \/ 3 \(0%\) → 1 \/ 3 \(33%\) \| 0 \/ 3 \(0%\) → 1 \/ 3 \(33%\) \| n\/a → n\/a \|/);
    assert.match(table, /\| Rows not in the email's language \| 1 \(in 1 emails\) → 0 \(in 0 emails\) \|/);
  });
});
