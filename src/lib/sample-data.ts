import type { DatabaseSync } from 'node:sqlite'
import type { EstimateStatus } from './db'
import { BC_PST_RATE, defaultTaxRate, taxLines, type Currency } from './currency'
import { DEFAULT_VALID_DAYS, defaultPaymentTerms } from './estimate-terms'

// Fictional companies and amounts for the public demo. Not customer data.
// English first (the app opens in English); one Japanese estimate shows that
// both languages live side by side in the same list.
export const SAMPLES: {
  title: string
  client_name: string
  status: EstimateStatus
  currency: Currency
  /** BC PST on this estimate (goods / prewritten software), 0 if none. */
  pst?: number
  /** How many days ago the estimate was written, so the list shows a realistic spread of dates. */
  createdDaysAgo: number
  /** For won samples: how many days ago the deal was won (0 = today). */
  wonDaysAgo?: number
  notes: string | null
  items: [string, number, number][]
}[] = [
  {
    title: 'Corporate website renewal',
    createdDaysAgo: 6,
    client_name: 'Harbor Lane Bakery Ltd.',
    status: 'sent',
    currency: 'CAD',
    notes: 'Launch requested by end of March. Prices in CAD, GST 5%',
    items: [
      ['Requirements definition (person-days)', 3, 900],
      ['UI design (person-days)', 5, 750],
      ['Page production (pages)', 5, 400],
      ['CMS and content editing (person-days)', 4, 750],
      ['Maintenance and support (months)', 6, 500],
    ],
  },
  {
    title: 'Equipment rental management system',
    createdDaysAgo: 12,
    client_name: 'Maple & Pine Accounting',
    status: 'won',
    currency: 'CAD',
    pst: BC_PST_RATE,
    notes: 'PST 7% because the quote includes prewritten software licences',
    items: [
      ['Prewritten scheduling software licences (seats)', 10, 120],
      ['Frontend development (person-days)', 10, 800],
      ['Backend and API development (person-days)', 12, 850],
      ['Data migration (person-days)', 3, 800],
      ['Testing and QA (person-days)', 4, 700],
    ],
  },
  {
    title: 'E-commerce site with Stripe checkout',
    createdDaysAgo: 2,
    client_name: 'Northwind Trading Inc.',
    status: 'draft',
    currency: 'CAD',
    notes: 'Prices in CAD, GST 5%. Stripe fees are billed to the client directly',
    items: [
      ['UI design (person-days)', 4, 750],
      ['Payment integration (person-days)', 5, 850],
      ['Admin dashboard (person-days)', 6, 800],
    ],
  },
  {
    title: 'Recruiting landing page',
    createdDaysAgo: 19,
    client_name: 'Polaris Logistics Co.',
    status: 'lost',
    currency: 'JPY',
    notes: 'Client chose another vendor',
    items: [
      ['UI design (person-days)', 3, 60000],
      ['Page production (pages)', 4, 30000],
      ['Copywriting and photo selection (lump sum)', 1, 80000],
    ],
  },
  {
    title: '採用サイトの多言語化',
    createdDaysAgo: 1,
    client_name: '株式会社ミナトベーカリー',
    status: 'draft',
    currency: 'JPY',
    notes: '日本語・英語の2言語',
    items: [
      ['翻訳・ローカライズ（ページ）', 6, 25000],
      ['ページ制作（ページ）', 6, 30000],
    ],
  },
  {
    title: 'Online booking for a physio clinic',
    createdDaysAgo: 47,
    client_name: 'Kitsilano Physio Clinic',
    status: 'won',
    currency: 'CAD',
    // Won last month: counts toward the win rate, not "won this month".
    wonDaysAgo: 40,
    notes: 'Prices in CAD, GST 5%',
    items: [
      ['Booking flow design (person-days)', 3, 750],
      ['Calendar integration (person-days)', 4, 850],
      ['Testing and QA (person-days)', 2, 700],
    ],
  },
  {
    title: 'Loyalty app prototype',
    createdDaysAgo: 26,
    client_name: 'Granville Fitness Studio',
    status: 'lost',
    currency: 'CAD',
    notes: 'Client paused the project',
    items: [
      ['Prototype design (person-days)', 4, 750],
      ['Clickable prototype (person-days)', 3, 800],
    ],
  },
  {
    title: 'Inventory dashboard upgrade',
    createdDaysAgo: 9,
    client_name: 'Sakura Foods Co.',
    status: 'won',
    currency: 'JPY',
    notes: 'Prices in JPY, consumption tax 10%',
    items: [
      ['Dashboard redesign (person-days)', 4, 70000],
      ['CSV import (person-days)', 3, 70000],
    ],
  },
]

const DAY_MS = 24 * 60 * 60 * 1000
const iso = (time: number) => new Date(time).toISOString().replace(/\.\d{3}Z$/, 'Z')

/** Insert demo estimates once, only into an empty database. */
export function seedSampleData(db: DatabaseSync): number {
  const row = db.prepare('SELECT COUNT(*) AS n FROM estimates').get() as { n: number }
  if (row.n > 0) return 0

  const insertEstimate = db.prepare(
    'INSERT INTO estimates (title, client_name, status, currency, tax_rate, pst_rate, notes, valid_days, payment_terms, total_amount, created_at, updated_at, won_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  )
  const now = Date.now()
  const insertItem = db.prepare(
    'INSERT INTO estimate_items (estimate_id, description, quantity, unit_price, amount) VALUES (?, ?, ?, ?, ?)',
  )
  db.exec('BEGIN')
  try {
    for (const sample of SAMPLES) {
      const subtotal = sample.items.reduce((sum, [, q, p]) => sum + q * p, 0)
      const taxRate = defaultTaxRate(sample.currency)
      const pst = sample.pst ?? 0
      const total = taxLines(subtotal, taxRate, pst).total_amount
      const daysAgo = sample.wonDaysAgo ?? 0
      // Never created after it was won, so the dates stay in order.
      const created = iso(now - Math.max(sample.createdDaysAgo, daysAgo) * DAY_MS)
      const wonAt = sample.status === 'won' ? iso(now - daysAgo * DAY_MS) : null
      const id = Number(
        insertEstimate.run(sample.title, sample.client_name, sample.status, sample.currency, taxRate, pst, sample.notes, DEFAULT_VALID_DAYS, defaultPaymentTerms(sample.currency), total, created, wonAt ?? created, wonAt)
          .lastInsertRowid,
      )
      for (const [description, quantity, unitPrice] of sample.items) {
        insertItem.run(id, description, quantity, unitPrice, quantity * unitPrice)
      }
    }
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
  return SAMPLES.length
}
