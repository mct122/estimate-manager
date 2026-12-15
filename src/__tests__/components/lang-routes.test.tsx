/** Component tests: ?lang=ja pages are rendered in Japanese on the server (no switch after load). */
import { fakeFetch, json, testRouter } from './dom';
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AppRouterContext, LayoutRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { AppHeader, HtmlRoot, LanguageProvider } from '../../components/LanguageProvider';
import ListJa from '../../app/ja/page';
import NewJa from '../../app/estimates/new/ja/page';
import List from '../../app/page';

const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); });

/** The router state Next.js gives the root layout on a route (segments without the page). */
const route = (segments: string[]) => ({
  parentTree: ['', ...segments, '__PAGE__'].reduceRight<unknown>((child, segment) => [segment, child ? { children: child } : {}], null),
  parentCacheNode: {}, parentSegmentPath: null, url: '/' + segments.join('/'),
});
const ui = (segments: string[], page: React.ReactNode) => (
  <AppRouterContext.Provider value={testRouter as never}>
    <LayoutRouterContext.Provider value={route(segments) as never}>
      <LanguageProvider><AppHeader />{page}</LanguageProvider>
    </LayoutRouterContext.Provider>
  </AppRouterContext.Provider>
);
const rows = [
  { id: 1, title: 'Corporate site', client_name: 'Minato Bakery', status: 'sent', currency: 'JPY', total_amount: 1234567, created_at: '2026-12-01T09:00:00Z' },
];
const server = () => fakeFetch((url) => (url.startsWith('/api/estimates/summary') ? json([]) : url === '/api/estimates/draft' ? json({ mode: 'demo' }) : json(rows)));

describe('?lang=ja rendered in Japanese on the server', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => { cleanup(); window.history.replaceState(null, '', '/'); document.documentElement.lang = 'en'; });

  it('list (/?lang=ja -> /ja): the server HTML and <html lang> are Japanese', async () => {
    const { renderToString } = await import('react-dom/server');
    const html = renderToString(ui(['ja'], <ListJa />));
    for (const text of ['見積書マネージャー', '見積書一覧']) assert.ok(html.includes(text), text);
    assert.match(html, /aria-pressed="true"[^>]*>日本語/);
    const root = renderToString(<LayoutRouterContext.Provider value={route(['ja']) as never}><HtmlRoot><body /></HtmlRoot></LayoutRouterContext.Provider>);
    assert.match(root, /<html lang="ja">/);
    // The plain list stays English in the server HTML.
    assert.ok(!renderToString(ui([], <List />)).includes('見積書一覧'));
  });

  it('new estimate (/estimates/new?lang=ja -> /estimates/new/ja): the server HTML is Japanese', async () => {
    const { renderToString } = await import('react-dom/server');
    const html = renderToString(ui(['estimates', 'new', 'ja'], <NewJa />));
    for (const text of ['見積書新規作成', '明細を下書きする', '案件名']) assert.ok(html.includes(text), text);
    const root = renderToString(<LayoutRouterContext.Provider value={route(['estimates', '7', 'preview', 'ja']) as never}><HtmlRoot><body /></HtmlRoot></LayoutRouterContext.Provider>);
    assert.match(root, /<html lang="ja">/);
  });

  it('the first client render is Japanese over a saved English choice, Japanese is remembered, and the toggle still works', async () => {
    localStorage.setItem('lang', 'en');
    window.history.replaceState(null, '', '/?lang=ja');
    server();
    render(ui(['ja'], <ListJa />));
    assert.ok(screen.getByRole('heading', { level: 1, name: '見積書一覧' }), 'Japanese before any effect runs');
    await settle();
    assert.equal(localStorage.getItem('lang'), 'ja');
    assert.equal(document.documentElement.lang, 'ja');
    fireEvent.click(screen.getByRole('button', { name: 'EN' }));
    assert.ok(screen.getByRole('heading', { level: 1, name: 'Estimates' }));
    assert.equal(localStorage.getItem('lang'), 'en');
    assert.equal(document.documentElement.lang, 'en');
  });

  it('a saved Japanese choice without ?lang still applies after load on the plain route', async () => {
    localStorage.setItem('lang', 'ja');
    server();
    render(ui([], <List />));
    await settle();
    assert.ok(screen.getByRole('heading', { level: 1, name: '見積書一覧' }));
    assert.equal(localStorage.getItem('lang'), 'ja');
  });
});
