/**
 * Source notes: the request phrases an AI-drafted row came from, kept with the row.
 * Runner: node:test + node:assert/strict
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { itemSourceNotes, sourceNotePhrases, MAX_SOURCE_NOTE_CHARS } from '../../lib/draft-sources';
import { toItemForms, toRequestBody, type FormFields } from '../../lib/estimate-form';
import { MAX_SOURCE_CHARS, validateBody } from '../../lib/estimate-validation';

const text = 'We need a booking page,  same setup as last quarter, and Google Calendar sync.';
const at = (phrase: string) => {
  const start = text.indexOf(phrase);
  return { start, end: start + phrase.length };
};

describe('itemSourceNotes', () => {
  it('joins each row\'s phrases, one per line, and leaves rows without a source undefined', () => {
    const notes = itemSourceNotes(text, [[at('booking page')], [], [at('Google Calendar sync'), at('same setup as last quarter')]], 4);
    assert.deepEqual(notes, ['booking page', undefined, 'Google Calendar sync\nsame setup as last quarter', undefined]);
  });

  it('drops ranges outside the text and repeated phrases, and collapses whitespace', () => {
    const spaced = { start: text.indexOf('page,') , end: text.indexOf('same') + 4 };
    const notes = itemSourceNotes(text, [[{ start: -1, end: 3 }, { start: 5, end: 5 }, at('booking page'), at('booking page'), spaced]], 1);
    assert.equal(notes[0], 'booking page\npage, same');
  });

  it('cuts at whole phrases to stay within the limit', () => {
    const long = 'x'.repeat(600) + ' ' + 'y'.repeat(600);
    const notes = itemSourceNotes(long, [[{ start: 0, end: 600 }, { start: 601, end: 1201 }]], 1);
    assert.equal(notes[0], 'x'.repeat(600));
    assert.ok(MAX_SOURCE_NOTE_CHARS <= MAX_SOURCE_CHARS);
  });

  it('copes with no sources at all', () => {
    assert.deepEqual(itemSourceNotes(text, undefined, 2), [undefined, undefined]);
  });
});

describe('sourceNotePhrases', () => {
  it('splits a saved note back into phrases', () => {
    assert.deepEqual(sourceNotePhrases('a\n b \n\n'), ['a', 'b']);
    assert.deepEqual(sourceNotePhrases(null), []);
    assert.deepEqual(sourceNotePhrases(undefined), []);
  });
});

describe('form keeps the note with its row', () => {
  const fields = (items: FormFields['items']): FormFields => ({
    title: 'T', clientName: 'C', currency: 'JPY', taxRate: '10', pstRate: '0', notes: '',
    validDays: '30', paymentTerms: 'net30', items,
  });

  it('carries a stored note into the form and back into the request body', () => {
    const items = toItemForms([
      { description: 'Booking page', quantity: 1, unit_price: 800, source: 'booking page' },
      { description: 'PM', quantity: 1, unit_price: 500, source: null },
    ]);
    assert.equal(items[0].source, 'booking page');
    assert.equal('source' in items[1], false);
    const body = toRequestBody(fields(items));
    assert.equal(body.items[0].source, 'booking page');
    assert.equal('source' in body.items[1], false);
  });
});

describe('validateBody: item source', () => {
  const base = { title: 'T', client_name: 'C', tax_rate: 10 };
  const item = (source: unknown) => ({ description: 'Row', quantity: 1, unit_price: 1, source });

  it('keeps a trimmed note, and stores null for none or blank', () => {
    const r = validateBody({ ...base, items: [item(' booking page '), item(undefined), item(null), item('  ')] });
    assert.ok('data' in r);
    assert.deepEqual(r.data.items.map((i) => i.source), ['booking page', null, null, null]);
  });

  it('rejects a note that is not text or too long', () => {
    assert.deepEqual(validateBody({ ...base, items: [item(42)] }), { error: 'item_invalid' });
    assert.deepEqual(validateBody({ ...base, items: [item('x'.repeat(MAX_SOURCE_CHARS + 1))] }), { error: 'item_invalid' });
    assert.ok('data' in validateBody({ ...base, items: [item('x'.repeat(MAX_SOURCE_CHARS))] }));
  });
});
