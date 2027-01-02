/** Component unit tests: estimate list page and AI draft panel, with the API faked. */
import { fakeFetch, json, testRouter } from './dom';
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { AppFooter, AppHeader, LanguageProvider } from '../../components/LanguageProvider';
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
    // Edit is the one visible action; Duplicate and Delete sit in the "…" menu.
    assert.deepEqual(actions.map((b) => b.textContent || b.getAttribute('aria-label')), ['Edit', 'More actions for Corporate site']);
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
    assert.ok(screen.getByText('No estimates match these filters.'));
    fireEvent.change(screen.getByLabelText('Currency'), { target: { value: '' } });
    await settle();
    assert.equal(new URL(calls.at(-1)!.url, 'http://localhost').searchParams.get('currency'), null);
  });

  it('shows a pipeline summary per currency above the list', async () => {
    const summary = [
      { currency: 'CAD', month: '2026-12', won_this_month: { amount: 27552, count: 1 }, pending: { amount: 23573, count: 3 }, pending_expired: { amount: 15173, count: 1 }, pending_soon: { amount: 8400, count: 2 }, won_count: 2, lost_count: 1, win_rate: 67 },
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
    assert.ok(cad.textContent!.includes('1 past valid-until (CA$15,173)'), 'expired part of the pending amount');
    assert.ok(cad.textContent!.includes('2 valid for 7 days or less (CA$8,400)'), 'part of the pending amount about to lapse');
    assert.ok(cad.textContent!.includes('67%'));
    assert.ok(cad.textContent!.includes('2 won of 3 decided'));
    const jpy = within(section).getByRole('article', { name: 'Pipeline summary: JPY (¥)' });
    assert.ok(jpy.textContent!.includes('¥0'));
    assert.ok(jpy.textContent!.includes('—'));
    assert.ok(jpy.textContent!.includes('Nothing decided yet'));
    assert.ok(!jpy.textContent!.includes('7 days or less'), 'no soon line without the field');
    assert.ok(!jpy.textContent!.includes('past valid-until'), 'no line when nothing has expired (or an older response lacks the field)');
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

  it('sorts by a column header and pages through long lists', async () => {
    const page = (n: number) =>
      Array.from({ length: n === 3 ? 5 : 20 }, (_, i) => ({ ...rows[0], id: (n - 1) * 20 + i + 1, title: `Project ${(n - 1) * 20 + i + 1}` }));
    const calls = fakeFetch((url) => {
      if (url.startsWith('/api/estimates/summary')) return json([]);
      const p = Number(new URL(url, 'http://localhost').searchParams.get('page') ?? 1);
      return new Response(JSON.stringify(page(p)), { headers: { 'Content-Type': 'application/json', 'X-Total-Count': '45' } });
    });
    const listParams = () => new URL(calls.filter((c) => !c.url.startsWith('/api/estimates/summary')).at(-1)!.url, 'http://localhost').searchParams;
    render(wrap(<HomePage />));
    await settle();
    assert.equal(listParams().get('sort'), 'created');
    assert.equal(listParams().get('order'), 'desc');
    assert.equal(listParams().get('per_page'), '20');
    const pager = screen.getByRole('navigation', { name: 'Pages' });
    assert.ok(pager.textContent!.includes('Showing 1–20 of 45'));
    assert.ok(pager.textContent!.includes('Page 1 of 3'));
    assert.equal(within(pager).getByRole('button', { name: 'Previous' }).hasAttribute('disabled'), true);
    assert.equal(screen.getByRole('columnheader', { name: /Created/ }).getAttribute('aria-sort'), 'descending');

    fireEvent.click(within(pager).getByRole('button', { name: 'Next' }));
    await settle();
    assert.equal(listParams().get('page'), '2');
    fireEvent.click(within(pager).getByRole('button', { name: 'Next' }));
    await settle();
    assert.ok(pager.textContent!.includes('Showing 41–45 of 45'));
    assert.equal(within(pager).getByRole('button', { name: 'Next' }).hasAttribute('disabled'), true);

    fireEvent.click(screen.getByRole('button', { name: /Total/ }));
    await settle();
    assert.equal(listParams().get('sort'), 'total');
    assert.equal(listParams().get('order'), 'desc');
    assert.equal(listParams().get('page'), '1', 'a new sort starts on page 1');
    assert.equal(screen.getByRole('columnheader', { name: /Total/ }).getAttribute('aria-sort'), 'descending');
    fireEvent.click(screen.getByRole('button', { name: /Total/ }));
    await settle();
    assert.equal(listParams().get('order'), 'asc', 'a second click flips the order');
    fireEvent.click(screen.getByRole('button', { name: /Client/ }));
    await settle();
    assert.equal(listParams().get('sort'), 'client');
    assert.equal(listParams().get('order'), 'asc', 'text columns start A to Z');

    fireEvent.click(within(screen.getByRole('navigation', { name: 'Pages' })).getByRole('button', { name: 'Next' }));
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Won' }));
    await settle();
    assert.equal(listParams().get('page'), '1', 'a new filter starts on page 1');
  });

  it('steps back a page when the last page becomes empty', async () => {
    let total = 21;
    const calls = fakeFetch((url, init) => {
      if (init?.method === 'DELETE') { total = 20; return new Response(null, { status: 204 }); }
      if (url.startsWith('/api/estimates/summary')) return json([]);
      const p = Number(new URL(url, 'http://localhost').searchParams.get('page') ?? 1);
      const body = p === 1 ? Array.from({ length: 20 }, (_, i) => ({ ...rows[0], id: i + 1, title: `P${i + 1}` })) : total > 20 ? [{ ...rows[0], id: 21, title: 'Last one' }] : [];
      return new Response(JSON.stringify(body), { headers: { 'X-Total-Count': String(total) } });
    });
    window.confirm = () => true;
    render(wrap(<HomePage />));
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await settle();
    assert.ok(screen.getByText('Last one'));
    fireEvent.click(screen.getByRole('button', { name: 'More actions for Last one' }));
    await settle();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    await settle();
    await settle();
    const lists = calls.filter((c) => !c.init?.method && !c.url.startsWith('/api/estimates/summary'));
    assert.equal(new URL(lists.at(-1)!.url, 'http://localhost').searchParams.get('page'), '1');
    assert.ok(screen.getByRole('navigation', { name: 'Pages' }).textContent!.includes('Showing 1–20 of 20'));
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
    assert.ok(screen.getByText('No estimates match these filters.'));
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
    assert.ok(screen.getByText('No estimates yet.'));
  });

  it('asks before deleting, and does nothing when cancelled', async () => {
    const calls = fakeFetch(() => json(rows));
    const asked: string[] = [];
    window.confirm = (message?: string) => { asked.push(String(message)); return false; };
    render(wrap(<HomePage />));
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'More actions for Corporate site' }));
    await settle();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    await settle();
    assert.ok(asked[0].includes('"Corporate site"'));
    assert.equal(calls.filter((c) => c.init?.method === 'DELETE').length, 0);
  });

  it('deletes after confirmation, shows a notice and reloads', async () => {
    const calls = fakeFetch((url, init) => (init?.method === 'DELETE' ? new Response(null, { status: 204 }) : json(rows)));
    window.confirm = () => true;
    render(wrap(<HomePage />));
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'More actions for Rental system' }));
    await settle();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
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

  it('is always shown as the page hero with its heading, steps and mode badge', async () => {
    fakeFetch(() => json({ mode: 'demo' }));
    render(wrap(<AiDraftPanel onApply={() => {}} />));
    await settle();
    assert.ok(screen.getByRole('heading', { level: 2, name: 'Paste a client email → draft line items' }));
    assert.ok(screen.getByRole('region', { name: 'Paste a client email → draft line items' }));
    assert.ok(screen.getByText('Demo'));
    assert.ok(screen.getByLabelText('Project description or email'));
    assert.equal(screen.getAllByRole('listitem').length, 3);
    assert.equal(screen.queryByRole('button', { expanded: false }), null);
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
  it('labels a local model and names it on the result', async () => {
    fakeFetch((url, init) => (init?.method === 'POST' ? json({ mode: 'ollama', model: 'qwen2.5:7b-instruct', draft }) : json({ mode: 'ollama' })));
    render(wrap(<AiDraftPanel onApply={() => {}} />));
    await settle();
    assert.ok(screen.getByText('Local model'));
    fireEvent.change(screen.getByLabelText('Project description or email'), { target: { value: 'LP' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Draft line items' })); });
    assert.ok(screen.getByRole('status').textContent!.includes('local model qwen2.5:7b-instruct'));
  });

  it('shows a drafting state in the side panel while the request runs', async () => {
    let finish: (r: Response) => void = () => {};
    fakeFetch((url, init) => (init?.method === 'POST' ? new Promise<Response>((r) => { finish = r; }) : json({ mode: 'ollama' })));
    render(wrap(<AiDraftPanel onApply={() => {}} />));
    await settle();
    fireEvent.change(screen.getByLabelText('Project description or email'), { target: { value: 'LP' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Draft line items' })); });
    const region = screen.getByRole('region', { name: 'Paste a client email → draft line items' });
    assert.equal(region.getAttribute('aria-busy'), 'true');
    assert.ok(region.classList.contains('is-drafting'));
    assert.match(screen.getByRole('status').textContent!, /Drafting line items…A local model on a CPU can take a few minutes/);
    assert.equal(screen.queryByText('How it works'), null, 'the drafting box takes the place of the steps');
    await act(async () => { finish(json({ mode: 'ollama', model: 'm', draft })); });
    assert.equal(region.getAttribute('aria-busy'), 'false');
    assert.match(screen.getByRole('status').textContent!, /Filled 1 line items/);
  });

  it('links to the GitHub feedback form with a privacy note in the app footer', async () => {
    fakeFetch(() => json({ mode: 'demo' }));
    render(wrap(<><AiDraftPanel onApply={() => {}} /><AppFooter /></>));
    await settle();
    const links = screen.getAllByRole('link', { name: 'Send feedback (GitHub)' }) as HTMLAnchorElement[];
    assert.equal(links.length, 1, 'one feedback link, in the footer only');
    for (const link of links) {
      assert.equal(link.href, 'https://github.com/mct122/estimate-manager/issues/new?template=demo-feedback.yml');
      assert.equal(link.rel, 'noopener noreferrer');
    }
    assert.ok(screen.getByText("Please don't include personal or client information."));
  });
});
