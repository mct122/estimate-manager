'use client'

import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { useAutoAnimate } from '@formkit/auto-animate/react'
import { NumberFlowGroup } from '@number-flow/react'
import MoneyFlow from './MoneyFlow'
import { useRouter } from 'next/navigation'
import { validateBody } from '@/lib/estimate-validation'
import type { EstimateDraft } from '@/lib/ai-estimate'
import AiDraftPanel from './AiDraftPanel'
import type { SampleRequest } from '@/lib/sample-requests'
import { countUp, revealRows } from './draft-motion'
import { useI18n } from './LanguageProvider'
import { apiErrorMessage } from '@/lib/i18n'
import {
  CURRENCIES,
  defaultCurrencyFor,
  defaultTaxRate,
  formatMoney,
  taxLines,
  type Currency,
} from '@/lib/currency'
import {
  DEFAULT_VALID_DAYS,
  MAX_VALID_DAYS,
  PAYMENT_TERMS,
  defaultPaymentTerms,
  type PaymentTerms,
} from '@/lib/estimate-terms'
import {
  emptyItem,
  itemAmount,
  toItemForms,
  toRequestBody,
  totalsValid as formTotalsValid,
  validateForm,
  type FormErrors,
  type FormFields,
  type ItemForm,
} from '@/lib/estimate-form'

export type EstimateFormData = {
  title: string
  client_name: string
  currency?: Currency
  tax_rate: number
  pst_rate?: number
  notes: string | null
  valid_days?: number
  payment_terms?: PaymentTerms
  items: { description: string; quantity: number; unit_price: number; source?: string | null }[]
}

