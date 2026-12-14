/** Component tests: the printable estimate (issuer, valid until, payment terms, tax lines) in EN and JA, and the terms fields on the form. */
import { fakeFetch, json, pushed, testRouter } from './dom';
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { PathParamsContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import { AppHeader, LanguageProvider } from '../../components/LanguageProvider';
import EstimateDetailPage from '../../app/estimates/[id]/page';
import EstimateForm from '../../components/EstimateForm';

const JA = '日本語';
const page = (id: string) => (
  <AppRouterContext.Provider value={testRouter as never}>
    <PathParamsContext.Provider value={{ id }}>
      <LanguageProvider>
        <AppHeader />
        <EstimateDetailPage />
      </LanguageProvider>
    </PathParamsContext.Provider>
  </AppRouterContext.Provider>
);
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const preview = () => document.querySelector('.estimate-preview')!.textContent ?? '';
const byTestId = (id: string) => document.querySelector(`[data-testid="${id}"]`)!.textContent;

const base = {
  status: 'draft', pst_rate: 0, pst_amount: 0, notes: null, created_at: '2026-12-14T10:00:00Z', valid_days: 30, valid_until: '2027-01-13',
};
const cad = {
  ...base, id: 3, title: 'E-commerce site with Stripe checkout', client_name: 'Northwind Trading Inc.', currency: 'CAD', tax_rate: 5,
  subtotal: 12050, tax_amount: 603, total_amount: 12653, payment_terms: 'net30',
  items: [
    { id: 1, description: 'UI design (person-days)', quantity: 4, unit_price: 750, amount: 3000 },
    { id: 2, description: 'Payment integration (person-days)', quantity: 5, unit_price: 850, amount: 4250 },
    { id: 3, description: 'Admin dashboard (person-days)', quantity: 6, unit_price: 800, amount: 4800 },
  ],
};
const jpy = {
  ...base, id: 8, title: '採用サイトの多言語化', client_name: '株式会社ミナトベーカリー', currency: 'JPY', tax_rate: 10,
  subtotal: 150000, tax_amount: 15000, total_amount: 165000, payment_terms: 'month_end_next', valid_days: 14, valid_until: '2026-12-28',
  items: [{ id: 9, description: 'ページ制作（ページ）', quantity: 5, unit_price: 30000, amount: 150000 }],
};

describe('Printable estimate', () => {
  beforeEach(() => localStorage.clear());
  afterEach(cleanup);

  it('prints a CAD estimate in English: issuer, valid until, Net 30, GST 5% and the total', async () => {
    fakeFetch(() => json(cad));
    render(page('3'));
    await settle();
    const text = preview();
    assert.equal(document.querySelector('.estimate-preview-title')?.textContent, 'Estimate', 'sentence-case document title');
    assert.ok(text.includes('Northshore Web Studio (demo)'), text);
    assert.ok(text.includes('hello@example.com'));
    assert.equal(byTestId('gst-number'), 'GST/HST No.: 123456789 RT0001 (demo)');
    assert.ok(text.includes('Valid until'));
    assert.equal(byTestId('valid-until'), '2027-01-13');
    assert.ok(text.includes('Payment terms'));
    assert.equal(byTestId('payment-terms'), 'Net 30');
    assert.ok(text.includes('GST (5%)'));
    assert.ok(text.includes('CA$12,050'));
    assert.ok(text.includes('CA$603'));
    assert.ok(text.includes('CA$12,653'));
    assert.ok(!text.includes('Tax ('), 'CAD shows GST, not a generic tax line');
  });

  it('prints the same CAD estimate with Japanese labels', async () => {
    fakeFetch(() => json(cad));
    render(page('3'));
    await settle();
    fireEvent.click(screen.getByRole('button', { name: JA }));
    const text = preview();
    assert.ok(text.includes('見 積 書'));
    assert.ok(text.includes('Northshore Web Studio（デモ）'), text);
    assert.ok(text.includes('有効期限'));
    assert.equal(byTestId('gst-number'), 'GST/HST 登録番号: 123456789 RT0001（デモ）');
    assert.equal(byTestId('payment-terms'), '請求書発行から30日以内');
    assert.ok(text.includes('GST（5%）'));
    assert.ok(text.includes('12,653 カナダドル'));
  });

  it('prints a JPY estimate in Japanese: consumption tax 10%, its own validity and terms', async () => {
    localStorage.setItem('lang', 'ja');
    fakeFetch(() => json(jpy));
    render(page('8'));
    await settle();
    const text = preview();
    assert.ok(text.includes('Northshore Web Studio（デモ）'), text);
    assert.ok(text.includes('架空の住所'));
    assert.equal(byTestId('valid-until'), '2026-12-28');
    assert.equal(byTestId('payment-terms'), '月末締め翌月末払い');
    assert.ok(text.includes('消費税（10%）'));
    assert.ok(text.includes('15,000 円'));
    assert.ok(text.includes('165,000 円'));
    assert.ok(!text.includes('GST'));
    assert.equal(document.querySelector('[data-testid="gst-number"]'), null, 'no GST/HST number on a JPY estimate');
  });

  it('prints a JPY estimate in English with yen and the English term', async () => {
    fakeFetch(() => json(jpy));
    render(page('8'));
    await settle();
    const text = preview();
    assert.ok(text.includes('Tax (10%)'));
    assert.ok(text.includes('¥165,000'));
    assert.equal(byTestId('payment-terms'), 'End of the following month');
    assert.equal(document.querySelector('[data-testid="gst-number"]'), null);
  });

  it('leaves the GST/HST number off a CAD estimate that charges no GST', async () => {
    fakeFetch(() => json({ ...cad, tax_rate: 0, tax_amount: 0, total_amount: 12050 }));
    render(page('3'));
    await settle();
    assert.ok(preview().includes('Northshore Web Studio (demo)'));
    assert.equal(document.querySelector('[data-testid="gst-number"]'), null);
  });
});

describe('Estimate form terms', () => {
  beforeEach(() => { localStorage.clear(); pushed.length = 0; });
  afterEach(cleanup);
  const ui = (props: Parameters<typeof EstimateForm>[0] = {}) => (
    <AppRouterContext.Provider value={testRouter as never}>
      <LanguageProvider>
        <AppHeader />
        <EstimateForm {...props} />
      </LanguageProvider>
    </AppRouterContext.Provider>
  );
  const field = (label: RegExp) => screen.getByLabelText(label) as HTMLInputElement;
  const fill = () => {
    fireEvent.change(field(/^Project name/), { target: { value: 'Shop site' } });
    fireEvent.change(field(/^Client/), { target: { value: 'Example Co.' } });
    fireEvent.change(field(/^Line 1 item/), { target: { value: 'Design' } });
    fireEvent.change(field(/^Line 1 unit price/), { target: { value: '800' } });
  };

  it('payment terms follow the currency until chosen, and both terms are sent', async () => {
    const calls = fakeFetch(() => json({ id: 1 }, 201));
    render(ui());
    assert.equal(field(/^Valid for/).value, '30');
    assert.equal(field(/^Payment terms/).value, 'net30');
    fireEvent.change(field(/^Currency/), { target: { value: 'JPY' } });
    assert.equal(field(/^Payment terms/).value, 'month_end_next');
    fireEvent.change(field(/^Payment terms/), { target: { value: 'net45' } });
    fireEvent.change(field(/^Currency/), { target: { value: 'CAD' } });
    assert.equal(field(/^Payment terms/).value, 'net45', 'a chosen term stays');
    fireEvent.change(field(/^Valid for/), { target: { value: '14' } });
    fill();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save (draft)' })); });
    await waitFor(() => assert.deepEqual(pushed, ['/']));
    const post = calls.find((c) => c.init?.method === 'POST')!;
    const sent = JSON.parse(String(post.init!.body));
    assert.equal(sent.valid_days, 14);
    assert.equal(sent.payment_terms, 'net45');
  });

  it('rejects a validity period outside 1-365 days, in the page language', async () => {
    const calls = fakeFetch(() => json({ id: 1 }, 201));
    render(ui());
    fill();
    fireEvent.change(field(/^Valid for/), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save (draft)' }));
    assert.ok(document.body.textContent!.includes('Enter a whole number of days from 1 to 365'));
    fireEvent.click(screen.getByRole('button', { name: JA }));
    assert.ok(document.body.textContent!.includes('有効期間は1〜365の整数で入力してください'));
    assert.equal(calls.filter((c) => c.init?.method === 'POST').length, 0);
  });

  it('an edited estimate starts from its saved terms', () => {
    render(ui({ estimateId: '5', initial: { title: 'A', client_name: 'B', currency: 'JPY', tax_rate: 10, notes: null, valid_days: 45, payment_terms: 'net60', items: [{ description: 'X', quantity: 1, unit_price: 1 }] } }));
    assert.equal(field(/^Valid for/).value, '45');
    assert.equal(field(/^Payment terms/).value, 'net60');
  });
});
