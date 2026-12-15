/** Component tests: /estimates/new?sample=<slug> pastes the sample and, in demo mode only, drafts it. */
import { fakeFetch, json, testRouter, type FetchCall } from './dom';
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { act, cleanup, render, screen } from '@testing-library/react';
import { AppRouterContext, LayoutRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { NextRequest } from 'next/server';
import { AppHeader, HtmlRoot, LanguageProvider } from '../../components/LanguageProvider';
import EstimateForm from '../../components/EstimateForm';
import { POST as draftRoute } from '../../app/api/estimates/draft/route';
import { SAMPLE_REQUESTS } from '../../lib/sample-requests';

process.env.AI_DEMO_MODE = '1';

const ui = () => (
  <AppRouterContext.Provider value={testRouter as never}>
    <LanguageProvider>
      <AppHeader />
      <EstimateForm />
    </LanguageProvider>
  </AppRouterContext.Provider>
);
const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); });
const sample = (slug: string) => SAMPLE_REQUESTS.find((s) => s.slug === slug)!;
const posts = (calls: FetchCall[]) => calls.filter((c) => c.init?.method === 'POST');

/** The server's real draft route in demo mode, so the result is what a manual run gets. */
function demoServer(mode: 'demo' | 'claude' | 'ollama' = 'demo') {
  return fakeFetch(async (url, init) => {
    if (url === '/api/estimates/draft' && init?.method === 'POST') {
      return draftRoute(new NextRequest('http://localhost/api/estimates/draft', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: init.body as string }));
    }
    if (url === '/api/estimates/draft') return json({ mode });
    throw new Error(`unexpected request ${init?.method ?? 'GET'} ${url}`);
  });
}
async function open(query: string, mode: 'demo' | 'claude' | 'ollama' = 'demo') {
  window.history.replaceState(null, '', '/estimates/new' + query);
  const calls = demoServer(mode);
  render(ui());
  await settle();
  return calls;
}

