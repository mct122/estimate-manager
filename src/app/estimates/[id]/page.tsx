'use client'

import { useEffect, useRef, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useI18n } from '@/components/LanguageProvider'
import type { MessageKey } from '@/lib/i18n'
import type { Currency } from '@/lib/currency'
import type { PaymentTerms } from '@/lib/estimate-terms'
import { isBackReference, sourceNotePhrases } from '@/lib/draft-sources'

type EstimateStatus = 'draft' | 'sent' | 'won' | 'lost'

type ItemRow = {
  id: number
  description: string
  quantity: number
  unit_price: number
  amount: number
  source?: string | null
}

type Estimate = {
  id: number
  title: string
  client_name: string
  status: EstimateStatus
  currency: Currency
  tax_rate: number
  pst_rate: number
  notes: string | null
  total_amount: number
  subtotal: number
  tax_amount: number
  pst_amount: number
  valid_days: number
  valid_until: string
  payment_terms: PaymentTerms
  created_at: string
  items: ItemRow[]
}

const STATUSES: EstimateStatus[] = ['draft', 'sent', 'won', 'lost']


export default function EstimateDetailPage() {
  const params = useParams()
  const router = useRouter()
  const { t, lang, money } = useI18n()
  const id = params?.id as string

  const [estimate, setEstimate] = useState<Estimate | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [changingStatus, setChangingStatus] = useState(false)
  const [actionBusy, setActionBusy] = useState(false)
  const actionInFlight = useRef(false)
  const [actionError, setActionError] = useState('')

  const fetchEstimate = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await fetch(`/api/estimates/${id}`)
      if (res.status === 404) {
        setError('detail.notFound')
        return
      }
      if (!res.ok) throw new Error('fetch failed')
      const data: Estimate = await res.json()
      setEstimate(data)
    } catch {
      setError('detail.fetchError')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (id) fetchEstimate()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  const handlePrint = () => window.print()

  const handleStatusChange = async (newStatus: EstimateStatus) => {
    if (!estimate || actionInFlight.current) return
    actionInFlight.current = true
    setActionBusy(true)
    setActionError('')
    setChangingStatus(true)
    try {
      const res = await fetch(`/api/estimates/${estimate.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus }),
      })
      if (!res.ok) throw new Error('request failed')
      setEstimate((prev) => (prev ? { ...prev, status: newStatus } : prev))
    } catch {
      setActionError('detail.statusError')
    } finally {
      setChangingStatus(false)
      actionInFlight.current = false
      setActionBusy(false)
    }
  }

  const handleDuplicate = async () => {
    if (!estimate || actionInFlight.current) return
    if (!window.confirm(t('list.confirmDuplicate', { title: estimate.title })))
      return
    actionInFlight.current = true
    setActionBusy(true)
    setActionError('')
    try {
      const res = await fetch(`/api/estimates/${estimate.id}/duplicate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lang }),
      })
      if (!res.ok) throw new Error('request failed')
      router.push('/')
    } catch {
      setActionError('detail.duplicateError')
    } finally {
      actionInFlight.current = false
      setActionBusy(false)
    }
  }

  const handleDelete = async () => {
    if (!estimate || actionInFlight.current) return
    if (
      !window.confirm(t('list.confirmDelete', { title: estimate.title }))
    )
      return
    actionInFlight.current = true
    setActionBusy(true)
    setActionError('')
    try {
      const res = await fetch(`/api/estimates/${estimate.id}`, {
        method: 'DELETE',
      })
      if (!res.ok) throw new Error('request failed')
      router.push('/')
    } catch {
      setActionError('detail.deleteError')
    } finally {
      actionInFlight.current = false
      setActionBusy(false)
    }
  }

  const fmt = (n: number) => n.toLocaleString(lang === 'ja' ? 'ja-JP' : 'en-CA')
  const statusLabel = (s: EstimateStatus) => t(`status.${s}` as MessageKey)
  const formatDate = (iso: string) => iso.slice(0, 10)

  if (loading)
    return (
      <main className="page-container">
        <div className="loading-text">{t('list.loading')}</div>
      </main>
    )
  if (error)
    return (
      <main className="page-container">
        <div className="feedback feedback-error" role="alert">
          {t(error as MessageKey)}
        </div>
        <button
          className="btn btn-secondary"
          onClick={() => void fetchEstimate()}
        >
          {t('action.reload')}
        </button>
        <button className="btn btn-secondary" onClick={() => router.push('/')}>
          {t('action.backPlain')}
        </button>
      </main>
    )
  if (!estimate) return null

  return (
    <main className="page-container">
      {/* Actions (hidden when printing) */}
      <div className="no-print">
        {actionError && (
          <div className="feedback feedback-error" role="alert">
            {t(actionError as MessageKey)}{' '}
            <button
              className="btn btn-secondary"
              onClick={() => void fetchEstimate()}
            >
              {t('action.reload')}
            </button>
          </div>
        )}
        <div className="preview-actions">
          <button
            className="btn btn-secondary"
            onClick={() => router.push('/')}
          >
            {t('action.back')}
          </button>
          <button className="btn btn-primary" onClick={handlePrint}>
            {t('action.print')}
          </button>
          <button
            className="btn btn-secondary"
            onClick={() => router.push(`/estimates/${estimate.id}/edit`)}
          >
            {t('action.edit')}
          </button>
          <button
            className="btn btn-secondary"
            disabled={actionBusy}
            onClick={handleDuplicate}
          >
            {t('action.duplicate')}
          </button>
          <button
            className="btn btn-danger"
            disabled={actionBusy}
            onClick={handleDelete}
          >
            {t('action.delete')}
          </button>
        </div>

        {/* Status */}
        <div className="detail-status">
          <span className="detail-status-label">{t('detail.status')}</span>
          {/* One control shows and changes the status (colored like the old badge). */}
          <select
            className={`status-select status-${estimate.status}`}
            value={estimate.status}
            disabled={actionBusy}
            onChange={(e) =>
              handleStatusChange(e.target.value as EstimateStatus)
            }
            aria-label={t('status.change')}
          >
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {statusLabel(s)}
              </option>
            ))}
          </select>
          {changingStatus && (
            <span className="detail-status-busy">{t('detail.updating')}</span>
          )}
        </div>
      </div>

      {/* Print-style preview: ink for structure, one terracotta rule, readable in grayscale. */}
      <div className="estimate-preview">
        <header className="doc-head">
          <div className="doc-head-main">
            <div className="estimate-preview-title">{t('doc.title')}</div>
            {/* Issuer: a fictional demo company, never real contact details. */}
            <address className="doc-issuer">
              <strong>{t('issuer.name')}</strong>
              <span>{t('issuer.address')}</span>
              <span>{t('issuer.email')}</span>
              {/* Canadian invoices that charge GST/HST show the supplier's registration number (fictional here). */}
              {estimate.currency === 'CAD' && estimate.tax_rate > 0 && (
                <span data-testid="gst-number">{t('issuer.gstLabel')}: {t('issuer.gstNumber')}</span>
              )}
            </address>
          </div>
          <dl className="doc-ref">
            <div>
              <dt>{t('doc.number')}</dt>
              <dd>{String(estimate.id).padStart(5, '0')}</dd>
            </div>
            <div>
              <dt>{t('doc.created')}</dt>
              <dd>{formatDate(estimate.created_at)}</dd>
            </div>
            <div>
              <dt>{t('doc.validUntil')}</dt>
              <dd data-testid="valid-until">{estimate.valid_until}</dd>
            </div>
          </dl>
        </header>

        <div className="doc-parties">
          <div className="estimate-meta">
            <table>
              <tbody>
                <tr>
                  <td>{t('doc.client')}</td>
                  <td className="doc-client">{estimate.client_name}</td>
                </tr>
                <tr>
                  <td>{t('doc.project')}</td>
                  <td>{estimate.title}</td>
                </tr>
                <tr>
                  <td>{t('doc.paymentTerms')}</td>
                  <td data-testid="payment-terms">{t(`terms.${estimate.payment_terms}`)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="doc-total">
            <span className="doc-total-label">{t('doc.totalDue')}</span>
            <strong className="doc-total-value">{money(estimate.total_amount, estimate.currency)}</strong>
          </div>
        </div>

        {/* Line items table */}
        <table className="preview-items">
          <thead>
            <tr>
              <th style={{ width: '45%' }}>{t('form.item')}</th>
              <th style={{ width: '10%', textAlign: 'right' }}>{t('form.qty')}</th>
              <th style={{ width: '20%', textAlign: 'right' }}>{t('form.unitPrice', { currency: t(`currency.unit.${estimate.currency}`) })}</th>
              <th style={{ width: '25%', textAlign: 'right' }}>{t('form.amount', { currency: t(`currency.unit.${estimate.currency}`) })}</th>
            </tr>
          </thead>
          <tbody>
            {estimate.items.map((item) => (
              <tr key={item.id}>
                <td>
                  {item.description}
                  {sourceNotePhrases(item.source).length > 0 && (
                    <div className="item-source no-print" data-testid="item-source">
                      {t('detail.sourceFrom')}{' '}
                      {sourceNotePhrases(item.source)
                        .map((quote) => t('ai.sourceQuote', { quote }))
                        .join(t('ai.sourceSep'))}
                      {sourceNotePhrases(item.source).some(isBackReference) && (
                        <span className="item-source-backref"> {t('ai.sourceBackRef')}</span>
                      )}
                    </div>
                  )}
                </td>
                <td className="text-right">
                  {item.quantity.toLocaleString('ja-JP')}
                </td>
                <td className="text-right">{fmt(item.unit_price)}</td>
                <td className="text-right">{fmt(item.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Totals */}
        <div className="preview-summary">
          <div className="preview-summary-row">
            <span>{t('form.subtotal')}</span>
            <span>{money(estimate.subtotal, estimate.currency)}</span>
          </div>
          <div className="preview-summary-row">
            <span>{t(estimate.currency === 'CAD' ? 'form.gst' : 'form.tax', { rate: estimate.tax_rate })}</span>
            <span>{money(estimate.tax_amount, estimate.currency)}</span>
          </div>
          {estimate.pst_rate > 0 && (
            <div className="preview-summary-row">
              <span>{t('form.pst', { rate: estimate.pst_rate })}</span>
              <span>{money(estimate.pst_amount, estimate.currency)}</span>
            </div>
          )}
          <div className="preview-summary-row total">
            <span>{t('form.total')}</span>
            <span>{money(estimate.total_amount, estimate.currency)}</span>
          </div>
        </div>

        {/* Notes */}
        {estimate.notes && (
          <div>
            <div className="preview-notes-label">{t('doc.notes')}</div>
            <div className="preview-notes">{estimate.notes}</div>
          </div>
        )}
      </div>
    </main>
  )
}
