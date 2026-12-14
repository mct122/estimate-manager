/** Component unit tests: estimate list page and AI draft panel, with the API faked. */
import { fakeFetch, json, testRouter } from './dom';
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { AppHeader, LanguageProvider } from '../../components/LanguageProvider';
import HomePage from '../../app/page';
import AiDraftPanel from '../../components/AiDraftPanel';
import type { EstimateDraft } from '../../lib/ai-estimate';

const wrap = (node: React.ReactNode) => (
  <AppRouterContext.Provider value={testRouter as never}>
    <LanguageProvider>
      <AppHeader />
      {node}
    </LanguageProvider>
  </AppRouterContext.Provider>
);
const rows = [
  { id: 1, title: 'Corporate site', client_name: 'Minato Bakery', status: 'sent', currency: 'JPY', total_amount: 1234567, created_at: '2026-12-01T09:00:00Z' },
  { id: 2, title: 'Rental system', client_name: 'Sakura Office', status: 'draft', currency: 'CAD', total_amount: 0, created_at: '2026-12-02T09:00:00Z' },
];
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

describe('Estimate list page', () => {
  beforeEach(() => localStorage.clear());
  afterEach(cleanup);

  it('lists estimates with formatted totals and dates', async () => {
    fakeFetch(() => json(rows));
    render(wrap(<HomePage />));
    await settle();
    const table = screen.getByRole('table');
    assert.equal(within(table).getAllByRole('row').length, 3);
    assert.ok(table.textContent!.includes('¥1,234,567'));
    assert.ok(table.textContent!.includes('CA$0'), 'each row uses its own currency');
    assert.ok(table.textContent!.includes('2026-12-01'));
    assert.equal(screen.getByRole('link', { name: '+ New estimate' }).getAttribute('href'), '/estimates/new');
  });

  it('keeps rows calm: the project name opens the preview and the actions are quiet', async () => {
    fakeFetch(() => json(rows));
    render(wrap(<HomePage />));
    await settle();
    const table = screen.getByRole('table');
    assert.equal(within(table).getByRole('link', { name: 'Corporate site' }).getAttribute('href'), '/estimates/1');
    assert.equal(within(table).queryAllByRole('button', { name: 'Preview' }).length, 0);
    const actions = within(within(table).getAllByRole('row')[1]).getAllByRole('button');
    assert.deepEqual(actions.map((b) => b.textContent), ['Edit', 'Duplicate', 'Delete']);
    for (const button of actions) {
      assert.ok(button.className.includes('btn-ghost'), button.className);
      assert.ok(!button.className.includes('btn-danger'), 'no solid red button in every row');
    }
  });

  it('shows each status once, as a colored control', async () => {
    fakeFetch(() => json(rows));
    render(wrap(<HomePage />));
    await settle();
    const table = screen.getByRole('table');
    const row = within(table).getAllByRole('row')[1];
    assert.equal(within(row).getAllByText('Sent').length, 1, 'no badge next to the select');
    assert.ok(within(row).getByLabelText('Change status').className.includes('status-sent'));
    assert.equal(table.querySelectorAll('.badge').length, 0);
  });

  it('filters the list by currency', async () => {
    const calls = fakeFetch(() => json([]));
    render(wrap(<HomePage />));
    await settle();
    fireEvent.change(screen.getByLabelText('Currency'), { target: { value: 'CAD' } });
    await settle();
    const last = new URL(calls.at(-1)!.url, 'http://localhost');
    assert.equal(last.searchParams.get('currency'), 'CAD');
    assert.ok(screen.getByText('No estimates match. Try different filters.'));
    fireEvent.change(screen.getByLabelText('Currency'), { target: { value: '' } });
    await settle();
    assert.equal(new URL(calls.at(-1)!.url, 'http://localhost').searchParams.get('currency'), null);
  });

  it('shows a pipeline summary per currency above the list', async () => {
    const summary = [
      { currency: 'CAD', month: '2026-12', won_this_month: { amount: 27552, count: 1 }, pending: { amount: 15173, count: 1 }, won_count: 2, lost_count: 1, win_rate: 67 },
      { currency: 'JPY', month: '2026-12', won_this_month: { amount: 0, count: 0 }, pending: { amount: 0, count: 0 }, won_count: 0, lost_count: 0, win_rate: null },
    ];
    const calls = fakeFetch((url) => json(url.startsWith('/api/estimates/summary') ? summary : rows));
    render(wrap(<HomePage />));
    await settle();
    const section = screen.getByRole('region', { name: 'Pipeline summary' });
    const cad = within(section).getByRole('article', { name: 'Pipeline summary: CAD (CA$)' });
    assert.ok(cad.textContent!.includes('Won this month'));
    assert.ok(cad.textContent!.includes('CA$27,552'));
    assert.ok(cad.textContent!.includes('Awaiting reply'));
    assert.ok(cad.textContent!.includes('CA$15,173'));
    assert.ok(cad.textContent!.includes('67%'));
    assert.ok(cad.textContent!.includes('2 won of 3 decided'));
    const jpy = within(section).getByRole('article', { name: 'Pipeline summary: JPY (¥)' });
    assert.ok(jpy.textContent!.includes('¥0'));
    assert.ok(jpy.textContent!.includes('—'));
    assert.ok(jpy.textContent!.includes('Nothing decided yet'));
    assert.ok(
      section.compareDocumentPosition(screen.getByRole('table')) & Node.DOCUMENT_POSITION_FOLLOWING,
      'the summary sits above the table',
    );
    fireEvent.change(screen.getByLabelText('Currency'), { target: { value: 'CAD' } });
    await settle();
    const summaryCalls = calls.filter((c) => c.url.startsWith('/api/estimates/summary'));
    assert.equal(summaryCalls.at(-1)!.url, '/api/estimates/summary?currency=CAD');
    fireEvent.click(screen.getByRole('button', { name: 'Sent' }));
    await settle();
    assert.equal(
      calls.filter((c) => c.url.startsWith('/api/estimates/summary')).length,
      summaryCalls.length,
      'the status filter narrows the table, not the summary',
    );
  });

  it('hides the summary when its request fails, and shows it in Japanese', async () => {
    fakeFetch((url) => (url.startsWith('/api/estimates/summary') ? json({ error: 'x' }, 500) : json(rows)));
    render(wrap(<HomePage />));
    await settle();
    assert.equal(screen.queryByRole('region', { name: 'Pipeline summary' }), null);
    assert.ok(screen.getByRole('table'), 'the list still works');
    cleanup();
    localStorage.setItem('lang', 'ja');
    const summary = [{ currency: 'JPY', month: '2026-12', won_this_month: { amount: 11000, count: 1 }, pending: { amount: 0, count: 0 }, won_count: 1, lost_count: 1, win_rate: 50 }];
    fakeFetch((url) => json(url.startsWith('/api/estimates/summary') ? summary : rows));
    render(wrap(<HomePage />));
    await settle();
    const section = screen.getByRole('region', { name: '案件の状況' });
    assert.ok(section.textContent!.includes('今月の受注'));
    assert.ok(section.textContent!.includes('11,000 円'));
    assert.ok(section.textContent!.includes('結果が出た2件中 1件受注'));
  });

  it('leads with the AI draft call to action', async () => {
    fakeFetch(() => json(rows));
    render(wrap(<HomePage />));
    await settle();
    assert.ok(screen.getByRole('heading', { name: /Paste a client email/ }));
    assert.equal(screen.getByRole('link', { name: 'Draft from an email' }).getAttribute('href'), '/estimates/new');
  });

  it('sends the status filter and the trimmed search text to the API', async () => {
    const calls = fakeFetch(() => json([]));
    render(wrap(<HomePage />));
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Sent' }));
    await settle();
    fireEvent.change(screen.getByLabelText('Search by client'), { target: { value: '  Minato & Co  ' } });
    await settle();
    const last = new URL(calls.at(-1)!.url, 'http://localhost');
    assert.equal(last.searchParams.get('status'), 'sent');
    assert.equal(last.searchParams.get('client_name'), 'Minato & Co');
    assert.ok(screen.getByText('No estimates match. Try different filters.'));
  });

  it('tells an empty list apart from a failed request, and retries', async () => {
    let fail = true;
    fakeFetch(() => (fail ? json({ error: 'x' }, 500) : json([])));
    render(wrap(<HomePage />));
    await settle();
    assert.ok(screen.getByText('Could not load estimates. Check your connection and retry.'));
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await settle();
    assert.ok(screen.getByText('No estimates yet. Use "New estimate" to create one.'));
  });

  it('asks before deleting, and does nothing when cancelled', async () => {
    const calls = fakeFetch(() => json(rows));
    const asked: string[] = [];
    window.confirm = (message?: string) => { asked.push(String(message)); return false; };
    render(wrap(<HomePage />));
    await settle();
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' })[0]);
    await settle();
    assert.ok(asked[0].includes('"Corporate site"'));
    assert.equal(calls.filter((c) => c.init?.method === 'DELETE').length, 0);
  });

  it('deletes after confirmation, shows a notice and reloads', async () => {
    const calls = fakeFetch((url, init) => (init?.method === 'DELETE' ? new Response(null, { status: 204 }) : json(rows)));
    window.confirm = () => true;
    render(wrap(<HomePage />));
    await settle();
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' })[1]);
    await settle();
    assert.equal(calls.find((c) => c.init?.method === 'DELETE')!.url, '/api/estimates/2');
    assert.ok(screen.getByText('Estimate deleted.'));
    assert.ok(calls.filter((c) => !c.init?.method).length >= 2, 'list reloaded');
  });

  it('changes status with PATCH and reports failures', async () => {
    const calls = fakeFetch((url, init) => (init?.method === 'PATCH' ? json({ error: 'x' }, 500) : json(rows)));
    render(wrap(<HomePage />));
    await settle();
    fireEvent.change(screen.getAllByLabelText('Change status')[0], { target: { value: 'won' } });
    await settle();
    const patch = calls.find((c) => c.init?.method === 'PATCH')!;
    assert.equal(patch.url, '/api/estimates/1/status');
    assert.deepEqual(JSON.parse(String(patch.init!.body)), { status: 'won' });
    assert.ok(screen.getByText(/The action failed/));
  });

  it('renders the same list in Japanese', async () => {
    localStorage.setItem('lang', 'ja');
    fakeFetch(() => json(rows));
    render(wrap(<HomePage />));
    await settle();
    assert.ok(screen.getByRole('heading', { name: '見積書一覧' }));
    assert.ok(screen.getByRole('table').textContent!.includes('1,234,567 円'));
  });
});

