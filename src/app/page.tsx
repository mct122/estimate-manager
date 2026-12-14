'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useI18n } from '@/components/LanguageProvider'
import type { MessageKey } from '@/lib/i18n'
import { CURRENCIES, type Currency } from '@/lib/currency'
import type { CurrencySummary } from '@/lib/summary'
import PipelineSummary, { parseSummary } from '@/components/PipelineSummary'

type EstimateStatus = 'draft' | 'sent' | 'won' | 'lost'

type Estimate = {
  id: number
  title: string
  client_name: string
  status: EstimateStatus
  currency: Currency
  total_amount: number
  created_at: string
}

const STATUSES: EstimateStatus[] = ['draft', 'sent', 'won', 'lost']


type FilterStatus = '' | EstimateStatus

const FILTER_TABS: { label: MessageKey; value: FilterStatus }[] = [
  { label: 'status.all', value: '' },
  { label: 'status.draft', value: 'draft' },
  { label: 'status.sent', value: 'sent' },
  { label: 'status.won', value: 'won' },
  { label: 'status.lost', value: 'lost' },
]

export default function HomePage() {
  const router = useRouter()
  const { t, money } = useI18n()
  const [estimates, setEstimates] = useState<Estimate[]>([])
  const [loading, setLoading] = useState(true)
  const [filterStatus, setFilterStatus] = useState<FilterStatus>('')
  const [searchText, setSearchText] = useState('')
  const [filterCurrency, setFilterCurrency] = useState<'' | Currency>('')

  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busyId, setBusyId] = useState<number | null>(null)
  const operation = useRef(false)
  const activeRequest = useRef<AbortController | null>(null)
  const [summary, setSummary] = useState<CurrencySummary[]>([])
  const summaryRequest = useRef<AbortController | null>(null)

  // The summary follows the currency filter only: status and search narrow
  // the table, while the summary keeps the whole pipeline in view.
  const fetchSummary = useCallback(async () => {
    summaryRequest.current?.abort()
    const controller = new AbortController()
    summaryRequest.current = controller
    try {
      const query = filterCurrency ? `?currency=${filterCurrency}` : ''
      const res = await fetch(`/api/estimates/summary${query}`, { signal: controller.signal })
      const data = res.ok ? parseSummary(await res.json()) : []
      if (!controller.signal.aborted) setSummary(data)
    } catch {
      if (!controller.signal.aborted) setSummary([])
    }
  }, [filterCurrency])

  const refreshSummary = useRef(fetchSummary)
  refreshSummary.current = fetchSummary

  useEffect(() => {
    void fetchSummary()
    return () => summaryRequest.current?.abort()
  }, [fetchSummary])

  const fetchEstimates = useCallback(async () => {
    activeRequest.current?.abort()
    const controller = new AbortController()
    activeRequest.current = controller
    setError('')
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (filterStatus) params.set('status', filterStatus)
      if (filterCurrency) params.set('currency', filterCurrency)
      if (searchText.trim()) params.set('client_name', searchText.trim())
      const url = `/api/estimates${params.toString() ? '?' + params.toString() : ''}`
      const res = await fetch(url, { signal: controller.signal })
      if (!res.ok) throw new Error('fetch failed')
      const data: Estimate[] = await res.json()
      if (!controller.signal.aborted) setEstimates(data)
    } catch {
      if (!controller.signal.aborted)
        setError('list.fetchError')
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }, [filterStatus, filterCurrency, searchText])

  const refresh = useRef(fetchEstimates)
  refresh.current = fetchEstimates

  useEffect(() => {
    void fetchEstimates()
    return () => activeRequest.current?.abort()
  }, [fetchEstimates])

  const mutate = async (
    estimate: Estimate,
    action: 'delete' | 'duplicate' | 'status',
    status?: EstimateStatus,
  ) => {
    if (operation.current) return
    if (
      action !== 'status' &&
      !window.confirm(
        t(action === 'delete' ? 'list.confirmDelete' : 'list.confirmDuplicate', {
          title: estimate.title,
        }),
      )
    )
      return
    operation.current = true
    setBusyId(estimate.id)
    setNotice('')
    setError('')
    try {
      const suffix =
        action === 'delete'
          ? ''
          : action === 'duplicate'
            ? '/duplicate'
            : '/status'
      const response = await fetch(`/api/estimates/${estimate.id}${suffix}`, {
        method:
          action === 'delete'
            ? 'DELETE'
            : action === 'duplicate'
              ? 'POST'
              : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        ...(action === 'status' ? { body: JSON.stringify({ status }) } : {}),
      })
      if (!response.ok) throw new Error('request failed')
      setNotice(
        action === 'delete'
          ? 'list.deleted'
          : action === 'duplicate'
            ? 'list.duplicated'
            : 'list.statusChanged',
      )
      void refreshSummary.current()
      await refresh.current()
    } catch {
      setError('list.actionError')
    } finally {
      operation.current = false
      setBusyId(null)
    }
  }

  const formatDate = (iso: string) => iso.slice(0, 10)

  return (
    <main className="page-container">
      <div className="page-header">
        <h1 className="page-title">{t('list.title')}</h1>
        <Link href="/estimates/new" className="btn btn-secondary">
          {t('list.new')}
        </Link>
      </div>

      <section className="hero-card" aria-labelledby="hero-title">
        <div>
          <h2 id="hero-title" className="hero-title">{t('list.heroTitle')}</h2>
          <p className="hero-body">{t('list.heroBody')}</p>
          <p className="hero-steps">{t('list.heroSteps')}</p>
        </div>
        <Link href="/estimates/new" className="btn btn-primary hero-cta">
          {t('list.heroCta')}
        </Link>
      </section>

      <PipelineSummary rows={summary} />

      <div className="card">
        {notice && (
          <div className="feedback" role="status">
            {t(notice as MessageKey)}
          </div>
        )}
        {error && (
          <div className="feedback feedback-error" role="alert">
            {t(error as MessageKey)}{' '}
            <button
              className="btn btn-secondary"
              onClick={() => void fetchEstimates()}
            >
              {t('list.retry')}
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
                {t(tab.label)}
              </button>
            ))}
          </div>
          <select
            className="currency-filter"
            aria-label={t('list.currency')}
            value={filterCurrency}
            onChange={(e) => setFilterCurrency(e.target.value as '' | Currency)}
          >
            <option value="">{t('list.currencyAll')}</option>
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {t(`currency.${c}`)}
              </option>
            ))}
          </select>
          <input
            type="text"
            className="search-input"
            aria-label={t('list.search')}
            placeholder={t('list.searchPlaceholder')}
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
          />
        </div>

        {/* Table */}
        {loading ? (
          <div className="loading-text">{t('list.loading')}</div>
        ) : error ? null : estimates.length === 0 ? (
          <div className="empty-state">
            {filterStatus || filterCurrency || searchText.trim()
              ? t('list.emptyFiltered')
              : t('list.empty')}
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('list.col.title')}</th>
                  <th>{t('list.col.client')}</th>
                  <th>{t('list.col.total')}</th>
                  <th>{t('list.col.status')}</th>
                  <th>{t('list.col.created')}</th>
                  <th>{t('list.col.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {estimates.map((inv) => (
                  <tr key={inv.id}>
                    <td>
                      {/* The project name opens the preview, so the row needs no Preview button. */}
                      <Link className="title-link" href={`/estimates/${inv.id}`}>
                        {inv.title}
                      </Link>
                    </td>
                    <td>{inv.client_name}</td>
                    <td style={{ textAlign: 'right' }}>
                      {money(inv.total_amount, inv.currency)}
                    </td>
                    <td>
                      <select
                        className={`status-select status-${inv.status}`}
                        disabled={busyId !== null}
                        value={inv.status}
                        onChange={(e) =>
                          void mutate(
                            inv,
                            'status',
                            e.target.value as EstimateStatus,
                          )
                        }
                        aria-label={t('status.change')}
                      >
                        {STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {t(`status.${s}`)}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>{formatDate(inv.created_at)}</td>
                    <td>
                      <div className="td-actions">
                        <button
                          className="btn btn-ghost btn-sm"
                          onClick={() =>
                            router.push(`/estimates/${inv.id}/edit`)
                          }
                        >
                          {t('action.edit')}
                        </button>
                        <button
                          className="btn btn-ghost btn-sm"
                          disabled={busyId !== null}
                          onClick={() => void mutate(inv, 'duplicate')}
                        >
                          {t('action.duplicate')}
                        </button>
                        <button
                          className="btn btn-ghost btn-ghost-danger btn-sm"
                          disabled={busyId !== null}
                          onClick={() => void mutate(inv, 'delete')}
                        >
                          {t('action.delete')}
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
