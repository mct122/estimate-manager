import type { DatabaseSync } from 'node:sqlite'
import type { EstimateStatus } from './db'
import { defaultTaxRate, type Currency } from './currency'

// Fictional companies and amounts for the public demo. Not customer data.
// English first (the app opens in English); one Japanese estimate shows that
// both languages live side by side in the same list.
export const SAMPLES: {
  title: string
  client_name: string
  status: EstimateStatus
  currency: Currency
  notes: string | null
  items: [string, number, number][]
}[] = [
  {
    title: 'Corporate website renewal',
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
    client_name: 'Maple & Pine Accounting',
    status: 'won',
    currency: 'CAD',
    notes: null,
    items: [
      ['Frontend development (person-days)', 10, 800],
      ['Backend and API development (person-days)', 12, 850],
      ['Data migration (person-days)', 3, 800],
      ['Testing and QA (person-days)', 4, 700],
    ],
  },
  {
    title: 'EC site with Stripe checkout',
    client_name: 'Northwind Trading Inc.',
    status: 'draft',
    currency: 'JPY',
    notes: 'Prices in JPY, tax excluded per line',
    items: [
      ['UI design (person-days)', 4, 60000],
      ['Payment integration (person-days)', 5, 80000],
      ['Admin dashboard (person-days)', 6, 70000],
    ],
  },
  {
    title: 'Recruiting landing page',
    client_name: 'Polaris Logistics Co.',
    status: 'lost',
    currency: 'JPY',
    notes: 'Client chose another vendor',
    items: [
      ['UI design (person-days)', 3, 60000],
      ['Page production (pages)', 1, 30000],
    ],
  },
  {
    title: '採用サイトの多言語化',
    client_name: '株式会社ミナトベーカリー',
    status: 'draft',
    currency: 'JPY',
    notes: '日本語・英語の2言語',
    items: [
      ['翻訳・ローカライズ（ページ）', 6, 25000],
      ['ページ制作（ページ）', 6, 30000],
    ],
  },
]

/** Insert demo estimates once, only into an empty database. */
export function seedSampleData(db: DatabaseSync): number {
  const row = db.prepare('SELECT COUNT(*) AS n FROM estimates').get() as { n: number }
  if (row.n > 0) return 0

  const insertEstimate = db.prepare(
    'INSERT INTO estimates (title, client_name, status, currency, tax_rate, notes, total_amount) VALUES (?, ?, ?, ?, ?, ?, ?)',
  )
  const insertItem = db.prepare(
    'INSERT INTO estimate_items (estimate_id, description, quantity, unit_price, amount) VALUES (?, ?, ?, ?, ?)',
  )
  db.exec('BEGIN')
  try {
    for (const sample of SAMPLES) {
      const subtotal = sample.items.reduce((sum, [, q, p]) => sum + q * p, 0)
      const taxRate = defaultTaxRate(sample.currency)
      const total = subtotal + Math.round((subtotal * taxRate) / 100)
      const id = Number(
        insertEstimate.run(sample.title, sample.client_name, sample.status, sample.currency, taxRate, sample.notes, total)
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