export default function EstimateForm({
  initial,
  estimateId,
  sample,
}: {
  initial?: EstimateFormData
  estimateId?: string
  /** Deep-linked sample request (new estimates only): pasted and, in demo mode, drafted. */
  sample?: SampleRequest
}) {
  const router = useRouter()
  const { t, lang } = useI18n()

  const [title, setTitle] = useState(initial?.title ?? '')
  const [clientName, setClientName] = useState(initial?.client_name ?? '')
  // A new estimate follows the language (English -> CAD, Japanese -> JPY) until the user
  // picks a currency, and its tax rate follows the currency until the user types one.
  const [currencyChoice, setCurrencyChoice] = useState<Currency | null>(
    initial ? (initial.currency ?? 'JPY') : null,
  )
  const currency = currencyChoice ?? defaultCurrencyFor(lang)
  const [taxRateInput, setTaxRate] = useState<string | null>(
    initial ? String(initial.tax_rate) : null,
  )
  const taxRate = taxRateInput ?? String(defaultTaxRate(currency))
  // PST is a second, optional CAD tax line (BC). JPY estimates never carry it.
  const [pstRate, setPstRate] = useState(String(initial?.pst_rate ?? 0))
  const pstRateNum = currency === 'CAD' ? Number(pstRate) : 0
  const unit = t(`currency.unit.${currency}`)
  const [notes, setNotes] = useState(initial?.notes ?? '')
  const [validDays, setValidDays] = useState(String(initial?.valid_days ?? DEFAULT_VALID_DAYS))
  // Like the tax rate, payment terms follow the currency until the user picks one.
  const [termsChoice, setTermsChoice] = useState<PaymentTerms | null>(initial?.payment_terms ?? null)
  const paymentTerms = termsChoice ?? defaultPaymentTerms(currency)
  const [items, setItems] = useState<ItemForm[]>(
    initial ? toItemForms(initial.items) : [emptyItem()],
  )
  // Stable keys per row, so removing a line animates that line (not the last one).
  const nextKey = useRef(0)
  const newKey = () => nextKey.current++
  const [rowKeys, setRowKeys] = useState<number[]>(() => items.map(() => newKey()))
  // Other rows slide into place when a line is added or removed (skipped with reduced motion).
  const [rowsParent, setRowMotion] = useAutoAnimate<HTMLTableSectionElement>({ duration: 180 })
  const [errors, setErrors] = useState<FormErrors>({})
  const [saving, setSaving] = useState(false)
  const saveLock = useRef(false)

  const [submitError, setSubmitError] = useState('')

  // Motion when an AI draft lands: rows fade up in order and the totals count up.
  // Runs before paint so the final numbers never flash first; reduced motion skips it.
  const [draftCount, setDraftCount] = useState(0)
  const [countProgress, setCountProgress] = useState<number | null>(null)
  const itemsBody = useRef<HTMLTableSectionElement>(null)
  // One stable ref for the rows: the draft reveal reads it, AutoAnimate watches it.
  const itemsBodyRef = useCallback(
    (el: HTMLTableSectionElement | null) => {
      itemsBody.current = el
      rowsParent(el)
    },
    [rowsParent],
  )
  useLayoutEffect(() => {
    if (draftCount === 0) return
    revealRows(Array.from(itemsBody.current?.rows ?? []))
    // Turn the add/remove slide back on once this update's DOM changes are behind us.
    const resume = setTimeout(() => setRowMotion(true), 0)
    const stopCount = countUp((progress) => setCountProgress(progress >= 1 ? null : progress))
    return () => {
      clearTimeout(resume)
      stopCount()
    }
  }, [draftCount, setRowMotion])

  // What the pure form logic in lib/estimate-form reads.
  const fields: FormFields = {
    title,
    clientName,
    currency,
    taxRate,
    pstRate,
    notes,
    validDays,
    paymentTerms,
    items,
  }

  // Live totals while typing
  const amounts = items.map(itemAmount)
  const subtotal = amounts.reduce((a, b) => a + b, 0)
  const taxRateNum = Number(taxRate)
  const totalsValid = formTotalsValid(fields)
  const { tax_amount: taxAmount, pst_amount: pstAmount, total_amount: total } = taxLines(
    subtotal,
    taxRateNum,
    pstRateNum,
  )

  const fmt = (n: number) =>
    totalsValid && Number.isSafeInteger(n)
      ? n.toLocaleString(lang === 'ja' ? 'ja-JP' : 'en-US')
      : '—'

  // Same layout as formatMoney ("CA$1,234" / "1,234 円"), but shows a dash while totals are invalid.
  const moneyOrDash = (n: number) => formatMoney(lang, 0, currency).replace('0', fmt(n))
  // Totals while counting up after a draft; the exact value otherwise.
  const counted = (n: number) => moneyOrDash(countProgress === null ? n : Math.round(n * countProgress))
  // A total line: changed digits roll while typing; plain text while a draft counts up or totals are invalid.
  const totalCell = (n: number) => (
    <MoneyFlow
      value={countProgress === null && totalsValid && Number.isSafeInteger(n) ? n : null}
      text={counted(n)}
      lang={lang}
      currency={currency}
    />
  )

  // AI draft fills the form only; the user still reviews and saves it.
  const applyDraft = (draft: EstimateDraft, sourceNotes?: (string | undefined)[]) => {
    setTitle(draft.title)
    if (draft.client_name) setClientName(draft.client_name)
    setItems(toItemForms(draft.items.map((item, i) => ({ ...item, source: sourceNotes?.[i] }))))
    setRowKeys(draft.items.map(() => newKey()))
    // A draft has its own row reveal; pause the add/remove slide for this one update.
    setRowMotion(false)
    setErrors({})
    setDraftCount((n) => n + 1)
  }

  const addItem = () => {
    setItems((prev) => [...prev, emptyItem()])
    setRowKeys((prev) => [...prev, newKey()])
  }

  const removeItem = (idx: number) => {
    if (items.length <= 1) return
    setItems((prev) => prev.filter((_, i) => i !== idx))
    setRowKeys((prev) => prev.filter((_, i) => i !== idx))
  }

  const updateItem = (idx: number, field: keyof ItemForm, value: string) => {
    setItems((prev) =>
      prev.map((it, i) => (i === idx ? { ...it, [field]: value } : it)),
    )
  }

  const validate = (): boolean => {
    const errs = validateForm(fields)
    setErrors(errs)
    return Object.keys(errs).length === 0
  }

  const handleSubmit = async () => {
    if (saveLock.current || !validate()) return
    saveLock.current = true
    setSubmitError('')
    setSaving(true)
    let saved = false
    try {
      const body = toRequestBody(fields)
      const validated = validateBody(body)
      if ('error' in validated) {
        // The shared validator returns a code; show it in the current language.
        setSubmitError(apiErrorMessage(lang, { code: validated.error }, 'form.saveError'))
        return
      }
      const res = await fetch(
        estimateId ? `/api/estimates/${estimateId}` : '/api/estimates',
        {
          method: estimateId ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
      )
      if (!res.ok) {
        const data = await res.json().catch(() => null)
        setSubmitError(apiErrorMessage(lang, data, 'form.saveError'))
        return
      }
      saved = true
      router.push('/')
    } catch {
      setSubmitError(t('form.saveNetworkError'))
    } finally {
      if (!saved) {
        saveLock.current = false
        setSaving(false)
      }
    }
  }

  return (
    <main className="page-container">
      <div className="page-header no-print">
        <h1 className="page-title">
          {estimateId ? t('form.editTitle') : t('form.newTitle')}
        </h1>
      </div>

      {/* The AI draft is the main way to start a new estimate, so it leads the page. */}
      {!estimateId && <AiDraftPanel onApply={applyDraft} currency={currency} sample={sample} />}

      <form
        className="card"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          void handleSubmit()
        }}
      >
        <fieldset disabled={saving}>
          {submitError && (
            <div className="feedback feedback-error" role="alert">
              {submitError}
            </div>
          )}
          {/* Header fields */}
          <div className="section-title">{t('form.basics')}</div>

          <div className="form-group">
            <label className="form-label" htmlFor="title">
              {t('form.title')} <span className="required">*</span>
            </label>
            <input
              type="text"
              className={`form-input${errors.title ? ' error' : ''}`}
              id="title"
              value={title}
              maxLength={200}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('form.titlePlaceholder')}
            />
            {errors.title && (
              <div className="form-error">{t(errors.title)}</div>
            )}
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="client_name">
              {t('form.client')} <span className="required">*</span>
            </label>
            <input
              type="text"
              className={`form-input${errors.client_name ? ' error' : ''}`}
              id="client_name"
              value={clientName}
              maxLength={200}
              onChange={(e) => setClientName(e.target.value)}
              placeholder={t('form.clientPlaceholder')}
            />
            {errors.client_name && (
              <div className="form-error">{t(errors.client_name)}</div>
            )}
          </div>

          <div className="form-row">
          <div className="form-group" style={{ maxWidth: 220 }}>
            <label className="form-label" htmlFor="currency">
              {t('form.currency')}
            </label>
            <select
              className="form-input"
              id="currency"
              value={currency}
              onChange={(e) => setCurrencyChoice(e.target.value as Currency)}
              aria-describedby={estimateId ? undefined : 'currency-hint'}
            >
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {t(`currency.${c}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="form-group" style={{ maxWidth: 200 }}>
            <label className="form-label" htmlFor="tax_rate">
              {t('form.taxRate')} <span className="required">*</span>
            </label>
            <input
              type="number"
              className={`form-input${errors.tax_rate ? ' error' : ''}`}
              id="tax_rate"
              value={taxRate}
              min={0}
              max={100}
              onChange={(e) => setTaxRate(e.target.value)}
            />
            {errors.tax_rate && (
              <div className="form-error">{t(errors.tax_rate)}</div>
            )}
          </div>
          {currency === 'CAD' && (
            <div className="form-group" style={{ maxWidth: 200 }}>
              <label className="form-label" htmlFor="pst_rate">
                {t('form.pstRate')}
              </label>
              <input
                type="number"
                className={`form-input${errors.pst_rate ? ' error' : ''}`}
                id="pst_rate"
                value={pstRate}
                min={0}
                max={100}
                aria-describedby="pst-hint"
                onChange={(e) => setPstRate(e.target.value)}
              />
              {errors.pst_rate && (
                <div className="form-error">{t(errors.pst_rate)}</div>
              )}
            </div>
          )}
          </div>
          {currency === 'CAD' && (
            <p className="form-hint" id="pst-hint">
              {t('form.pstHint')}
            </p>
          )}
          {!estimateId && (
            <p className="form-hint" id="currency-hint">
              {t('form.currencyHint')}
            </p>
          )}

          <div className="form-row">
            <div className="form-group" style={{ maxWidth: 200 }}>
              <label className="form-label" htmlFor="valid_days">
                {t('form.validDays')}
              </label>
              <input
                type="number"
                className={`form-input${errors.valid_days ? ' error' : ''}`}
                id="valid_days"
                value={validDays}
                min={1}
                max={MAX_VALID_DAYS}
                aria-describedby="terms-hint"
                onChange={(e) => setValidDays(e.target.value)}
              />
              {errors.valid_days && (
                <div className="form-error">{t(errors.valid_days)}</div>
              )}
            </div>
            <div className="form-group" style={{ maxWidth: 300 }}>
              <label className="form-label" htmlFor="payment_terms">
                {t('form.paymentTerms')}
              </label>
              <select
                className="form-input"
                id="payment_terms"
                value={paymentTerms}
                aria-describedby="terms-hint"
                onChange={(e) => setTermsChoice(e.target.value as PaymentTerms)}
              >
                {PAYMENT_TERMS.map((code) => (
                  <option key={code} value={code}>
                    {t(`terms.${code}`)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <p className="form-hint" id="terms-hint">
            {t('form.termsHint')}
          </p>

          <div className="form-group">
            <label className="form-label" htmlFor="notes">
              {t('form.notes')}
            </label>
            <textarea
              className="form-textarea"
              id="notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t('form.notesPlaceholder')}
              rows={3}
            />
          </div>

          {/* Line items */}
          <div className="section-title" style={{ marginTop: 24 }}>
            {t('form.items')}
          </div>
          {errors.items && (
            <div className="form-error" style={{ marginBottom: 8 }}>
              {t(errors.items)}
            </div>
          )}

          <table className="items-table">
            <thead>
              <tr>
                <th style={{ width: '40%' }}>{t('form.item')}</th>
                <th style={{ width: '12%' }}>{t('form.qty')}</th>
                <th style={{ width: '20%' }}>{t('form.unitPrice', { currency: unit })}</th>
                <th style={{ width: '20%', textAlign: 'right' }}>
                  {t('form.amount', { currency: unit })}
                </th>
                <th style={{ width: '8%' }}></th>
              </tr>
            </thead>
            <tbody ref={itemsBodyRef}>
              {items.map((item, idx) => (
                <tr key={rowKeys[idx] ?? `row-${idx}`}>
                  <td data-label={t('form.item')}>
                    <input
                      type="text"
                      className={
                        errors.itemErrors?.[idx]?.description ? 'error' : ''
                      }
                      aria-label={t('form.itemLabel', { n: idx + 1 })}
                      value={item.description}
                      maxLength={500}
                      onChange={(e) =>
                        updateItem(idx, 'description', e.target.value)
                      }
                      placeholder={t('form.itemPlaceholder')}
                    />
                    {errors.itemErrors?.[idx]?.description && (
                      <div className="form-error">
                        {t(errors.itemErrors[idx].description!)}
                      </div>
                    )}
                  </td>
                  <td data-label={t('form.qty')}>
                    <input
                      type="number"
                      className={
                        errors.itemErrors?.[idx]?.quantity ? 'error' : ''
                      }
                      aria-label={t('form.qtyLabel', { n: idx + 1 })}
                      value={item.quantity}
                      min={1}
                      onChange={(e) =>
                        updateItem(idx, 'quantity', e.target.value)
                      }
                    />
                    {errors.itemErrors?.[idx]?.quantity && (
                      <div className="form-error">
                        {t(errors.itemErrors[idx].quantity!)}
                      </div>
                    )}
                  </td>
                  <td data-label={t('form.unitPrice', { currency: unit })}>
                    <input
                      type="number"
                      className={
                        errors.itemErrors?.[idx]?.unit_price ? 'error' : ''
                      }
                      aria-label={t('form.priceLabel', { n: idx + 1 })}
                      value={item.unit_price}
                      min={0}
                      onChange={(e) =>
                        updateItem(idx, 'unit_price', e.target.value)
                      }
                    />
                    {errors.itemErrors?.[idx]?.unit_price && (
                      <div className="form-error">
                        {t(errors.itemErrors[idx].unit_price!)}
                      </div>
                    )}
                  </td>
                  <td data-label={t('form.amount', { currency: unit })} className="amount-display">
                    {fmt(amounts[idx])}
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    <button
                      type="button"
                      className="btn btn-ghost btn-ghost-danger btn-sm"
                      disabled={items.length <= 1}
                      onClick={() => removeItem(idx)}
                      title={t('form.removeTitle')}
                      aria-label={t('form.removeLabel', { n: idx + 1 })}
                    >
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <button type="button" className="btn btn-secondary" onClick={addItem}>
            {t('form.addItem')}
          </button>

          {/* Totals */}
          <NumberFlowGroup>
          <div className="summary-box">
            <div className="summary-row">
              <span>{t('form.subtotal')}</span>
              {totalCell(subtotal)}
            </div>
            <div className="summary-row">
              <span>{t(currency === 'CAD' ? 'form.gst' : 'form.tax', { rate: taxRateNum })}</span>
              {totalCell(taxAmount)}
            </div>
            {currency === 'CAD' && pstRateNum > 0 && (
              <div className="summary-row">
                <span>{t('form.pst', { rate: pstRateNum })}</span>
                {totalCell(pstAmount)}
              </div>
            )}
            <div className="summary-row total">
              <span>{t('form.total')}</span>
              {totalCell(total)}
            </div>
          </div>
          </NumberFlowGroup>

          {/* Form actions */}
          <div className="form-actions no-print">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => router.push('/')}
            >
              {t('form.cancel')}
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving
                ? t('form.saving')
                : estimateId
                  ? t('form.update')
                  : t('form.save')}
            </button>
          </div>
        </fieldset>
      </form>
    </main>
  )
}
