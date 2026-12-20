/** The text around a rolling amount matches the plain money format. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { moneyAffixes } from '../../components/MoneyFlow';

describe('moneyAffixes', () => {
  it('splits each currency format around the number', () => {
    assert.deepEqual(moneyAffixes('en', 'CAD'), ['CA$', '']);
    assert.deepEqual(moneyAffixes('en', 'JPY'), ['¥', '']);
    assert.deepEqual(moneyAffixes('ja', 'JPY'), ['', ' 円']);
    assert.deepEqual(moneyAffixes('ja', 'CAD'), ['', ' カナダドル']);
  });
});