describe('deep link /estimates/new?sample=<slug>', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => { cleanup(); window.history.replaceState(null, '', '/'); });

  it('demo mode: pastes the sample, drafts it once and shows the result, sources and focus', async () => {
    const calls = await open('?sample=english-request');
    const sent = posts(calls);
    assert.equal(sent.length, 1, 'exactly one draft request');
    assert.deepEqual(JSON.parse(sent[0].init!.body as string), { text: sample('english-request').text, lang: 'en', currency: 'CAD' });
    // Same view as after a manual run: source text with highlights in place of the text field.
    assert.equal(screen.queryByLabelText('Project description or email'), null);
    const box = screen.getByRole('region', { name: 'Your text, with the phrases behind each row highlighted' });
    assert.equal(box.textContent, sample('english-request').text.trim());
    assert.ok(document.querySelectorAll('mark.ai-mark').length >= 2);
    const status = document.querySelector('.ai-result[role="status"]')!;
    assert.match(status.textContent!, /Filled \d+ line items into the form\./);
    assert.ok(document.querySelectorAll('li.ai-source-item').length >= 3);
    // Focus lands on the result heading (not in the Tab order).
    const heading = document.activeElement as HTMLElement;
    assert.ok(heading.classList.contains('ai-result-title'), heading.outerHTML);
    assert.equal(heading.tabIndex, -1);
    // The rows are in the form, and nothing was saved.
    assert.ok((screen.getByLabelText('Line 1 item') as HTMLInputElement).value.length > 0);
    assert.ok(calls.every((c) => c.url === '/api/estimates/draft'), JSON.stringify(calls.map((c) => c.url)));
  });

  it('demo mode in Japanese (?lang=ja): Japanese rows from a Japanese sample', async () => {
    const calls = await open('?sample=inquiry-email&lang=ja');
    const sent = posts(calls);
    assert.equal(sent.length, 1);
    assert.deepEqual(JSON.parse(sent[0].init!.body as string), { text: sample('inquiry-email').text, lang: 'ja', currency: 'JPY' });
    assert.equal(document.documentElement.lang, 'ja');
    assert.equal(localStorage.getItem('lang'), 'ja');
    assert.match(document.querySelector('.ai-result')!.textContent!, /\d+件の明細をフォームに入れました/);
    assert.ok(screen.getByRole('region', { name: '入力した文章（各行の根拠を強調表示）' }));
    assert.ok((screen.getByLabelText('明細 1 品目名') as HTMLInputElement).value.length > 0);
    assert.ok((document.activeElement as HTMLElement).classList.contains('ai-result-title'));
  });

  it('demo mode follows the saved Japanese language without ?lang', async () => {
    localStorage.setItem('lang', 'ja');
    const calls = await open('?sample=app-requirements');
    assert.equal(JSON.parse(posts(calls)[0].init!.body as string).lang, 'ja');
  });

  for (const mode of ['claude', 'ollama'] as const) {
    it(`live mode (${mode}): pastes the sample but makes no draft request until the button is pressed`, async () => {
      const calls = await open('?sample=english-request', mode);
      assert.equal(posts(calls).length, 0, 'no automatic call to a paid or slow model');
      assert.equal((screen.getByLabelText('Project description or email') as HTMLTextAreaElement).value, sample('english-request').text);
      assert.equal(document.querySelector('.ai-result'), null);
      const run = screen.getByRole('button', { name: 'Draft line items' }) as HTMLButtonElement;
      assert.equal(run.disabled, false);
      assert.notEqual(document.activeElement, run, 'focus is not moved');
    });
  }

  it('shows the sample in the source box while the mode loads, then the same box keeps it', async () => {
    window.history.replaceState(null, '', '/estimates/new?sample=english-request');
    let answer: (r: Response) => void = () => {};
    const calls = fakeFetch((url, init) => {
      if (init?.method === 'POST') return draftRoute(new NextRequest('http://localhost' + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: init.body as string }));
      return new Promise<Response>((resolve) => { answer = resolve; });
    });
    render(ui());
    await settle();
    const box = screen.getByRole('region', { name: 'Your text, with the phrases behind each row highlighted' });
    assert.equal(box.textContent, sample('english-request').text.trim());
    assert.equal(document.querySelectorAll('mark.ai-mark').length, 0, 'no highlights before the draft');
    assert.equal((screen.getByRole('button', { name: 'Draft line items' }) as HTMLButtonElement).disabled, true, 'no second draft while one is pending');
    assert.equal(posts(calls).length, 0);
    await act(async () => { answer(json({ mode: 'demo' })); });
    await settle();
    assert.equal(posts(calls).length, 1);
    assert.equal(screen.getByRole('region', { name: 'Your text, with the phrases behind each row highlighted' }), box, 'the same box, now with highlights');
    assert.ok(document.querySelectorAll('mark.ai-mark').length >= 2);
  });

  it('prerendered sample page: the sample text is in the first render, before any effect', async () => {
    const { renderToString } = await import('react-dom/server');
    const html = renderToString(
      <AppRouterContext.Provider value={testRouter as never}>
        <LanguageProvider><EstimateForm sample={sample('english-request')} /></LanguageProvider>
      </AppRouterContext.Provider>,
    );
    assert.match(html, /class="ai-source"/);
    assert.match(html, /Northwind Trading Inc\./);
    assert.doesNotMatch(html, /<textarea[^>]*class="form-textarea ai-input"/);
  });

  it('prerendered sample page in demo mode: drafts once, in the same box', async () => {
    window.history.replaceState(null, '', '/estimates/new?sample=english-request');
    const calls = demoServer('demo');
    render(
      <AppRouterContext.Provider value={testRouter as never}>
        <LanguageProvider><AppHeader /><EstimateForm sample={sample('english-request')} /></LanguageProvider>
      </AppRouterContext.Provider>,
    );
    const box = screen.getByRole('region', { name: 'Your text, with the phrases behind each row highlighted' });
    await settle();
    assert.equal(posts(calls).length, 1);
    assert.equal(screen.getByRole('region', { name: 'Your text, with the phrases behind each row highlighted' }), box);
    assert.ok(document.querySelectorAll('mark.ai-mark').length >= 2);
    assert.ok((document.activeElement as HTMLElement).classList.contains('ai-result-title'));
  });

  it('prerendered sample page in live mode: the text goes back into the text field, no request', async () => {
    const calls = demoServer('claude');
    render(
      <AppRouterContext.Provider value={testRouter as never}>
        <LanguageProvider><EstimateForm sample={sample('inquiry-email')} /></LanguageProvider>
      </AppRouterContext.Provider>,
    );
    await settle();
    assert.equal(posts(calls).length, 0);
    assert.equal((screen.getByLabelText('Project description or email') as HTMLTextAreaElement).value, sample('inquiry-email').text);
  });

  // The router state Next.js gives the root layout on /estimates/new/sample/<slug>/ja.
  const jaRoute = (slug: string) => ({
    parentTree: ['', 'estimates', 'new', 'sample', ['slug', slug, 'd'], 'ja', '__PAGE__'].reduceRight<unknown>((child, segment) => [segment, child ? { children: child } : {}], null),
    parentCacheNode: {}, parentSegmentPath: null, url: `/estimates/new/sample/${slug}/ja`,
  });
  const jaUi = (slug: string) => (
    <AppRouterContext.Provider value={testRouter as never}>
      <LayoutRouterContext.Provider value={jaRoute(slug) as never}>
        <LanguageProvider><AppHeader /><EstimateForm sample={sample(slug)} /></LanguageProvider>
      </LayoutRouterContext.Provider>
    </AppRouterContext.Provider>
  );

  it('Japanese sample page: the server HTML is already Japanese (header, panel, form, <html lang>)', async () => {
    const { renderToString } = await import('react-dom/server');
    const html = renderToString(jaUi('inquiry-email'));
    for (const text of ['見積書マネージャー', '明細を下書きする', '案件名', '日本円（JPY）']) assert.ok(html.includes(text), text);
    assert.match(html, /aria-pressed="true"[^>]*>日本語/);
    assert.match(html, /コーポレートサイトリニューアル/);
    const root = renderToString(
      <LayoutRouterContext.Provider value={jaRoute('inquiry-email') as never}><HtmlRoot className="x"><body /></HtmlRoot></LayoutRouterContext.Provider>,
    );
    assert.match(root, /<html lang="ja" class="x">/);
    assert.match(renderToString(<HtmlRoot><body /></HtmlRoot>), /<html lang="en">/);
  });

  it('Japanese sample page: drafts in Japanese with no language switch, and remembers Japanese', async () => {
    localStorage.setItem('lang', 'en');
    window.history.replaceState(null, '', '/estimates/new?sample=inquiry-email&lang=ja');
    const calls = demoServer('demo');
    render(jaUi('inquiry-email'));
    // First client render is Japanese, like the server HTML.
    assert.ok(screen.getByRole('button', { name: '明細を下書きする' }));
    await settle();
    assert.equal(JSON.parse(posts(calls)[0].init!.body as string).lang, 'ja');
    assert.equal(localStorage.getItem('lang'), 'ja');
    assert.equal(document.documentElement.lang, 'ja');
    assert.match(document.querySelector('.ai-result')!.textContent!, /\d+件の明細をフォームに入れました/);
  });

  it('Japanese sample page opened by its own path (no ?lang) still stays Japanese over a saved English choice', async () => {
    localStorage.setItem('lang', 'en');
    window.history.replaceState(null, '', '/estimates/new/sample/app-requirements/ja');
    demoServer('demo');
    render(jaUi('app-requirements'));
    await settle();
    assert.equal(document.documentElement.lang, 'ja');
    assert.equal(localStorage.getItem('lang'), 'ja');
    assert.ok(screen.getByRole('heading', { level: 1, name: '見積書新規作成' }));
  });

  it('no automatic draft when the mode cannot be read', async () => {
    window.history.replaceState(null, '', '/estimates/new?sample=english-request');
    const calls = fakeFetch((_url, init) => (init?.method === 'POST' ? json({}) : Promise.reject(new Error('offline'))));
    render(ui());
    await settle();
    assert.equal(posts(calls).length, 0);
    assert.equal((screen.getByLabelText('Project description or email') as HTMLTextAreaElement).value, sample('english-request').text);
  });

  for (const query of ['?sample=unknown', '?sample=', '', '?lang=en']) {
    it(`"${query || '(no query)'}" opens the normal empty form with no error`, async () => {
      const calls = await open(query);
      assert.equal(posts(calls).length, 0);
      assert.equal((screen.getByLabelText('Project description or email') as HTMLTextAreaElement).value, '');
      assert.equal(document.querySelector('[role="alert"]'), null);
      assert.equal(document.querySelector('.ai-result'), null);
    });
  }

  it('a failed deep-linked draft shows the error and leaves focus alone', async () => {
    window.history.replaceState(null, '', '/estimates/new?sample=english-request');
    fakeFetch((_url, init) => (init?.method === 'POST' ? json({ error: 'Drafting failed.' }, 500) : json({ mode: 'demo' })));
    render(ui());
    await settle();
    assert.equal(screen.getByRole('alert').textContent, 'Drafting failed.');
    assert.equal(document.activeElement, document.body);
    assert.equal((screen.getByLabelText('Project description or email') as HTMLTextAreaElement).value, sample('english-request').text);
  });
});
