import type { DatabaseSync } from 'node:sqlite'
import { isCurrency, type Currency } from './currency'
import { EXPIRY_SOON_DAYS } from './estimate-terms'

/** Currencies are never added together, so each one gets its own summary. */
export type CurrencySummary = {
  currency: Currency
  /** Calendar month the "won" figures cover, UTC, as YYYY-MM. */
  month: string
  won_this_month: { amount: number; count: number }
  /** Estimates sent to the client and still waiting for an answer. */
  pending: { amount: number; count: number }
  /**
   * The part of `pending` already past its last valid day (same rule as the
   * list's "Expired" hint): the client can no longer accept those prices as sent.
   */
  pending_expired: { amount: number; count: number }
  /**
   * The part of `pending` whose last valid day is today or within the next
   * EXPIRY_SOON_DAYS days (the list's "Expires in N days" hint): worth a nudge
   * to the client before the prices lapse.
   */
  pending_soon: { amount: number; count: number }
  won_count: number
  lost_count: number
  /** won / (won + lost) as a whole percent; null until something is decided. */
  win_rate: number | null
}

// CAD first: the demo is aimed at Canadian clients.
const ORDER: Currency[] = ['CAD', 'JPY']

type Row = {
  currency: string
  won_month_amount: number | null
  won_month_count: number
  pending_amount: number | null
  pending_count: number
  expired_amount: number | null
  expired_count: number
  soon_amount: number | null
  soon_count: number
  won_count: number
  lost_count: number
}

export function monthKey(now: Date): string {
  return now.toISOString().slice(0, 7)
}

export function winRate(won: number, lost: number): number | null {
  const decided = won + lost
  return decided === 0 ? null : Math.round((won / decided) * 100)
}

export function pipelineSummary(
  db: DatabaseSync,
  options: { currency?: Currency; now?: Date } = {},
): CurrencySummary[] {
  const now = options.now ?? new Date()
  const month = monthKey(now)
  const today = now.toISOString().slice(0, 10)
  // Last valid day = issue date (UTC date of created_at) + valid_days, as in validUntil().
  const lastDay = `date(substr(created_at, 1, 10), '+' || valid_days || ' days')`
  const expired = `status = 'sent' AND ${lastDay} < ?`
  const soon = `status = 'sent' AND ${lastDay} BETWEEN ? AND date(?, '+${EXPIRY_SOON_DAYS} days')`
  const rows = db
    .prepare(
      `SELECT currency,
         SUM(CASE WHEN status = 'won' AND substr(won_at, 1, 7) = ? THEN total_amount END) AS won_month_amount,
         COUNT(CASE WHEN status = 'won' AND substr(won_at, 1, 7) = ? THEN 1 END) AS won_month_count,
         SUM(CASE WHEN status = 'sent' THEN total_amount END) AS pending_amount,
         COUNT(CASE WHEN status = 'sent' THEN 1 END) AS pending_count,
         SUM(CASE WHEN ${expired} THEN total_amount END) AS expired_amount,
         COUNT(CASE WHEN ${expired} THEN 1 END) AS expired_count,
         SUM(CASE WHEN ${soon} THEN total_amount END) AS soon_amount,
         COUNT(CASE WHEN ${soon} THEN 1 END) AS soon_count,
         COUNT(CASE WHEN status = 'won' THEN 1 END) AS won_count,
         COUNT(CASE WHEN status = 'lost' THEN 1 END) AS lost_count
       FROM estimates
       ${options.currency ? 'WHERE currency = ?' : ''}
       GROUP BY currency`,
    )
    .all(...[month, month, today, today, today, today, today, today, ...(options.currency ? [options.currency] : [])]) as unknown as Row[]

  return rows
    .filter((r) => isCurrency(r.currency))
    .map((r) => ({
      currency: r.currency as Currency,
      month,
      won_this_month: { amount: r.won_month_amount ?? 0, count: r.won_month_count },
      pending: { amount: r.pending_amount ?? 0, count: r.pending_count },
      pending_expired: { amount: r.expired_amount ?? 0, count: r.expired_count },
      pending_soon: { amount: r.soon_amount ?? 0, count: r.soon_count },
      won_count: r.won_count,
      lost_count: r.lost_count,
      win_rate: winRate(r.won_count, r.lost_count),
    }))
    .sort((a, b) => ORDER.indexOf(a.currency) - ORDER.indexOf(b.currency))
}
