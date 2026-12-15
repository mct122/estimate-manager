/** Unit labels at the end of drafted rows are rewritten to the app's own labels. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeUnitLabel, normalizeUnits, unitKey, unitLabel, withoutUnitLabel } from '../../lib/units';

describe('unitKey', () => {
  it('maps the usual spellings in both languages', () => {
    for (const w of ['hour', 'Hours', 'hrs', 'hr', 'h', 'person-hours', '時間']) assert.equal(unitKey(w), 'hour', w);
    for (const w of ['day', 'Days', 'person-day', 'Person-Days', 'man days', '人日', '日']) assert.equal(unitKey(w), 'day', w);
    for (const w of ['month', 'Months', 'mo', '月', 'ヶ月', 'か月', 'カ月']) assert.equal(unitKey(w), 'month', w);
    for (const w of ['page', 'Pages', 'P', 'ページ']) assert.equal(unitKey(w), 'page', w);
    for (const w of ['item', 'items', 'pcs', 'pc', 'piece', 'lump sum', 'set', '式', '一式', '個']) assert.equal(unitKey(w), 'item', w);
  });
  it('leaves anything that is not exactly a unit word', () => {
    for (const w of ['3案', '5 pages', 'frontend development', 'Weeks', '人月', 'スクリーン', '']) assert.equal(unitKey(w), null, w);
  });
});

describe('unitLabel', () => {
  it("uses the app's labels in each language, lump sum for a single item", () => {
    assert.equal(unitLabel('day', 'en'), '(person-days)');
    assert.equal(unitLabel('day', 'ja'), '（人日）');
    assert.equal(unitLabel('hour', 'ja'), '（時間）');
    assert.equal(unitLabel('month', 'en'), '(months)');
    assert.equal(unitLabel('page', 'ja'), '（ページ）');
    assert.equal(unitLabel('item', 'en', 1), '(lump sum)');
    assert.equal(unitLabel('item', 'ja', 1), '（一式）');
    assert.equal(unitLabel('item', 'en', 3), '(items)');
    assert.equal(unitLabel('item', 'ja', 3), '（個）');
  });
});

describe('normalizeUnitLabel', () => {
  it('rewrites the trailing bracket into the draft language', () => {
    assert.equal(normalizeUnitLabel('Frontend Bug Fixes (人日)', 'en'), 'Frontend Bug Fixes (person-days)');
    assert.equal(normalizeUnitLabel('Testing (Person-Days)', 'en'), 'Testing (person-days)');
    assert.equal(normalizeUnitLabel('Layout fixes (hrs)', 'en'), 'Layout fixes (hours)');
    assert.equal(normalizeUnitLabel('デザイン (person-days)', 'ja'), 'デザイン（人日）');
    assert.equal(normalizeUnitLabel('保守（ヶ月）', 'ja'), '保守（月）');
    assert.equal(normalizeUnitLabel('バナー制作（pcs）', 'ja', 3), 'バナー制作（個）');
    assert.equal(normalizeUnitLabel('Server move (一式)', 'en', 1), 'Server move (lump sum)');
  });
  it('leaves rows without a known unit bracket unchanged', () => {
    for (const d of ['ロゴデザイン案作成（3案）', 'Monthly maintenance', 'Design (5 pages)', 'カートエラー修正（フロントエンド開発（人日））', '(人日)']) {
      assert.equal(normalizeUnitLabel(d, 'en'), d, d);
    }
  });
  it('applies to every row with its own quantity', () => {
    const draft = { title: 't', items: [{ description: 'Banners (pcs)', quantity: 3, unit_price: 1 }, { description: 'Setup (pcs)', quantity: 1, unit_price: 1 }] };
    assert.deepEqual(normalizeUnits(draft, 'en').items.map((i) => i.description), ['Banners (items)', 'Setup (lump sum)']);
    assert.equal(normalizeUnits(draft, 'en').title, 't');
  });
});

describe('withoutUnitLabel', () => {
  it('drops only a known trailing unit label', () => {
    assert.equal(withoutUnitLabel('Design（人日）'), 'Design');
    assert.equal(withoutUnitLabel('Logo concepts (3案)'), 'Logo concepts (3案)');
    assert.equal(withoutUnitLabel('Monthly maintenance'), 'Monthly maintenance');
  });
});
