'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'

type InvoiceStatus = 'draft' | 'sent' | 'won' | 'lost'

type Invoice = {
  id: number
  title: string
  client_name: string
  status: InvoiceStatus
  total_amount: number
  created_at: string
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

type FilterStatus = '' | InvoiceStatus

const FILTER_TABS: { label: string; value: FilterStatus }[] = [
  { label: '全て', value: '' },
  { label: '下書き', value: 'draft' },
  { label: '送付済み', value: 'sent' },
  { label: '受注', value: 'won' },
  { label: '失注', value: 'lost' },
]

export default function HomePage() {
  const router = useRouter()
  const [invoices, setInvoices] = useState<Invoice[]>([])
  const [loading, setLoading] = useState(true)
  const [filterStatus, setFilterStatus] = useState<FilterStatus>('')
  const [searchText, setSearchText] = useState('')

  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busyId, setBusyId] = useState<number | null>(null)
  const operation = useRef(false)
  const activeRequest = useRef<AbortController | null>(null)

  const fetchInvoices = useCallback(async () => {
    activeRequest.current?.abort()
    const controller = new AbortController()
    activeRequest.current = controller
    setError('')
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (filterStatus) params.set('status', filterStatus)
      if (searchText.trim()) params.set('client_name', searchText.trim())
      const url = `/api/invoices${params.toString() ? '?' + params.toString() : ''}`
      const res = await fetch(url, { signal: controller.signal })
      if (!res.ok) throw new Error('取得失敗')
      const data: Invoice[] = await res.json()
      if (!controller.signal.aborted) setInvoices(data)
    } catch {
      if (!controller.signal.aborted)
        setError(
          '見積書の取得に失敗しました。接続を確認し、再試行してください。',
        )
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }, [filterStatus, searchText])

  const refresh = useRef(fetchInvoices)
  refresh.current = fetchInvoices

  useEffect(() => {
    void fetchInvoices()
    return () => activeRequest.current?.abort()
  }, [fetchInvoices])

  const mutate = async (
    invoice: Invoice,
    action: 'delete' | 'duplicate' | 'status',
    status?: InvoiceStatus,
  ) => {
    if (operation.current) return
    if (
      action !== 'status' &&
      !window.confirm(
        `この見積書を${action === 'delete' ? '削除' : '複製'}しますか？${action === 'delete' ? 'この操作は取り消せません。' : ''}\n\n「${invoice.title}」`,
      )
    )
      return
    operation.current = true
    setBusyId(invoice.id)
    setNotice('')
    setError('')
    try {
      const suffix =
        action === 'delete'
          ? ''
          : action === 'duplicate'
            ? '/duplicate'
            : '/status'
      const response = await fetch(`/api/invoices/${invoice.id}${suffix}`, {
        method:
          action === 'delete'
            ? 'DELETE'
            : action === 'duplicate'
              ? 'POST'
              : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        ...(action === 'status' ? { body: JSON.stringify({ status }) } : {}),
      })
      if (!response.ok) throw new Error('更新失敗')
      setNotice(
        action === 'delete'
          ? '見積書を削除しました。'
          : action === 'duplicate'
            ? '見積書を下書きとして複製しました。'
            : 'ステータスを変更しました。',
      )
      await refresh.current()
    } catch {
      setError(
        '操作に失敗しました。表示を再取得して状態を確認してから、再度お試しください。',
      )
    } finally {
      operation.current = false
      setBusyId(null)
    }
  }

  const formatDate = (iso: string) => iso.slice(0, 10)

  return (
    <main className="page-container">
      <div className="page-header">
        <h1 className="page-title">見積書一覧</h1>
        <Link href="/invoices/new" className="btn btn-primary">
          ＋ 新規作成
        </Link>
      </div>

      <div className="card">
        {notice && (
          <div className="feedback" role="status">
            {notice}
          </div>
        )}
        {error && (
          <div className="feedback feedback-error" role="alert">
            {error}{' '}
            <button
              className="btn btn-secondary"
              onClick={() => void fetchInvoices()}
            >
              再試行
            </button>
          </div>
        )}
        {/* Filter & Search */}
        <div className="filter-bar">
          <div className="filter-tabs">
            {FILTER_TABS.map((tab) => (
              <button
                key={tab.value}
                className={`filter-tab${filterStatus === tab.value ? ' active' : ''}`}
                aria-pressed={filterStatus === tab.value}
                onClick={() => setFilterStatus(tab.value)}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <input
            type="text"
            className="search-input"
            aria-label="顧客名で検索"
            placeholder="顧客名で検索..."
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
          />
        </div>

        {/* Table */}
        {loading ? (
          <div className="loading-text">読み込み中...</div>
        ) : error ? null : invoices.length === 0 ? (
          <div className="empty-state">
            {filterStatus || searchText.trim()
              ? '条件に一致する見積書がありません。検索条件を変更してください。'
              : '見積書がありません。「新規作成」ボタンから作成してください。'}
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>案件名</th>
                  <th>顧客名</th>
                  <th>合計金額</th>
                  <th>ステータス</th>
                  <th>作成日</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td>{inv.title}</td>
                    <td>{inv.client_name}</td>
                    <td style={{ textAlign: 'right' }}>
                      {inv.total_amount.toLocaleString('ja-JP')} 円
                    </td>
                    <td>
                      <select
                        className="status-select"
                        disabled={busyId !== null}
                        value={inv.status}
                        onChange={(e) =>
                          void mutate(
                            inv,
                            'status',
                            e.target.value as InvoiceStatus,
                          )
                        }
                        aria-label="ステータス変更"
                      >
                        {(Object.keys(STATUS_LABELS) as InvoiceStatus[]).map(
                          (s) => (
                            <option key={s} value={s}>
                              {STATUS_LABELS[s]}
                            </option>
                          ),
                        )}
                      </select>
                      <span
                        className={STATUS_BADGE_CLASS[inv.status]}
                        style={{ marginLeft: 6 }}
                      >
                        {STATUS_LABELS[inv.status]}
                      </span>
                    </td>
                    <td>{formatDate(inv.created_at)}</td>
                    <td>
                      <div className="td-actions">
                        <button
                          className="btn btn-outline btn-sm"
                          onClick={() => router.push(`/invoices/${inv.id}`)}
                        >
                          プレビュー
                        </button>
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() =>
                            router.push(`/invoices/${inv.id}/edit`)
                          }
                        >
                          編集
                        </button>
                        <button
                          className="btn btn-secondary btn-sm"
                          disabled={busyId !== null}
                          onClick={() => void mutate(inv, 'duplicate')}
                        >
                          複製
                        </button>
                        <button
                          className="btn btn-danger btn-sm"
                          disabled={busyId !== null}
                          onClick={() => void mutate(inv, 'delete')}
                        >
                          削除
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </main>
  )
}
