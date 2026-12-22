/** Sent estimates near or past their last valid day get a follow-up hint in the list. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EXPIRY_SOON_DAYS, expiryOf } from '../../lib/estimate-terms';
import { MESSAGES as messages } from '../../lib/i18n';

const sent = { status: 'sent', created_at: '2026-12-01T09:30:00Z', valid_days: 30 }; // last valid day 2026-12-31

describe('expiryOf', () => {
  it('says nothing while more than a week is left', () => {
    assert.equal(expiryOf(sent, '2026-12-23'), null);
  });
  it('counts the days left inside the last week, 0 on the last valid day', () => {
    assert.deepEqual(expiryOf(sent, '2026-12-24'), { kind: 'soon', days: EXPIRY_SOON_DAYS, until: '2026-12-31' });
    assert.deepEqual(expiryOf(sent, '2026-12-30'), { kind: 'soon', days: 1, until: '2026-12-31' });
    assert.deepEqual(expiryOf(sent, '2026-12-31'), { kind: 'soon', days: 0, until: '2026-12-31' });
  });
  it('marks it expired from the day after, with the days since', () => {
    assert.deepEqual(expiryOf(sent, '2027-01-01'), { kind: 'expired', days: 1, until: '2026-12-31' });
    assert.deepEqual(expiryOf(sent, '2027-01-10T23:59:00Z'), { kind: 'expired', days: 10, until: '2026-12-31' });
  });
  it('only follows up on sent estimates', () => {
    for (const status of ['draft', 'won', 'lost']) assert.equal(expiryOf({ ...sent, status }, '2027-02-01'), null, status);
  });
  it('ignores dates it cannot read', () => {
    assert.equal(expiryOf({ ...sent, created_at: 'bad' }, '2027-01-01'), null);
    assert.equal(expiryOf(sent, 'bad'), null);
    assert.equal(expiryOf({ ...sent, valid_days: undefined as unknown as number }, '2027-01-01'), null);
  });
});

describe('expiry hint text', () => {
  it('exists in English and Japanese', () => {
    for (const key of ['list.expiry.expired', 'list.expiry.today', 'list.expiry.soonOne', 'list.expiry.soonMany'] as const) {
      assert.ok(messages.en[key], key);
      assert.ok(messages.ja[key], key);
    }
    assert.match(messages.en['list.expiry.expired'], /\{date\}/);
    assert.match(messages.ja['list.expiry.soonMany'], /\{count\}/);
  });
});
