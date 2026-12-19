/** Component tests: the hero demo types the email, then shows the rows and total. */
import './dom';
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { act, cleanup, render, screen } from '@testing-library/react';
import { LanguageProvider } from '../../components/LanguageProvider';
import HeroDemo from '../../components/HeroDemo';
import { heroDemo } from '../../lib/hero-demo';

const win = window as unknown as Record<string, unknown>;
const reduce = (on: boolean) => {
  win.matchMedia = (query: string) => ({ matches: on && query.includes('reduce'), media: query, addEventListener() {}, removeEventListener() {} });
};
const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const ui = () => render(<LanguageProvider><HeroDemo /></LanguageProvider>);

describe('Hero demo', () => {
  beforeEach(() => { localStorage.clear(); localStorage.setItem('lang', 'en'); });
  afterEach(() => { cleanup(); delete win.matchMedia; });

  it('starts empty, types the email, then reveals every row and the total', async () => {
    reduce(false);
    const demo = heroDemo('en');
    ui();
    const box = screen.getByTestId('hero-demo');
    assert.equal(screen.getByTestId('hero-demo-total').classList.contains('is-shown'), false);
    // The untyped rest is in the page (hidden), so the card keeps its height.
    assert.equal(box.querySelector('.hero-demo-text')!.textContent!.length + box.querySelector('.hero-demo-ghost')!.textContent!.length, demo.email.length);
    await wait(300);
    const typed = Number(box.getAttribute('data-typed'));
    assert.ok(typed > 0 && typed < demo.email.length, `typing in progress (${typed})`);
    await wait(5000);
    assert.equal(Number(box.getAttribute('data-typed')), demo.email.length);
    const rows = screen.getAllByTestId('hero-demo-row');
    assert.ok(rows.every((r) => r.classList.contains('is-shown')));
    assert.equal(screen.getByTestId('hero-demo-total').classList.contains('is-shown'), true);
    assert.ok(rows[0].textContent!.includes(demo.rows[0].description));
  });

  it('shows the finished state at once with reduced motion', async () => {
    reduce(true);
    const demo = heroDemo('en');
    ui();
    await wait(0);
    const box = screen.getByTestId('hero-demo');
    assert.equal(Number(box.getAttribute('data-typed')), demo.email.length);
    assert.ok(screen.getAllByTestId('hero-demo-row').every((r) => r.classList.contains('is-shown')));
    assert.equal(screen.getByTestId('hero-demo-total').classList.contains('is-shown'), true);
    assert.equal(box.querySelector('.hero-demo-caret'), null, 'no blinking caret');
  });

  it('hides the panels from screen readers and reads one summary instead, in Japanese too', async () => {
    reduce(true);
    localStorage.setItem('lang', 'ja');
    const demo = heroDemo('ja');
    ui();
    await wait(0);
    const box = screen.getByTestId('hero-demo');
    assert.ok([...box.querySelectorAll('.hero-demo-panel')].every((p) => p.getAttribute('aria-hidden') === 'true'));
    const summary = box.querySelector('.sr-only')!.textContent!;
    assert.ok(summary.includes(`明細 ${demo.rows.length + demo.more.count} 行`), summary);
    assert.ok(summary.includes('円'), summary);
    assert.ok(box.textContent!.includes('件名'), 'types the Japanese sample email');
  });
});
