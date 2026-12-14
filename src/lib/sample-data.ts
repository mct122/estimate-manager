import type { DatabaseSync } from 'node:sqlite'
import type { EstimateStatus } from './db'

// Fictional companies and amounts for the public demo. Not customer data.
// English first (the app opens in English); one Japanese estimate shows that
// both languages live side by side in the same list.
export const SAMPLES: {
  title: string
  client_name: string
  status: EstimateStatus
  notes: string | null
  items: [string, number, number][]
}[] = [
  {
    title: 'Corporate website renewal',
    client_name: 'Harbor Lane Bakery Ltd.',
    status: 'sent',
    notes: 'Launch requested by end of March',
    items: [
      ['Requirements definition (person-days)', 3, 80000],
      ['UI design (person-days)', 5, 60000],
      ['Page production (pages)', 5, 30000],
      ['CMS and content editing (person-days)', 4, 65000],
      ['Maintenance and support (months)', 6, 50000],
    ],
  },
  {
    title: 'Equipment rental management system',
    client_name: 'Maple & Pine Accounting',
    status: 'won',
    notes: null,
    items: [
      ['Frontend development (person-days)', 10, 70000],
      ['Backend and API development (person-days)', 12, 75000],
      ['Data migration (person-days)', 3, 70000],
      ['Testing and QA (person-days)', 4, 60000],
    ],
  },
  {
    title: 'EC site with Stripe checkout',
    client_name: 'Northwind Trading Inc.',
    status: 'draft',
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
    'INSERT INTO estimates (title, client_name, status, tax_rate, notes, total_amount) VALUES (?, ?, ?, 10, ?, ?)',
  )
  const insertItem = db.prepare(
    'INSERT INTO estimate_items (estimate_id, description, quantity, unit_price, amount) VALUES (?, ?, ?, ?, ?)',
  )
  db.exec('BEGIN')
  try {
    for (const sample of SAMPLES) {
      const subtotal = sample.items.reduce((sum, [, q, p]) => sum + q * p, 0)
      const total = subtotal + Math.round(subtotal * 0.1)
      const id = Number(
        insertEstimate.run(sample.title, sample.client_name, sample.status, sample.notes, total).lastInsertRowid,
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
