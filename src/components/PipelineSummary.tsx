'use client'

import { useI18n } from '@/components/LanguageProvider'
import type { CurrencySummary } from '@/lib/summary'

/** Keeps only well-formed rows, so a bad response hides the summary instead of breaking the page. */
export function parseSummary(data: unknown): CurrencySummary[] {
  if (!Array.isArray(data)) return []
  return data.filter(
    (row): row is CurrencySummary =>
      !!row &&
      typeof row === 'object' &&
      typeof row.currency === 'string' &&
      typeof row.won_this_month?.amount === 'number' &&
      typeof row.pending?.amount === 'number',
  )
}

export default function PipelineSummary({ rows }: { rows: CurrencySummary[] | null }) {
  const { t, money } = useI18n()
  // While loading, hold the space the cards will take, so the list below does not jump (CLS).
  if (rows === null) return <div className="summary summary-placeholder" aria-hidden="true" />
  if (rows.length === 0) return null

  const count = (n: number) =>
    n === 1 ? t('summary.countOne') : t('summary.countMany', { count: n })

  return (
    <section className="summary" aria-labelledby="summary-title">
      <div className="summary-head">
        <h2 id="summary-title" className="summary-title">{t('summary.title')}</h2>
        <p className="summary-note">{t('summary.note')}</p>
      </div>
      <div className="summary-grid">
        {rows.map((row) => {
          const decided = row.won_count + row.lost_count
          return (
            <article
              key={row.currency}
              className="summary-card"
              aria-label={`${t('summary.title')}: ${t(`currency.${row.currency}`)}`}
            >
              <h3 className="summary-currency">{t(`currency.${row.currency}`)}</h3>
              <dl className="summary-stats">
                <div>
                  <dt>{t('summary.wonThisMonth')}</dt>
                  <dd className="summary-value">{money(row.won_this_month.amount, row.currency)}</dd>
                  <dd className="summary-sub">{count(row.won_this_month.count)}</dd>
                </div>
                <div>
                  <dt>{t('summary.pending')}</dt>
                  <dd className="summary-value">{money(row.pending.amount, row.currency)}</dd>
                  <dd className="summary-sub">{count(row.pending.count)}</dd>
                  {row.pending_expired?.count > 0 && (
                    <dd className="summary-sub summary-expired">
                      {t('summary.pendingExpired', {
                        count: row.pending_expired.count,
                        amount: money(row.pending_expired.amount, row.currency),
                      })}
                    </dd>
                  )}
                  {row.pending_soon?.count > 0 && (
                    <dd className="summary-sub summary-soon">
                      {t('summary.pendingSoon', {
                        count: row.pending_soon.count,
                        amount: money(row.pending_soon.amount, row.currency),
                      })}
                    </dd>
                  )}
                </div>
                <div>
                  <dt>{t('summary.winRate')}</dt>
                  <dd className="summary-value">{row.win_rate === null ? '—' : `${row.win_rate}%`}</dd>
                  <dd className="summary-sub">
                    {decided === 0
                      ? t('summary.noDecided')
                      : t('summary.decided', { won: row.won_count, decided })}
                  </dd>
                </div>
              </dl>
            </article>
          )
        })}
      </div>
    </section>
  )
}
