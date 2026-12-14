/**
 * Component tests: the list row's "…" menu (WAI-ARIA menu button pattern).
 * Edit stays visible; Duplicate and Delete live in the menu. jsdom has no
 * native button activation, so Enter and Space are sent as the click a real
 * browser makes from them; the system tests press the real keys.
 */
import { fakeFetch, json, testRouter } from './dom';
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { AppHeader, LanguageProvider } from '../../components/LanguageProvider';
import HomePage from '../../app/page';
import RowActionsMenu from '../../components/RowActionsMenu';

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
const menuButton = (title = 'Corporate site') => screen.getByRole('button', { name: `More actions for ${title}` });
const menuOf = (button: HTMLElement) => document.getElementById(button.getAttribute('aria-controls')!)!;
const items = (button: HTMLElement) => within(menuOf(button)).getAllByRole('menuitem', { hidden: true });
const key = (el: Element, k: string) => act(() => { fireEvent.keyDown(el, { key: k }); });

describe('List row actions menu', () => {
  beforeEach(() => localStorage.clear());
  afterEach(cleanup);

  it('shows Edit and one "…" button per row, with the menu button attributes', async () => {
    fakeFetch(() => json(rows));
    render(wrap(<HomePage />));
    await settle();
    const row = within(screen.getByRole('table')).getAllByRole('row')[1];
    const buttons = within(row).getAllByRole('button');
    assert.deepEqual(buttons.map((b) => b.textContent || b.getAttribute('aria-label')), ['Edit', 'More actions for Corporate site']);
    assert.equal(within(row).queryByRole('button', { name: 'Duplicate' }), null, 'Duplicate is not a row button');
    assert.equal(within(row).queryByRole('button', { name: 'Delete' }), null, 'Delete is not a row button');
    const button = menuButton();
    assert.equal(button.getAttribute('aria-haspopup'), 'menu');
    assert.equal(button.getAttribute('aria-expanded'), 'false');
    const menu = menuOf(button);
    assert.equal(menu.getAttribute('role'), 'menu');
    assert.equal(menu.hidden, true, 'closed menu is hidden');
    assert.deepEqual(items(button).map((i) => i.textContent), ['Duplicate', 'Delete']);
    assert.ok(items(button).every((i) => i.tabIndex === -1), 'items are reached with arrows, not Tab');
    assert.ok(items(button)[1].className.includes('row-menu-item-danger'), 'Delete is styled as destructive');
    assert.ok(!items(button)[0].className.includes('danger'));
    assert.notEqual(menuButton('Rental system').getAttribute('aria-controls'), button.getAttribute('aria-controls'), 'ids are unique');
  });

  it('opens with Enter/Space (click) and ArrowDown on the first item, ArrowUp on the last', async () => {
    fakeFetch(() => json(rows));
    render(wrap(<HomePage />));
    await settle();
    const button = menuButton();
    button.focus();
    fireEvent.click(button);
    await settle();
    assert.equal(button.getAttribute('aria-expanded'), 'true');
    assert.equal(menuOf(button).hidden, false);
    assert.equal(document.activeElement, items(button)[0]);
    await key(document.activeElement!, 'Escape');
    await key(button, 'ArrowDown');
    await settle();
    assert.equal(document.activeElement, items(button)[0]);
    await key(document.activeElement!, 'Escape');
    await key(button, 'ArrowUp');
    await settle();
    assert.equal(button.getAttribute('aria-expanded'), 'true');
    assert.equal(document.activeElement, items(button)[1], 'ArrowUp starts on the last item');
  });

  it('moves with the arrow keys (wrapping), Home and End', async () => {
    fakeFetch(() => json(rows));
    render(wrap(<HomePage />));
    await settle();
    const button = menuButton();
    await key(button, 'ArrowDown');
    await settle();
    const [duplicate, del] = items(button);
    await key(duplicate, 'ArrowDown');
    assert.equal(document.activeElement, del);
    await key(del, 'ArrowDown');
    assert.equal(document.activeElement, duplicate, 'ArrowDown wraps to the first item');
    await key(duplicate, 'ArrowUp');
    assert.equal(document.activeElement, del, 'ArrowUp wraps to the last item');
    await key(del, 'Home');
    assert.equal(document.activeElement, duplicate);
    await key(duplicate, 'End');
    assert.equal(document.activeElement, del);
  });

  it('closes on Escape and returns focus to the button', async () => {
    fakeFetch(() => json(rows));
    render(wrap(<HomePage />));
    await settle();
    const button = menuButton();
    await key(button, 'ArrowDown');
    await settle();
    await key(items(button)[0], 'Escape');
    assert.equal(button.getAttribute('aria-expanded'), 'false');
    assert.equal(menuOf(button).hidden, true);
    assert.equal(document.activeElement, button);
  });

  it('closes on Tab, leaving focus on the button so Tab carries on from there', async () => {
    fakeFetch(() => json(rows));
    render(wrap(<HomePage />));
    await settle();
    const button = menuButton();
    await key(button, 'ArrowDown');
    await settle();
    await key(items(button)[0], 'Tab');
    assert.equal(button.getAttribute('aria-expanded'), 'false');
    assert.equal(document.activeElement, button);
  });

  it('closes on a click outside, and only one menu is open at a time', async () => {
    fakeFetch(() => json(rows));
    render(wrap(<HomePage />));
    await settle();
    const first = menuButton();
    const second = menuButton('Rental system');
    fireEvent.click(first);
    await settle();
    // A press inside the menu keeps it open.
    fireEvent.pointerDown(items(first)[0]);
    await settle();
    assert.equal(first.getAttribute('aria-expanded'), 'true');
    fireEvent.pointerDown(second);
    fireEvent.click(second);
    await settle();
    assert.equal(first.getAttribute('aria-expanded'), 'false', 'opening another menu closes the first');
    assert.equal(second.getAttribute('aria-expanded'), 'true');
    assert.equal(document.querySelectorAll('[role="menu"]:not([hidden])').length, 1);
    fireEvent.pointerDown(screen.getByRole('heading', { name: 'Estimates' }));
    await settle();
    assert.equal(second.getAttribute('aria-expanded'), 'false');
    assert.equal(document.querySelectorAll('[role="menu"]:not([hidden])').length, 0);
    // Clicking the button again toggles it shut.
    fireEvent.click(first);
    await settle();
    fireEvent.click(first);
    await settle();
    assert.equal(first.getAttribute('aria-expanded'), 'false');
  });

  it('Delete still asks first: cancel sends nothing and returns focus to the button', async () => {
    const calls = fakeFetch(() => json(rows));
    const asked: string[] = [];
    window.confirm = (message?: string) => { asked.push(String(message)); return false; };
    render(wrap(<HomePage />));
    await settle();
    const button = menuButton();
    await key(button, 'ArrowUp');
    await settle();
    fireEvent.click(items(button)[1]);
    await settle();
    assert.equal(asked.length, 1);
    assert.ok(asked[0].startsWith('Delete this estimate?') && asked[0].includes('"Corporate site"'));
    assert.equal(calls.filter((c) => c.init?.method === 'DELETE').length, 0);
    assert.equal(button.getAttribute('aria-expanded'), 'false');
    assert.equal(document.activeElement, button);
  });

  it('Delete after confirmation sends DELETE for that row and reloads', async () => {
    const calls = fakeFetch((url, init) => (init?.method === 'DELETE' ? new Response(null, { status: 204 }) : json(rows)));
    window.confirm = () => true;
    render(wrap(<HomePage />));
    await settle();
    const button = menuButton('Rental system');
    fireEvent.click(button);
    await settle();
    fireEvent.click(items(button)[1]);
    await settle();
    assert.equal(calls.find((c) => c.init?.method === 'DELETE')!.url, '/api/estimates/2');
    assert.ok(screen.getByText('Estimate deleted.'));
  });

  it('Duplicate behaves as before: asks, then POSTs with the UI language', async () => {
    const calls = fakeFetch((url, init) => (init?.method === 'POST' ? json({ id: 3 }, 201) : json(rows)));
    const asked: string[] = [];
    window.confirm = (message?: string) => { asked.push(String(message)); return true; };
    render(wrap(<HomePage />));
    await settle();
    const button = menuButton();
    fireEvent.click(button);
    await settle();
    fireEvent.click(items(button)[0]);
    await settle();
    assert.ok(asked[0].startsWith('Duplicate this estimate?'));
    const post = calls.find((c) => c.init?.method === 'POST')!;
    assert.equal(post.url, '/api/estimates/1/duplicate');
    assert.deepEqual(JSON.parse(String(post.init!.body)), { lang: 'en' });
    assert.ok(screen.getByText('Estimate duplicated as a draft.'));
  });

  it('names the button in Japanese', async () => {
    fakeFetch(() => json(rows));
    render(wrap(<HomePage />));
    await settle();
    fireEvent.click(screen.getByRole('button', { name: '日本語' }));
    await settle();
    const button = screen.getByRole('button', { name: '「Corporate site」のその他の操作' });
    fireEvent.click(button);
    await settle();
    assert.deepEqual(items(button).map((i) => i.textContent), ['複製', '削除']);
    assert.equal(menuOf(button).getAttribute('aria-label'), '「Corporate site」のその他の操作');
  });

  it('keeps the menu inside the window: right-aligned under the button, flipped above near the bottom', async () => {
    const rect = (r: Partial<DOMRect>) => () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() {}, ...r }) as DOMRect;
    let open = false;
    const actions = [{ key: 'a', label: 'A', onSelect: () => {} }, { key: 'b', label: 'B', onSelect: () => {} }];
    const view = render(<RowActionsMenu label="More" actions={actions} open={open} onOpenChange={(o) => { open = o; }} />);
    const button = screen.getByRole('button', { name: 'More' });
    const menu = menuOf(button);
    Object.defineProperty(menu, 'offsetWidth', { configurable: true, value: 170 });
    Object.defineProperty(menu, 'offsetHeight', { configurable: true, value: 100 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
    Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: 375 });
    // Near the right edge of a phone: right edges line up, never past the window.
    button.getBoundingClientRect = rect({ top: 100, bottom: 144, left: 380, right: 424 });
    view.rerender(<RowActionsMenu label="More" actions={actions} open onOpenChange={() => {}} />);
    await settle();
    assert.equal(menu.style.left, `${375 - 170 - 8}px`);
    assert.equal(menu.style.top, '148px');
    // Near the bottom: the menu opens above the button.
    view.rerender(<RowActionsMenu label="More" actions={actions} open={false} onOpenChange={() => {}} />);
    await settle();
    button.getBoundingClientRect = rect({ top: 740, bottom: 784, left: 100, right: 144 });
    view.rerender(<RowActionsMenu label="More" actions={actions} open onOpenChange={() => {}} />);
    await settle();
    assert.equal(menu.style.top, `${740 - 4 - 100}px`);
    assert.equal(menu.style.left, '8px', 'never past the left edge');
    // It follows the button when the table or page scrolls.
    button.getBoundingClientRect = rect({ top: 300, bottom: 344, left: 200, right: 244 });
    await act(async () => { window.dispatchEvent(new Event('scroll')); });
    assert.equal(menu.style.top, '348px');
    assert.equal(menu.style.left, `${244 - 170}px`);
  });

  it('does nothing while another action is running', async () => {
    let selected = 0;
    const actions = [{ key: 'a', label: 'A', onSelect: () => { selected++; } }];
    render(<RowActionsMenu label="More" actions={actions} open disabled onOpenChange={() => {}} />);
    const item = screen.getByRole('menuitem', { name: 'A' });
    assert.equal(item.getAttribute('aria-disabled'), 'true');
    fireEvent.click(item);
    assert.equal(selected, 0);
  });
});
