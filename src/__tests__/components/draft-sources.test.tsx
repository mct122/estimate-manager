/** Component tests: the AI panel shows where each drafted row came from, linked both ways. */
import { fakeFetch, json, testRouter } from './dom';
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { LanguageProvider } from '../../components/LanguageProvider';
import AiDraftPanel from '../../components/AiDraftPanel';

const wrap = (node: React.ReactNode) => (
  <AppRouterContext.Provider value={testRouter as never}>
    <LanguageProvider>{node}</LanguageProvider>
  </AppRouterContext.Provider>
);
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

const email = '  Hi, we need a 5-page site with Stripe checkout. Stripe fees are on us.  ';
const text = email.trim();
const at = (phrase: string, from = 0) => ({ start: text.indexOf(phrase, from), end: text.indexOf(phrase, from) + phrase.length });
const result = {
  mode: 'demo',
  model: null,
  draft: {
    title: 'Shop',
    client_name: '',
    items: [
      { description: 'Page production (pages)', quantity: 5, unit_price: 300 },
      { description: 'Payment integration (person-days)', quantity: 5, unit_price: 800 },
      { description: 'Project management (lump sum)', quantity: 1, unit_price: 500 },
    ],
    assumptions: ['No deadline'],
  },
  sources: [[at('5-page')], [at('Stripe checkout'), at('Stripe', text.indexOf('fees') - 8)], []],
};

async function draftWith(body: unknown, lang: 'en' | 'ja' = 'en') {
  const calls = fakeFetch((url, init) => (init?.method === 'POST' ? json(body) : json({ mode: 'demo' })));
  localStorage.setItem('lang', lang);
  render(wrap(<AiDraftPanel onApply={() => {}} />));
  await settle();
  fireEvent.change(screen.getByRole('textbox'), { target: { value: email } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: lang === 'ja' ? '明細を下書きする' : 'Draft line items' })); });
  return calls;
}
const marks = () => [...document.querySelectorAll('mark.ai-mark')] as HTMLElement[];
const rows = () => [...document.querySelectorAll('li.ai-source-item')] as HTMLElement[];
const activeMarks = () => marks().filter((m) => m.classList.contains('is-active')).map((m) => m.textContent);

