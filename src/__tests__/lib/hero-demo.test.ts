/** The list page's hero demo: its content comes from a real sample and the demo drafter. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { HERO_DEMO_MAX_ROWS, HERO_DEMO_SAMPLE, heroDemo } from '../../lib/hero-demo';
import { demoDraft } from '../../lib/demo-drafter';
import { sampleBySlug } from '../../lib/sample-requests';
import { taxLines } from '../../lib/currency';

describe('hero demo content', () => {
  for (const lang of ['en', 'ja'] as const) {
    it(`types the ${lang} sample and shows the drafter's own rows and total`, () => {
      const demo = heroDemo(lang);
      const sample = sampleBySlug(HERO_DEMO_SAMPLE[lang])!;
      assert.equal(demo.email, sample.text);
      const items = demoDraft(sample.text, lang, demo.currency).items;
      assert.ok(items.length > 0);
      assert.ok(demo.rows.length <= HERO_DEMO_MAX_ROWS);
      assert.deepEqual(
        demo.rows.map((r) => r.description),
        items.slice(0, HERO_DEMO_MAX_ROWS).map((i) => i.description),
      );
      const all = items.reduce((sum, i) => sum + i.quantity * i.unit_price, 0);
      assert.equal(demo.subtotal, all);
      assert.equal(demo.rows.reduce((s, r) => s + r.amount, 0) + demo.more.amount, all, 'shown rows + "more" add up');
      assert.equal(demo.more.count, Math.max(0, items.length - HERO_DEMO_MAX_ROWS));
      assert.equal(demo.total, taxLines(all, demo.taxRate).total_amount);
      assert.ok(demo.total > demo.subtotal, 'tax is added');
    });
  }

  it('uses each language\'s default currency', () => {
    assert.equal(heroDemo('ja').currency, 'JPY');
    assert.notEqual(heroDemo('en').currency, 'JPY');
  });
});
