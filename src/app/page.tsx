'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useI18n } from '@/components/LanguageProvider'
import type { MessageKey } from '@/lib/i18n'
import { CURRENCIES, type Currency } from '@/lib/currency'
import type { CurrencySummary } from '@/lib/summary'
import PipelineSummary, { parseSummary } from '@/components/PipelineSummary'
import RowActionsMenu from '@/components/RowActionsMenu'
import HeroDemo from '@/components/HeroDemo'
import { expiryOf, type Expiry } from '@/lib/estimate-terms'
import {
  DEFAULT_PER_PAGE,
  defaultOrder,
  pageCount,
  type SortKey,
  type SortOrder,
} from '@/lib/list-query'

const SORTABLE: { key: SortKey; label: MessageKey; align?: 'right' }[] = [
  { key: 'title', label: 'list.col.title' },
  { key: 'client', label: 'list.col.client' },
  { key: 'total', label: 'list.col.total', align: 'right' },
]

type EstimateStatus = 'draft' | 'sent' | 'won' | 'lost'

type Estimate = {
  id: number
  title: string
  client_name: string
  status: EstimateStatus
  currency: Currency
  total_amount: number
  created_at: string
  valid_days: number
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
  const { t, lang, money } = useI18n()
  const [estimates, setEstimates] = useState<Estimate[]>([])
  const [loading, setLoading] = useState(true)
  const [filterStatus, setFilterStatus] = useState<FilterStatus>('')
  const [searchText, setSearchText] = useState('')
  const [filterCurrency, setFilterCurrency] = useState<'' | Currency>('')
  const [sort, setSort] = useState<SortKey>('created')
  const [order, setOrder] = useState<SortOrder>('desc')
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)

  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busyId, setBusyId] = useState<number | null>(null)
  // Only one row's "…" menu is open at a time.
  const [openMenu, setOpenMenu] = useState<number | null>(null)
  const operation = useRef(false)
  const activeRequest = useRef<AbortController | null>(null)
  // null until the first answer, so the summary's space can be reserved meanwhile.
  const [summary, setSummary] = useState<CurrencySummary[] | null>(null)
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
      params.set('sort', sort)
      params.set('order', order)
      params.set('page', String(page))
      params.set('per_page', String(DEFAULT_PER_PAGE))
      const url = `/api/estimates?${params.toString()}`
      const res = await fetch(url, { signal: controller.signal })
      if (!res.ok) throw new Error('fetch failed')
      const data: Estimate[] = await res.json()
      const header = Number(res.headers.get('X-Total-Count'))
      const count = Number.isFinite(header) && header >= data.length ? header : data.length
      if (controller.signal.aborted) return
      // A delete can empty the last page: step back to the new last page.
      if (data.length === 0 && count > 0 && page > 1) {
        setPage(pageCount(count, DEFAULT_PER_PAGE))
        return
      }
      setEstimates(data)
      setTotal(count)
    } catch {
      if (!controller.signal.aborted)
        setError('list.fetchError')
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }, [filterStatus, filterCurrency, searchText, sort, order, page])

  // Any change to what is shown starts again from page 1.
  const changeStatus = (value: FilterStatus) => { setFilterStatus(value); setPage(1) }
  const changeCurrency = (value: '' | Currency) => { setFilterCurrency(value); setPage(1) }
  const changeSearch = (value: string) => { setSearchText(value); setPage(1) }
  const changeSort = (key: SortKey) => {
    setOrder(key === sort ? (order === 'asc' ? 'desc' : 'asc') : defaultOrder(key))
    setSort(key)
    setPage(1)
  }
  const pages = pageCount(total, DEFAULT_PER_PAGE)
  const from = total === 0 ? 0 : (page - 1) * DEFAULT_PER_PAGE + 1
  const to = Math.min(total, (page - 1) * DEFAULT_PER_PAGE + estimates.length)

  const sortHeader = (key: SortKey, label: MessageKey, align?: 'right') => (
    <th
      key={key}
      aria-sort={sort === key ? (order === 'asc' ? 'ascending' : 'descending') : 'none'}
      style={align ? { textAlign: align } : undefined}
    >
      <button
        type="button"
        className={`sort-button${sort === key ? ' active' : ''}`}
        onClick={() => changeSort(key)}
      >
        {t(label)}
        <span className="sort-icon" aria-hidden="true">
          {sort === key ? (order === 'asc' ? '▲' : '▼') : '↕'}
        </span>
      </button>
    </th>
  )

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
        ...(action === 'status'
          ? { body: JSON.stringify({ status }) }
          : action === 'duplicate'
            ? { body: JSON.stringify({ lang }) }
            : {}),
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
  // A sent estimate near or past its last valid day gets a follow-up hint under its status.
  const today = new Date().toISOString().slice(0, 10)
  const expiryText = (e: Expiry) =>
    e.kind === 'expired'
      ? t('list.expiry.expired', { date: e.until })
      : e.days === 0
        ? t('list.expiry.today')
        : e.days === 1
          ? t('list.expiry.soonOne')
          : t('list.expiry.soonMany', { count: e.days })

  return (
    <main className="page-container">
      <div className="page-header">
        <h1 className="page-title">{t('list.title')}</h1>
        <Link href="/estimates/new" className="btn btn-secondary">
          {t('list.new')}
        </Link>
      </div>

      <section className="hero-card hero-card-demo" aria-labelledby="hero-title">
        <div className="hero-copy">
          <h2 id="hero-title" className="hero-title">{t('list.heroTitle')}</h2>
          <p className="hero-body">{t('list.heroBody')}</p>
          <Link href="/estimates/new" className="btn btn-accent btn-lg hero-cta">
            {t('list.heroCta')}
          </Link>
        </div>
        <HeroDemo />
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
                onClick={() => changeStatus(tab.value)}
              >
                {t(tab.label)}
              </button>
            ))}
          </div>
          <select
            className="currency-filter"
            aria-label={t('list.currency')}
            value={filterCurrency}
            onChange={(e) => changeCurrency(e.target.value as '' | Currency)}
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
            onChange={(e) => changeSearch(e.target.value)}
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
                  {SORTABLE.map((c) => sortHeader(c.key, c.label, c.align))}
                  <th>{t('list.col.status')}</th>
                  {sortHeader('created', 'list.col.created')}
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
                      {(() => {
                        const expiry = expiryOf(inv, today)
                        return expiry ? (
                          <span className={`expiry-hint expiry-${expiry.kind}`}>
                            {expiryText(expiry)}
                          </span>
                        ) : null
                      })()}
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
                        {/* Edit is the row's one visible action; the rest sit in the "…" menu. */}
                        <RowActionsMenu
                          label={t('list.moreActions', { title: inv.title })}
                          open={openMenu === inv.id}
                          onOpenChange={(next) =>
                            setOpenMenu((current) =>
                              next ? inv.id : current === inv.id ? null : current,
                            )
                          }
                          disabled={busyId !== null}
                          actions={[
                            {
                              key: 'duplicate',
                              label: t('action.duplicate'),
                              onSelect: () => void mutate(inv, 'duplicate'),
                            },
                            {
                              key: 'delete',
                              label: t('action.delete'),
                              danger: true,
                              onSelect: () => void mutate(inv, 'delete'),
                            },
                          ]}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!error && total > 0 && (
          <nav className="pager" aria-label={t('list.pagination')}>
            <p className="pager-count" aria-live="polite">
              {t('list.showing', { from, to, total })}
            </p>
            {pages > 1 && (
              <div className="pager-buttons">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={page <= 1 || loading}
                  onClick={() => setPage(page - 1)}
                >
                  {t('list.prev')}
                </button>
                <span className="pager-page">{t('list.pageOf', { page, pages })}</span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={page >= pages || loading}
                  onClick={() => setPage(page + 1)}
                >
                  {t('list.next')}
                </button>
              </div>
            )}
          </nav>
        )}
      </div>
    </main>
  )
}