describe('AI draft sources', () => {
  beforeEach(() => localStorage.clear());
  afterEach(cleanup);

  it('shows the sent text with the source phrases highlighted, in place of the text field', async () => {
    await draftWith(result);
    assert.equal(screen.queryByRole('textbox'), null);
    const box = screen.getByRole('region', { name: 'Your text, with the phrases behind each row highlighted' });
    assert.equal(box.textContent, text, 'the trimmed text, unchanged');
    assert.deepEqual(marks().map((m) => m.textContent), ['5-page', 'Stripe checkout', 'Stripe']);
    for (const mark of marks()) assert.equal(mark.tabIndex, 0, 'each phrase is keyboard focusable');
  });

  it('lists each row with visible "from" text, or "no exact source"', async () => {
    await draftWith(result);
    assert.ok(within(screen.getByRole('status')).getByText('Drafted rows and where they came from'));
    assert.deepEqual(rows().map((r) => r.textContent), [
      'Page production (pages)from: “5-page”',
      'Payment integration (person-days)from: “Stripe checkout”, “Stripe”',
      'Project management (lump sum)no exact source in the text',
    ]);
    for (const row of rows()) assert.equal(row.tabIndex, 0);
  });

  it('asks to confirm specs and price when a row is sourced from "same as last time"', async () => {
    const backEmail = 'Hosting: same setup as last quarter. Also a 5-page site.';
    const quoted = (p: string) => ({ start: backEmail.indexOf(p), end: backEmail.indexOf(p) + p.length });
    const body = {
      ...result,
      draft: { ...result.draft, items: result.draft.items.slice(0, 2) },
      sources: [[quoted('same setup as last quarter')], [quoted('5-page')]],
    };
    fakeFetch((url, init) => (init?.method === 'POST' ? json(body) : json({ mode: 'demo' })));
    render(wrap(<AiDraftPanel onApply={() => {}} />));
    await settle();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: backEmail } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Draft line items' })); });
    const checks = rows().map((r) => r.querySelector('.ai-source-check')?.textContent ?? null);
    assert.deepEqual(checks, ['Refers to an earlier order: confirm its specs and price with the client.', null]);
  });

  it('describes each phrase by the rows it produced', async () => {
    await draftWith(result);
    const [page, checkout] = marks();
    assert.equal(page.getAttribute('aria-describedby'), rows()[0].id);
    assert.equal(checkout.getAttribute('aria-describedby'), rows()[1].id);
    assert.equal(document.getElementById(checkout.getAttribute('aria-describedby')!)!.textContent, rows()[1].textContent);
  });

  it('hovering or focusing a row highlights its phrases, and the other way round', async () => {
    await draftWith(result);
    fireEvent.mouseEnter(rows()[1]);
    assert.deepEqual(activeMarks(), ['Stripe checkout', 'Stripe']);
    assert.ok(rows()[1].classList.contains('is-active'));
    fireEvent.mouseLeave(rows()[1]);
    assert.deepEqual(activeMarks(), []);
    fireEvent.focus(rows()[0]);
    assert.deepEqual(activeMarks(), ['5-page']);
    fireEvent.blur(rows()[0]);
    fireEvent.focus(marks()[2]);
    assert.deepEqual(rows().map((r) => r.classList.contains('is-active')), [false, true, false]);
    assert.deepEqual(activeMarks(), ['Stripe checkout', 'Stripe'], 'all phrases of that row light up');
    fireEvent.blur(marks()[2]);
    fireEvent.mouseEnter(marks()[0]);
    assert.deepEqual(rows().map((r) => r.classList.contains('is-active')), [true, false, false]);
    fireEvent.focus(rows()[2]);
    assert.deepEqual(activeMarks(), [], 'a row without a source highlights nothing');
  });

  it('warns when the rows may not be in the language of the email, and only then', async () => {
    await draftWith({ ...result, mode: 'ollama', model: 'm', warnings: ['languageMismatch'] });
    assert.ok(screen.getByText('Some rows may not be in the language of the email. Check them before saving.'));
    cleanup();
    await draftWith({ ...result, mode: 'ollama', model: 'm', warnings: ['languageMismatch'] }, 'ja');
    assert.ok(screen.getByText('一部の行がメールと違う言語で書かれている可能性があります。保存する前に確認してください。'));
    cleanup();
    await draftWith(result);
    assert.equal(document.querySelector('.ai-result-warning'), null);
  });

  it('works in Japanese', async () => {
    await draftWith(result, 'ja');
    assert.ok(screen.getByRole('region', { name: '入力した文章（各行の根拠を強調表示）' }));
    assert.ok(screen.getByText('下書きした行と根拠'));
    assert.deepEqual(rows().map((r) => r.lastElementChild!.textContent), ['根拠：「5-page」', '根拠：「Stripe checkout」、「Stripe」', '本文に該当する箇所なし']);
    assert.ok(screen.getByRole('button', { name: '文章を編集' }));
  });

  it('ignores ranges that do not fit the text and handles a reply without sources', async () => {
    await draftWith({ ...result, sources: [[{ start: 0, end: 9999 }], [{ start: 5, end: 2 }]] });
    assert.deepEqual(marks(), []);
    assert.equal(rows().filter((r) => r.textContent!.endsWith('no exact source in the text')).length, 3);
    cleanup();
    const { sources: _ignored, ...withoutSources } = result;
    await draftWith(withoutSources);
    assert.equal(rows().length, 3);
    assert.deepEqual(marks(), []);
  });

  it('"Edit text" brings the text field back with the same text; a new draft shows sources again', async () => {
    const calls = await draftWith(result);
    fireEvent.click(screen.getByRole('button', { name: 'Edit text' }));
    const field = screen.getByRole('textbox') as HTMLTextAreaElement;
    assert.equal(field.value, email);
    assert.equal(screen.queryByRole('button', { name: 'Edit text' }), null);
    assert.equal(rows().length, 0, 'the row list belongs to the source view');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Draft line items' })); });
    assert.equal(calls.filter((c) => c.init?.method === 'POST').length, 2);
    assert.equal(marks().length, 3);
  });

  it('picking a sample leaves the source view', async () => {
    await draftWith(result);
    fireEvent.click(screen.getByRole('button', { name: 'Example: English request' }));
    assert.ok((screen.getByRole('textbox') as HTMLTextAreaElement).value.includes('Stripe'));
    assert.equal(screen.queryByTestId('ai-source'), null);
  });
});
