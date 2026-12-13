import type { DatabaseSync } from 'node:sqlite'
import type { InvoiceStatus } from './db'

// Fictional companies and amounts for the public demo. Not customer data.
const SAMPLES: {
  title: string
  client_name: string
  status: InvoiceStatus
  notes: string | null
  items: [string, number, number][]
}[] = [
  {
    title: 'コーポレートサイトリニューアル',
    client_name: '株式会社ミナトベーカリー',
    status: 'sent',
    notes: '公開希望: 3月末',
    items: [
      ['要件定義（人日）', 3, 80000],
      ['UIデザイン（人日）', 5, 60000],
      ['ページ制作（ページ）', 5, 30000],
      ['CMS構築・更新機能（人日）', 4, 65000],
      ['保守・運用（月）', 6, 50000],
    ],
  },
  {
    title: '備品貸出管理システム開発',
    client_name: 'さくら総合事務所',
    status: 'won',
    notes: null,
    items: [
      ['フロントエンド開発（人日）', 10, 70000],
      ['バックエンド・API開発（人日）', 12, 75000],
      ['データ移行（人日）', 3, 70000],
      ['テスト・品質保証（人日）', 4, 60000],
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
    title: '採用LP制作',
    client_name: '北斗ロジスティクス株式会社',
    status: 'lost',
    notes: '他社に決定',
    items: [
      ['UIデザイン（人日）', 3, 60000],
      ['ページ制作（ページ）', 1, 30000],
    ],
  },
]

/** Insert demo invoices once, only into an empty database. */
export function seedSampleData(db: DatabaseSync): number {
  const row = db.prepare('SELECT COUNT(*) AS n FROM invoices').get() as { n: number }
  if (row.n > 0) return 0

  const insertInvoice = db.prepare(
    'INSERT INTO invoices (title, client_name, status, tax_rate, notes, total_amount) VALUES (?, ?, ?, 10, ?, ?)',
  )
  const insertItem = db.prepare(
    'INSERT INTO invoice_items (invoice_id, description, quantity, unit_price, amount) VALUES (?, ?, ?, ?, ?)',
  )
  db.exec('BEGIN')
  try {
    for (const sample of SAMPLES) {
      const subtotal = sample.items.reduce((sum, [, q, p]) => sum + q * p, 0)
      const total = subtotal + Math.round(subtotal * 0.1)
      const id = Number(
        insertInvoice.run(sample.title, sample.client_name, sample.status, sample.notes, total).lastInsertRowid,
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
