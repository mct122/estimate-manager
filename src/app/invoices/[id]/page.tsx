'use client'

import { useEffect, useRef, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useI18n } from '@/components/LanguageProvider'
import type { MessageKey } from '@/lib/i18n'

type InvoiceStatus = 'draft' | 'sent' | 'won' | 'lost'

type ItemRow = {
  id: number
  description: string
  quantity: number
  unit_price: number
  amount: number
}

type Invoice = {
  id: number
  title: string
  client_name: string
  status: InvoiceStatus
  tax_rate: number
  notes: string | null
  total_amount: number
  subtotal: number
  tax_amount: number
  created_at: string
  items: ItemRow[]
}

const STATUSES: InvoiceStatus[] = ['draft', 'sent', 'won', 'lost']

const STATUS_BADGE_CLASS: Record<InvoiceStatus, string> = {
  draft: 'badge badge-draft',
  sent: 'badge badge-sent',
  won: 'badge badge-won',
  lost: 'badge badge-lost',
}

export default function InvoiceDetailPage() {
  const params = useParams()
  const router = useRouter()
  const { t, yen } = useI18n()
  const id = params?.id as string

  const [invoice, setInvoice] = useState<Invoice | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [changingStatus, setChangingStatus] = useState(false)
  const [actionBusy, setActionBusy] = useState(false)
  const actionInFlight = useRef(false)
  const [actionError, setActionError] = useState('')

  const fetchInvoice = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await fetch(`/api/invoices/${id}`)
      if (res.status === 404) {
        setError('detail.notFound')
        return
      }
      if (!res.ok) throw new Error('fetch failed')
      const data: Invoice = await res.json()
      setInvoice(data)
    } catch {
      setError('detail.fetchError')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (id) fetchInvoice()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  const handlePrint = () => window.print()

  const handleStatusChange = async (newStatus: InvoiceStatus) => {
    if (!invoice || actionInFlight.current) return
    actionInFlight.current = true
    setActionBusy(true)
    setActionError('')
    setChangingStatus(true)
    try {
      const res = await fetch(`/api/invoices/${invoice.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus }),
      })
      if (!res.ok) throw new Error('request failed')
      setInvoice((prev) => (prev ? { ...prev, status: newStatus } : prev))
    } catch {
      setActionError('detail.statusError')
    } finally {
      setChangingStatus(false)
      actionInFlight.current = false
      setActionBusy(false)
    }
  }

  const handleDuplicate = async () => {
    if (!invoice || actionInFlight.current) return
    if (!window.confirm(t('list.confirmDuplicate', { title: invoice.title })))
      return
    actionInFlight.current = true
    setActionBusy(true)
    setActionError('')
    try {
      const res = await fetch(`/api/invoices/${invoice.id}/duplicate`, {
        method: 'POST',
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
    if (!invoice || actionInFlight.current) return
    if (
      !window.confirm(t('list.confirmDelete', { title: invoice.title }))
    )
      return
    actionInFlight.current = true
    setActionBusy(true)
    setActionError('')
    try {
      const res = await fetch(`/api/invoices/${invoice.id}`, {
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

  const fmt = (n: number) => n.toLocaleString('ja-JP')
  const statusLabel = (s: InvoiceStatus) => t(`status.${s}` as MessageKey)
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
          onClick={() => void fetchInvoice()}
        >
          {t('action.reload')}
        </button>
        <button className="btn btn-secondary" onClick={() => router.push('/')}>
          {t('action.backPlain')}
        </button>
      </main>
    )
  if (!invoice) return null

  return (
    <main className="page-container">
      {/* 操作エリア（印刷時非表示） */}
      <div className="no-print">
        {actionError && (
          <div className="feedback feedback-error" role="alert">
            {t(actionError as MessageKey)}{' '}
            <button
              className="btn btn-secondary"
              onClick={() => void fetchInvoice()}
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
            onClick={() => router.push(`/invoices/${invoice.id}/edit`)}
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

        {/* ステータス変更 */}
        <div
          style={{
            marginBottom: 20,
            display: 'flex',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <span style={{ fontSize: 13, fontWeight: 600, color: '#374151' }}>
            {t('detail.status')}
          </span>
          <span className={STATUS_BADGE_CLASS[invoice.status]}>
            {statusLabel(invoice.status)}
          </span>
          <select
            className="status-select"
            value={invoice.status}
            disabled={actionBusy}
            onChange={(e) =>
              handleStatusChange(e.target.value as InvoiceStatus)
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
            <span style={{ fontSize: 12, color: '#9ca3af' }}>{t('detail.updating')}</span>
          )}
        </div>
      </div>

      {/* PDF風プレビュー */}
      <div className="invoice-preview">
        <div className="invoice-preview-title">{t('doc.title')}</div>

        <div className="invoice-meta">
          <table>
            <tbody>
              <tr>
                <td>{t('doc.project')}</td>
                <td>{invoice.title}</td>
              </tr>
              <tr>
                <td>{t('doc.client')}</td>
                <td>{invoice.client_name}</td>
              </tr>
              <tr>
                <td>{t('doc.created')}</td>
                <td>{formatDate(invoice.created_at)}</td>
              </tr>
              <tr>
                <td>{t('doc.status')}</td>
                <td>
                  <span className={STATUS_BADGE_CLASS[invoice.status]}>
                    {statusLabel(invoice.status)}
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* 明細テーブル */}
        <table className="preview-items">
          <thead>
            <tr>
              <th style={{ width: '45%' }}>{t('form.item')}</th>
              <th style={{ width: '10%', textAlign: 'right' }}>{t('form.qty')}</th>
              <th style={{ width: '20%', textAlign: 'right' }}>{t('form.unitPrice')}</th>
              <th style={{ width: '25%', textAlign: 'right' }}>{t('form.amount')}</th>
            </tr>
          </thead>
          <tbody>
            {invoice.items.map((item) => (
              <tr key={item.id}>
                <td>{item.description}</td>
                <td className="text-right">
                  {item.quantity.toLocaleString('ja-JP')}
                </td>
                <td className="text-right">{fmt(item.unit_price)}</td>
                <td className="text-right">{fmt(item.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* 合計サマリー */}
        <div className="preview-summary">
          <div className="preview-summary-row">
            <span>{t('form.subtotal')}</span>
            <span>{yen(invoice.subtotal)}</span>
          </div>
          <div className="preview-summary-row">
            <span>{t('form.tax', { rate: invoice.tax_rate })}</span>
            <span>{yen(invoice.tax_amount)}</span>
          </div>
          <div className="preview-summary-row total">
            <span>{t('form.total')}</span>
            <span>{yen(invoice.total_amount)}</span>
          </div>
        </div>

        {/* 備考 */}
        {invoice.notes && (
          <div>
            <div className="preview-notes-label">{t('doc.notes')}</div>
            <div className="preview-notes">{invoice.notes}</div>
          </div>
        )}
      </div>
    </main>
  )
}
