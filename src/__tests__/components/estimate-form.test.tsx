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

  it('starts with one empty line, CAD with 5% GST and the AI panel on a new estimate', () => {
    render(ui());
    assert.equal(screen.getByRole('heading', { level: 1 }).textContent, 'New estimate');
    assert.equal(input(/^Currency/).value, 'CAD');
    assert.equal(input(/^Tax rate/).value, '5');
    assert.ok(screen.getByRole('columnheader', { name: 'Unit price (CAD)' }));
    assert.equal(input('Line 1 quantity').value, '1');
    assert.ok(screen.getByRole('region', { name: 'Paste a client email → draft line items' }));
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
    assert.ok(text().includes('CA$60,666'), text());
    assert.ok(text().includes('CA$1,820'));
    assert.ok(text().includes('CA$62,486'));
  });

  it('shows a dash instead of a misleading total for invalid numbers', () => {
    render(ui());
    fillValid();
    type('Line 1 quantity', '1.5');
    assert.ok(text().includes('CA$—'), text());
    type('Line 1 quantity', '3');
    type(/^Tax rate/, '101');
    assert.ok(text().includes('CA$—'));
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

  it('removing a middle line keeps the other lines and their values', () => {
    render(ui());
    fillValid();
    fireEvent.click(screen.getByRole('button', { name: '+ Add line item' }));
    type('Line 2 item', 'Build');
    fireEvent.click(screen.getByRole('button', { name: '+ Add line item' }));
    type('Line 3 item', 'Test');
    fireEvent.click(screen.getByRole('button', { name: 'Remove line 2' }));
    assert.equal(input('Line 1 item').value, 'Design');
    assert.equal(input('Line 2 item').value, 'Test');
  });

  it('reads each total once as plain text and rolls the digits as decoration', () => {
    render(ui());
    fillValid();
    const total = document.querySelector('.summary-row.total')!;
    assert.equal(total.querySelector('.sr-only')?.textContent, 'CA$63,000');
    assert.equal(total.querySelector('number-flow-react')?.getAttribute('aria-hidden'), 'true');
    type('Line 1 quantity', '1.5');
    assert.equal(total.querySelector('number-flow-react'), null);
    assert.ok(total.textContent?.includes('CA$—'));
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
      title: 'Shop site', client_name: 'Example Co.', currency: 'CAD', tax_rate: 5, pst_rate: 0,
      valid_days: 30, payment_terms: 'net30',
      items: [{ description: 'Design', quantity: 3, unit_price: 20000 }],
    });
  });

  it('PUTs to the estimate when editing and keeps notes', async () => {
    const calls = fakeFetch(() => json({ id: 7 }));
    render(ui({ estimateId: '7', initial: { title: 'A', client_name: 'B', tax_rate: 8, notes: 'N', items: [{ description: 'X', quantity: 2, unit_price: 5 }] } }));
    assert.equal(screen.getByRole('heading', { level: 1 }).textContent, 'Edit estimate');
    assert.equal(screen.queryByRole('region', { name: 'Paste a client email → draft line items' }), null);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Update' })); });
    await waitFor(() => assert.deepEqual(pushed, ['/']));
    assert.equal(calls[0].url, '/api/estimates/7');
    assert.equal(calls[0].init!.method, 'PUT');
    assert.equal(JSON.parse(String(calls[0].init!.body)).notes, 'N');
  });

  it('keeps the input and explains a server error in the current language', async () => {
    fakeFetch(() => json({ error: 'title is required (1-200 characters).', code: 'title_required' }, 400));
    render(ui());
    fillValid();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save (draft)' })); });
    assert.equal(screen.getByRole('alert').textContent, 'Enter a project name (up to 200 characters).');
    assert.equal(input(/^Project name/).value, 'Shop site');
    fireEvent.click(screen.getByRole('button', { name: JA }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '保存（下書き）' })); });
    assert.equal(screen.getByRole('alert').textContent, '案件名を入力してください（200文字以内）');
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
    // The total counts up after a draft (300 ms), then shows the exact value.
    await waitFor(() => assert.ok(text().includes('CA$450,000'), text()));
  });

  describe('motion when a draft lands', () => {
    const draftResponse = (url: string, init?: RequestInit) => init?.method === 'POST'
      ? json({ mode: 'demo', model: null, draft: { title: 'Site', client_name: '', items: [
        { description: 'Design', quantity: 2, unit_price: 500 },
        { description: 'Build', quantity: 4, unit_price: 1000 },
        { description: 'Testing', quantity: 1, unit_price: 500 },
      ], assumptions: [] } })
      : json({ mode: 'demo' });
    // Subtotal 5,500, GST 5% = 275, total 5,775.
    const animated: { target: Element; keyframes: unknown; options: KeyframeAnimationOptions }[] = [];
    const proto = (globalThis as unknown as { Element: { prototype: Record<string, unknown> } }).Element.prototype;
    const win = window as unknown as Record<string, unknown>;
    const reduce = (on: boolean) => {
      win.matchMedia = (query: string) => ({ matches: on && query.includes('reduce'), media: query, addEventListener() {}, removeEventListener() {} });
    };
    beforeEach(() => {
      animated.length = 0;
      proto.animate = function (this: Element, keyframes: unknown, options: KeyframeAnimationOptions) {
        animated.push({ target: this, keyframes, options });
        return { finished: Promise.resolve(), cancel() {}, finish() {}, pause() {}, play() {}, commitStyles() {}, currentTime: 0, playbackRate: 1, playState: 'running', onfinish: null, effect: null };
      };
    });
    afterEach(() => {
      delete proto.animate;
      delete win.matchMedia;
    });
    const draftNow = async () => {
      fakeFetch(draftResponse);
      render(ui());
      await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
      type('Project description or email', 'A site');
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Draft line items' })); });
    };

    it('fades the rows up in order and counts the totals up to the exact value', async () => {
      reduce(false);
      await draftNow();
      const rows = Array.from(document.querySelectorAll('.items-table tbody tr'));
      assert.equal(rows.length, 3);
      // Motion starts one native animation per property (opacity, transform) and row.
      const targets = [...new Set(animated.map((a) => a.target))];
      assert.equal(targets.length, rows.length, 'every row animates');
      assert.ok(targets.every((t, i) => t === rows[i]), 'rows start in order');
      const delayOf = (row: Element) => Number(animated.find((a) => a.target === row)!.options.delay ?? 0);
      const delays = rows.map(delayOf);
      assert.ok(delays[0] < delays[1] && delays[1] < delays[2], `staggered: ${delays}`);
      const props = new Set<string>();
      for (const a of animated) {
        assert.ok(Number(a.options.duration) + Number(a.options.delay ?? 0) <= 300, 'every row settles within 300 ms');
        for (const key of Object.keys(a.keyframes as object)) if (!['offset', 'easing'].includes(key)) props.add(key);
      }
      assert.deepEqual([...props].sort(), ['opacity', 'transform'], 'only opacity and transform: no layout shift');
      assert.ok(!text().includes('CA$5,775'), 'the total starts below its final value');
      await waitFor(() => assert.ok(text().includes('CA$5,775') && text().includes('CA$5,500') && text().includes('CA$275'), text()));
    });

    it('with prefers-reduced-motion, shows the final rows and totals at once with no animation', async () => {
      reduce(true);
      await draftNow();
      assert.equal(animated.length, 0);
      assert.ok(text().includes('CA$5,775') && text().includes('CA$5,500') && text().includes('CA$275'), text());
    });
  });

  it('follows the language until the user picks a currency, and the tax rate until the user types one', () => {
    render(ui());
    fireEvent.click(screen.getByRole('button', { name: JA }));
    assert.equal(input(/^通貨/).value, 'JPY');
    assert.equal(input(/^税率/).value, '10');
    assert.ok(screen.getByRole('columnheader', { name: '単価（円）' }));
    fireEvent.change(input(/^通貨/), { target: { value: 'CAD' } });
    assert.equal(input(/^税率/).value, '5');
    fireEvent.click(screen.getByRole('button', { name: 'EN' }));
    assert.equal(input(/^Currency/).value, 'CAD', 'a picked currency stays when the language changes');
    type(/^Tax rate/, '13');
    fireEvent.change(input(/^Currency/), { target: { value: 'JPY' } });
    assert.equal(input(/^Tax rate/).value, '13', 'a typed tax rate is never overwritten');
    assert.ok(screen.getByRole('columnheader', { name: 'Amount (JPY)' }));
  });

  it('offers a PST line for CAD only and shows it as its own total row', () => {
    render(ui());
    fillValid(); // 3 x 20,000 = 60,000
    assert.equal(input(/^PST rate/).value, '0');
    assert.ok(!text().includes('PST (')); // no empty PST row
    type(/^PST rate/, '7');
    assert.ok(text().includes('GST (5%)'), text());
    assert.ok(text().includes('PST (7%)'));
    assert.ok(text().includes('CA$3,000') && text().includes('CA$4,200') && text().includes('CA$67,200'));
    type(/^PST rate/, '-1');
    assert.ok(text().includes('CA$—'));
    fireEvent.change(input(/^Currency/), { target: { value: 'JPY' } });
    assert.equal(screen.queryByLabelText(/^PST rate/), null, 'JPY has no PST');
    assert.ok(text().includes('Tax (10%)'));
    assert.ok(text().includes('¥66,000'));
  });

  it('blocks saving with an invalid PST rate', () => {
    const calls = fakeFetch(() => json({}));
    render(ui());
    fillValid();
    type(/^PST rate/, '150');
    fireEvent.click(screen.getByRole('button', { name: 'Save (draft)' }));
    assert.ok(text().includes('Enter a PST rate from 0 to 100'));
    assert.equal(calls.filter((c) => c.init?.method === 'POST').length, 0);
  });

  it('sends the chosen currency with the AI draft request', async () => {
    const calls = fakeFetch((url, init) => init?.method === 'POST'
      ? json({ mode: 'demo', model: null, draft: { title: 'T', client_name: '', items: [{ description: 'D', quantity: 1, unit_price: 800 }], assumptions: [] } })
      : json({ mode: 'demo' }));
    render(ui());
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    type('Project description or email', 'A site');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Draft line items' })); });
    const post = calls.find((c) => c.init?.method === 'POST')!;
    assert.deepEqual(JSON.parse(String(post.init!.body)), { text: 'A site', lang: 'en', currency: 'CAD' });
  });

  it('keeps a saved estimate\'s currency and tax rate when editing', async () => {
    const calls = fakeFetch(() => json({ id: 3 }));
    render(ui({ estimateId: '3', initial: { title: 'A', client_name: 'B', currency: 'JPY', tax_rate: 8, notes: null, items: [{ description: 'X', quantity: 2, unit_price: 5000 }] } }));
    assert.equal(input(/^Currency/).value, 'JPY');
    assert.equal(input(/^Tax rate/).value, '8');
    assert.equal(screen.queryByText(/Changing the currency/), null);
    assert.ok(text().includes('¥10,800'), text());
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Update' })); });
    const body = JSON.parse(String(calls[0].init!.body));
    assert.equal(body.currency, 'JPY');
    assert.equal(body.tax_rate, 8);
  });
});
