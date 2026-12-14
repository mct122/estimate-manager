/** Component unit tests: estimate form (totals, validation, save, AI draft) with fetch faked. */
import { fakeFetch, json, pushed, testRouter } from './dom';
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { AppHeader, LanguageProvider } from '../../components/LanguageProvider';
import EstimateForm, { type EstimateFormData } from '../../components/EstimateForm';

const JA = '日本語';
const ui = (props: { initial?: EstimateFormData; estimateId?: string } = {}) => (
  <AppRouterContext.Provider value={testRouter as never}>
    <LanguageProvider>
      <AppHeader />
      <EstimateForm {...props} />
    </LanguageProvider>
  </AppRouterContext.Provider>
);
const input = (label: string | RegExp) => screen.getByLabelText(label) as HTMLInputElement;
const type = (label: string | RegExp, value: string) => fireEvent.change(input(label), { target: { value } });
const text = () => document.body.textContent ?? '';

function fillValid() {
  type(/^Project name/, 'Shop site');
  type(/^Client/, 'Example Co.');
  type('Line 1 item', 'Design');
  type('Line 1 quantity', '3');
  type('Line 1 unit price', '20000');
}

describe('EstimateForm', () => {
  beforeEach(() => { localStorage.clear(); pushed.length = 0; });
  afterEach(cleanup);

  it('starts with one empty line, 10% tax and the AI panel on a new estimate', () => {
    render(ui());
    assert.equal(screen.getByRole('heading', { level: 1 }).textContent, 'New estimate');
    assert.equal(input(/^Tax rate/).value, '10');
    assert.equal(input('Line 1 quantity').value, '1');
    assert.ok(screen.getByRole('region', { name: 'Draft line items with AI' }));
  });

  it('recalculates subtotal, tax and total as lines change', () => {
    render(ui());
    fillValid();
    fireEvent.click(screen.getByRole('button', { name: '+ Add line item' }));
    type('Line 2 item', 'Build');
    type('Line 2 quantity', '2');
    type('Line 2 unit price', '333');
    type(/^Tax rate/, '3');
    // 60,000 + 666 = 60,666; tax 3% = 1,819.98 -> 1,820; total 62,486
    assert.ok(text().includes('¥60,666'), text());
    assert.ok(text().includes('¥1,820'));
    assert.ok(text().includes('¥62,486'));
  });

  it('shows a dash instead of a misleading total for invalid numbers', () => {
    render(ui());
    fillValid();
    type('Line 1 quantity', '1.5');
    assert.ok(text().includes('¥—'), text());
    type('Line 1 quantity', '3');
    type(/^Tax rate/, '101');
    assert.ok(text().includes('¥—'));
  });

  it('removes a line but never the last one', () => {
    render(ui());
    fireEvent.click(screen.getByRole('button', { name: '+ Add line item' }));
    assert.equal(screen.getAllByLabelText(/^Line \d+ item$/).length, 2);
    fireEvent.click(screen.getByRole('button', { name: 'Remove line 2' }));
    assert.equal(screen.getAllByLabelText(/^Line \d+ item$/).length, 1);
    fireEvent.click(screen.getByRole('button', { name: 'Remove line 1' }));
    assert.equal(screen.getAllByLabelText(/^Line \d+ item$/).length, 1);
  });

  it('blocks saving with field errors and sends nothing', () => {
    const calls = fakeFetch(() => json({}));
    render(ui());
    type('Line 1 quantity', '0');
    type('Line 1 unit price', '-1');
    fireEvent.click(screen.getByRole('button', { name: 'Save (draft)' }));
    for (const message of ['Project name is required (max 200 characters)', 'Client is required (max 200 characters)',
      'Item name is required (max 500 characters)', 'Enter a whole number of 1 or more', 'Enter a whole number of 0 or more']) {
      assert.ok(text().includes(message), message);
    }
    assert.equal(calls.filter((c) => c.init?.method === 'POST').length, 0);
  });

  it('shows validation messages in the selected language', () => {
    render(ui());
    fireEvent.click(screen.getByRole('button', { name: 'Save (draft)' }));
    fireEvent.click(screen.getByRole('button', { name: JA }));
    assert.ok(text().includes('案件名は必須です'), text());
  });

  it('POSTs a trimmed body once and returns to the list', async () => {
    const calls = fakeFetch(() => json({ id: 1 }, 201));
    render(ui());
    fillValid();
    type(/^Project name/, '  Shop site  ');
    const save = screen.getByRole('button', { name: 'Save (draft)' });
    await act(async () => { fireEvent.click(save); fireEvent.click(save); });
    await waitFor(() => assert.deepEqual(pushed, ['/']));
    const posts = calls.filter((c) => c.init?.method === 'POST');
    assert.equal(posts.length, 1, 'double click saves once');
    assert.equal(posts[0].url, '/api/estimates');
    assert.deepEqual(JSON.parse(String(posts[0].init!.body)), {
      title: 'Shop site', client_name: 'Example Co.', tax_rate: 10,
      items: [{ description: 'Design', quantity: 3, unit_price: 20000 }],
    });
  });

  it('PUTs to the estimate when editing and keeps notes', async () => {
    const calls = fakeFetch(() => json({ id: 7 }));
    render(ui({ estimateId: '7', initial: { title: 'A', client_name: 'B', tax_rate: 8, notes: 'N', items: [{ description: 'X', quantity: 2, unit_price: 5 }] } }));
    assert.equal(screen.getByRole('heading', { level: 1 }).textContent, 'Edit estimate');
    assert.equal(screen.queryByRole('region', { name: 'Draft line items with AI' }), null);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Update' })); });
    await waitFor(() => assert.deepEqual(pushed, ['/']));
    assert.equal(calls[0].url, '/api/estimates/7');
    assert.equal(calls[0].init!.method, 'PUT');
    assert.equal(JSON.parse(String(calls[0].init!.body)).notes, 'N');
  });

  it('keeps the input and explains a server error (English summary, Japanese detail)', async () => {
    fakeFetch(() => json({ error: 'titleは必須です' }, 400));
    render(ui());
    fillValid();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save (draft)' })); });
    assert.equal(screen.getByRole('alert').textContent, 'Could not save.');
    assert.equal(input(/^Project name/).value, 'Shop site');
    fireEvent.click(screen.getByRole('button', { name: JA }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '保存（下書き）' })); });
    assert.equal(screen.getByRole('alert').textContent, 'titleは必須です');
    assert.deepEqual(pushed, []);
  });

  it('keeps the input when the network fails and lets the user retry', async () => {
    let fail = true;
    const calls = fakeFetch(() => { if (fail) throw new TypeError('offline'); return json({ id: 1 }, 201); });
    render(ui());
    fillValid();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save (draft)' })); });
    assert.ok(screen.getByRole('alert').textContent!.includes('Your input is kept'));
    fail = false;
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save (draft)' })); });
    await waitFor(() => assert.deepEqual(pushed, ['/']));
    // Two save attempts (the open AI panel also asks for its mode with a GET).
    assert.equal(calls.filter((c) => c.init?.method === 'POST').length, 2);
  });

  it('fills the form from an AI draft and clears earlier errors', async () => {
    fakeFetch((url, init) => init?.method === 'POST'
      ? json({ mode: 'demo', model: null, draft: { title: 'Corporate site', client_name: 'Minato Bakery', items: [
        { description: 'UI design (person-days)', quantity: 5, unit_price: 60000 },
        { description: 'Page production (pages)', quantity: 5, unit_price: 30000 },
      ], assumptions: ['Launch by end of March'] } })
      : json({ mode: 'demo' }));
    render(ui());
    fireEvent.click(screen.getByRole('button', { name: 'Save (draft)' }));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); // AI panel is open by default
    type('Project description or email', 'We need a 5-page site');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Draft line items' })); });
    assert.equal(input(/^Project name/).value, 'Corporate site');
    assert.equal(input(/^Client/).value, 'Minato Bakery');
    assert.equal(input('Line 2 item').value, 'Page production (pages)');
    assert.ok(!text().includes('Project name is required'));
    assert.ok(text().includes('¥450,000'));
  });
});