describe('AI draft panel', () => {
  beforeEach(() => localStorage.clear());
  afterEach(cleanup);
  const draft: EstimateDraft = { title: 'T', client_name: 'C', items: [{ description: 'A', quantity: 1, unit_price: 1 }], assumptions: ['Check the deadline'] };

  it('is open by default with the mode badge, and can be collapsed', async () => {
    fakeFetch(() => json({ mode: 'demo' }));
    render(wrap(<AiDraftPanel onApply={() => {}} />));
    await settle();
    const toggle = screen.getByRole('button', { name: /Draft line items from an email/ });
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');
    assert.ok(screen.getByText('Demo mode (rule-based, no API key)'));
    fireEvent.click(toggle);
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(screen.queryByLabelText('Project description or email'), null);
  });

  it('labels the live Claude mode', async () => {
    fakeFetch(() => json({ mode: 'claude' }));
    render(wrap(<AiDraftPanel onApply={() => {}} />));
    await settle();
    assert.ok(screen.getByText('Claude API'));
  });

  it('disables the button until there is text, and sample buttons fill the text', async () => {
    fakeFetch(() => json({ mode: 'demo' }));
    render(wrap(<AiDraftPanel onApply={() => {}} />));
    await settle();
    const run = screen.getByRole('button', { name: 'Draft line items' }) as HTMLButtonElement;
    assert.equal(run.disabled, true);
    fireEvent.click(screen.getByRole('button', { name: 'Example: English request' }));
    assert.ok((screen.getByLabelText('Project description or email') as HTMLTextAreaElement).value.length > 50);
    assert.equal(run.disabled, false);
  });

  it('sends the text with the current language and applies the draft', async () => {
    const applied: EstimateDraft[] = [];
    const calls = fakeFetch((url, init) => (init?.method === 'POST' ? json({ mode: 'claude', model: 'claude-opus-5-5', draft }) : json({ mode: 'claude' })));
    localStorage.setItem('lang', 'ja');
    render(wrap(<AiDraftPanel onApply={(d) => applied.push(d)} />));
    await settle();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'LP' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '明細を下書きする' })); });
    assert.deepEqual(JSON.parse(String(calls.find((c) => c.init?.method === 'POST')!.init!.body)), { text: 'LP', lang: 'ja', currency: 'JPY' });
    assert.deepEqual(applied, [draft]);
    assert.ok(screen.getByRole('status').textContent!.includes('claude-opus-5-5'));
    assert.ok(screen.getByText('Check the deadline'));
  });

  it('shows the server message, or a network message, without applying anything', async () => {
    const applied: EstimateDraft[] = [];
    let offline = false;
    fakeFetch((url, init) => {
      if (!init?.method) return json({ mode: 'demo' });
      if (offline) throw new TypeError('offline');
      return json({ error: 'Text is too long.' }, 400);
    });
    render(wrap(<AiDraftPanel onApply={(d) => applied.push(d)} />));
    await settle();
    fireEvent.change(screen.getByLabelText('Project description or email'), { target: { value: 'x' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Draft line items' })); });
    assert.equal(screen.getByRole('alert').textContent, 'Text is too long.');
    offline = true;
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Draft line items' })); });
    await waitFor(() => assert.equal(screen.getByRole('alert').textContent, 'Could not create a draft. Check your connection and try again.'));
    assert.equal(applied.length, 0);
  });
});
