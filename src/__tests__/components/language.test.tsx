/** Component unit tests: language provider, toggle and header. */
import { testRouter } from './dom';
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { AppHeader, LanguageProvider, useI18n } from '../../components/LanguageProvider';

function Probe() {
  const { t, yen, lang } = useI18n();
  return <p data-testid="probe">{lang}|{t('list.title')}|{yen(1234)}</p>;
}

const ui = () => (
  <AppRouterContext.Provider value={testRouter as never}>
    <LanguageProvider>
      <AppHeader />
      <Probe />
    </LanguageProvider>
  </AppRouterContext.Provider>
);

describe('LanguageProvider and toggle', () => {
  beforeEach(() => localStorage.clear());
  afterEach(cleanup);

  it('renders English by default with EN pressed', () => {
    render(ui());
    assert.equal(screen.getByTestId('probe').textContent, 'en|Estimates|¥1,234');
    assert.equal(screen.getByRole('button', { name: 'EN' }).getAttribute('aria-pressed'), 'true');
    assert.equal(screen.getByRole('link', { name: 'Estimate Manager' }).getAttribute('href'), '/');
    assert.equal(document.documentElement.lang, 'en');
  });

  it('switches to Japanese, updates <html lang> and remembers the choice', () => {
    render(ui());
    fireEvent.click(screen.getByRole('button', { name: '日本語' }));
    assert.equal(screen.getByTestId('probe').textContent, 'ja|見積書一覧|1,234 円');
    assert.equal(document.documentElement.lang, 'ja');
    assert.equal(localStorage.getItem('lang'), 'ja');
    assert.ok(screen.getByRole('group', { name: '表示言語' }));
  });

  it('starts in the saved language', async () => {
    localStorage.setItem('lang', 'ja');
    await act(async () => { render(ui()); });
    assert.ok(screen.getByTestId('probe').textContent!.startsWith('ja|'));
  });

  it('ignores an unknown saved value', async () => {
    localStorage.setItem('lang', 'fr');
    await act(async () => { render(ui()); });
    assert.ok(screen.getByTestId('probe').textContent!.startsWith('en|'));
  });

  it('keeps working when storage is blocked', async () => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = () => { throw new Error('blocked'); };
    try {
      render(ui());
      fireEvent.click(screen.getByRole('button', { name: '日本語' }));
      assert.ok(screen.getByTestId('probe').textContent!.startsWith('ja|'));
    } finally {
      Storage.prototype.setItem = original;
    }
  });

  it('refuses useI18n outside the provider', () => {
    const original = console.error;
    console.error = () => {};
    try {
      assert.throws(() => render(<Probe />), /LanguageProvider/);
    } finally {
      console.error = original;
    }
  });
});
