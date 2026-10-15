'use client'

import { useEffect, useRef, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'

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

const STATUS_LABELS: Record<InvoiceStatus, string> = {
  draft: '下書き',
  sent: '送付済み',
  won: '受注',
  lost: '失注',
}

const STATUS_BADGE_CLASS: Record<InvoiceStatus, string> = {
  draft: 'badge badge-draft',
  sent: 'badge badge-sent',
  won: 'badge badge-won',
  lost: 'badge badge-lost',
}

export default function InvoiceDetailPage() {
  const params = useParams()
  const router = useRouter()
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
        setError('見積書が見つかりません。')
        return
      }
      if (!res.ok) throw new Error('取得失敗')
      const data: Invoice = await res.json()
      setInvoice(data)
    } catch {
      setError('見積書の取得に失敗しました。')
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
      if (!res.ok) throw new Error('ステータス変更失敗')
      setInvoice((prev) => (prev ? { ...prev, status: newStatus } : prev))
    } catch {
      setActionError(
        'ステータスの変更に失敗しました。再取得して状態を確認してください。',
      )
    } finally {
      setChangingStatus(false)
      actionInFlight.current = false
      setActionBusy(false)
    }
  }

  const handleDuplicate = async () => {
    if (!invoice || actionInFlight.current) return
    if (!window.confirm(`この見積書を複製しますか？\n\n「${invoice.title}」`))
      return
    actionInFlight.current = true
    setActionBusy(true)
    setActionError('')
    try {
      const res = await fetch(`/api/invoices/${invoice.id}/duplicate`, {
        method: 'POST',
      })
      if (!res.ok) throw new Error('複製失敗')
      router.push('/')
    } catch {
      setActionError('複製に失敗しました。再取得して状態を確認してください。')
    } finally {
      actionInFlight.current = false
      setActionBusy(false)
    }
  }

  const handleDelete = async () => {
    if (!invoice || actionInFlight.current) return
    if (
      !window.confirm(
        `この見積書を削除しますか？この操作は取り消せません。\n\n「${invoice.title}」`,
      )
    )
      return
    actionInFlight.current = true
    setActionBusy(true)
    setActionError('')
    try {
      const res = await fetch(`/api/invoices/${invoice.id}`, {
        method: 'DELETE',
      })
      if (!res.ok) throw new Error('削除失敗')
      router.push('/')
    } catch {
      setActionError('削除に失敗しました。再取得して状態を確認してください。')
    } finally {
      actionInFlight.current = false
      setActionBusy(false)
    }
  }

  const fmt = (n: number) => n.toLocaleString('ja-JP')
  const formatDate = (iso: string) => iso.slice(0, 10)

  if (loading)
    return (
      <main className="page-container">
        <div className="loading-text">読み込み中...</div>
      </main>
    )
  if (error)
    return (
      <main className="page-container">
        <div className="feedback feedback-error" role="alert">
          {error}
        </div>
        <button
          className="btn btn-secondary"
          onClick={() => void fetchInvoice()}
        >
          再取得
        </button>
        <button className="btn btn-secondary" onClick={() => router.push('/')}>
          一覧へ戻る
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
            {actionError}{' '}
            <button
              className="btn btn-secondary"
              onClick={() => void fetchInvoice()}
            >
              再取得
            </button>
          </div>
        )}
        <div className="preview-actions">
          <button
            className="btn btn-secondary"
            onClick={() => router.push('/')}
          >
            ← 一覧へ戻る
          </button>
          <button className="btn btn-primary" onClick={handlePrint}>
            印刷する
          </button>
          <button
            className="btn btn-secondary"
            onClick={() => router.push(`/invoices/${invoice.id}/edit`)}
          >
            編集
          </button>
          <button
            className="btn btn-secondary"
            disabled={actionBusy}
            onClick={handleDuplicate}
          >
            複製
          </button>
          <button
            className="btn btn-danger"
            disabled={actionBusy}
            onClick={handleDelete}
          >
            削除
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
            ステータス:
          </span>
          <span className={STATUS_BADGE_CLASS[invoice.status]}>
            {STATUS_LABELS[invoice.status]}
          </span>
          <select
            className="status-select"
            value={invoice.status}
            disabled={actionBusy}
            onChange={(e) =>
              handleStatusChange(e.target.value as InvoiceStatus)
            }
            aria-label="ステータス変更"
          >
            {(Object.keys(STATUS_LABELS) as InvoiceStatus[]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </select>
          {changingStatus && (
            <span style={{ fontSize: 12, color: '#9ca3af' }}>更新中...</span>
          )}
        </div>
      </div>

      {/* PDF風プレビュー */}
      <div className="invoice-preview">
        <div className="invoice-preview-title">見 積 書</div>

        <div className="invoice-meta">
          <table>
            <tbody>
              <tr>
                <td>案件名</td>
                <td>{invoice.title}</td>
              </tr>
              <tr>
                <td>顧客名</td>
                <td>{invoice.client_name}</td>
              </tr>
              <tr>
                <td>作成日</td>
                <td>{formatDate(invoice.created_at)}</td>
              </tr>
              <tr>
                <td>ステータス</td>
                <td>
                  <span className={STATUS_BADGE_CLASS[invoice.status]}>
                    {STATUS_LABELS[invoice.status]}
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
              <th style={{ width: '45%' }}>品目名</th>
              <th style={{ width: '10%', textAlign: 'right' }}>数量</th>
              <th style={{ width: '20%', textAlign: 'right' }}>単価（円）</th>
              <th style={{ width: '25%', textAlign: 'right' }}>金額（円）</th>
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
            <span>小計</span>
            <span>{fmt(invoice.subtotal)} 円</span>
          </div>
          <div className="preview-summary-row">
            <span>消費税（{invoice.tax_rate}%）</span>
            <span>{fmt(invoice.tax_amount)} 円</span>
          </div>
          <div className="preview-summary-row total">
            <span>合計</span>
            <span>{fmt(invoice.total_amount)} 円</span>
          </div>
        </div>

        {/* 備考 */}
        {invoice.notes && (
          <div>
            <div className="preview-notes-label">備考</div>
            <div className="preview-notes">{invoice.notes}</div>
          </div>
        )}
      </div>
    </main>
  )
}
