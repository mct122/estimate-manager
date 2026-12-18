/** The estimate form's pure rules: line amounts, live-total validity, messages and the request body. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyItem, itemAmount, itemNumbersValid, toItemForms, toRequestBody, totalsValid, validateForm,
  type FormFields, type ItemForm,
} from '../../lib/estimate-form';

const item = (quantity: string, unit_price: string, description = 'Design'): ItemForm => ({ description, quantity, unit_price });

const fields = (over: Partial<FormFields> = {}): FormFields => ({
  title: 'Website', clientName: 'Maple Co.', currency: 'JPY', taxRate: '10', pstRate: '0', notes: '',
  validDays: '30', paymentTerms: 'net30', items: [item('2', '5000')], ...over,
});

describe('estimate-form: line items', () => {
  it('starts a new row at quantity 1 and price 0', () => {
    assert.deepEqual(emptyItem(), { description: '', quantity: '1', unit_price: '0' });
  });

  it('turns stored numbers into input text', () => {
    assert.deepEqual(toItemForms([{ description: 'A', quantity: 3, unit_price: 800 }]), [item('3', '800', 'A')]);
  });

  it('multiplies a valid line', () => {
    assert.equal(itemAmount(item('3', '800')), 2400);
    assert.equal(itemAmount(item('1', '0')), 0);
  });

  it('counts an invalid line as 0', () => {
    for (const [q, p] of [['', '100'], ['0', '100'], ['1.5', '100'], ['-1', '100'], ['abc', '100'],
      ['2', ''], ['2', '  '], ['2', '-1'], ['2', '9.5'], ['9007199254740991', '2']]) {
      assert.equal(itemNumbersValid(item(q, p)), false, `${q} x ${p}`);
      assert.equal(itemAmount(item(q, p)), 0, `${q} x ${p}`);
    }
  });
});

describe('estimate-form: totalsValid', () => {
  it('is true for valid lines and a valid tax rate', () => {
    assert.equal(totalsValid(fields()), true);
  });

  it('is false for an invalid line or tax rate', () => {
    assert.equal(totalsValid(fields({ items: [item('2', '5000'), item('0', '1')] })), false);
    for (const taxRate of ['', ' ', '-1', '101', 'abc']) assert.equal(totalsValid(fields({ taxRate })), false, taxRate);
  });

  it('checks PST only for CAD', () => {
    assert.equal(totalsValid(fields({ pstRate: '' })), true);
    assert.equal(totalsValid(fields({ currency: 'CAD', pstRate: '' })), false);
    assert.equal(totalsValid(fields({ currency: 'CAD', pstRate: '7' })), true);
  });
});

describe('estimate-form: validateForm', () => {
  it('returns no errors for a valid form', () => {
    assert.deepEqual(validateForm(fields()), {});
  });

  it('reports each header field', () => {
    assert.deepEqual(
      validateForm(fields({ title: ' ', clientName: 'x'.repeat(201), taxRate: '101', validDays: '' })),
      { title: 'form.err.title', client_name: 'form.err.client', tax_rate: 'form.err.taxRate', valid_days: 'form.err.validDays' },
    );
  });

  it('reports PST only for CAD', () => {
    assert.deepEqual(validateForm(fields({ pstRate: 'abc' })), {});
    assert.deepEqual(validateForm(fields({ currency: 'CAD', pstRate: 'abc' })), { pst_rate: 'form.err.pstRate' });
  });

  it('reports an empty item list', () => {
    assert.deepEqual(validateForm(fields({ items: [] })), { items: 'form.err.items' });
  });

  it('reports item errors by row, keeping valid rows empty', () => {
    assert.deepEqual(validateForm(fields({ items: [item('2', '5000'), item('0', '', ' ')] })), {
      itemErrors: [{}, { description: 'form.err.description', quantity: 'form.err.quantity', unit_price: 'form.err.unitPrice' }],
    });
  });

  it('leaves a product too large for the shared validator, as before', () => {
    assert.deepEqual(validateForm(fields({ items: [item('9007199254740991', '2')] })), {});
  });
});

describe('estimate-form: toRequestBody', () => {
  it('trims text and converts numbers', () => {
    assert.deepEqual(
      toRequestBody(fields({ title: ' Website ', clientName: ' Maple Co. ', notes: ' hello ', items: [item(' 2', '5000 ', ' Design ')] })),
      {
        title: 'Website', client_name: 'Maple Co.', currency: 'JPY', tax_rate: 10, pst_rate: 0, notes: 'hello',
        valid_days: 30, payment_terms: 'net30', items: [{ description: 'Design', quantity: 2, unit_price: 5000 }],
      },
    );
  });

  it('sends PST only for CAD and drops empty notes', () => {
    assert.equal(toRequestBody(fields({ pstRate: '7' })).pst_rate, 0);
    const cad = toRequestBody(fields({ currency: 'CAD', pstRate: '7', notes: '  ' }));
    assert.equal(cad.pst_rate, 7);
    assert.equal(cad.notes, undefined);
  });
});
