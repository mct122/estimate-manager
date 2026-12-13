import { DatabaseSync } from 'node:sqlite'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import { seedSampleData } from './sample-data'

// ============================================================
// Row types (for `as unknown as XxxRow` casting)
// ============================================================

export type InvoiceStatus = 'draft' | 'sent' | 'won' | 'lost'

export type InvoiceRow = {
  id: number
  title: string
  client_name: string
  status: InvoiceStatus
  tax_rate: number
  notes: string | null
  total_amount: number
  created_at: string
  updated_at: string
}

export type ItemRow = {
  id: number
  invoice_id: number
  description: string
  quantity: number
  unit_price: number
  amount: number
}

export type InvoiceWithItems = InvoiceRow & {
  subtotal: number
  tax_amount: number
  items: ItemRow[]
}

// ============================================================
// Lazy-initialized DB singleton
// ============================================================

let _db: DatabaseSync | null = null

/**
 * Returns the singleton DatabaseSync instance.
 * Initialises the DB (DDL + PRAGMA) on first call.
 * Using lazy init avoids DB lock errors at Next.js build time.
 */
export default function getDb(): DatabaseSync {
  if (_db) return _db

  // Ensure the data directory exists. Serverless hosts (Vercel) only allow
  // writes under the OS temp dir, so the demo DB lives there and is reset
  // whenever an instance is recycled.
  const dataDir =
    process.env.DATA_DIR ||
    (process.env.VERCEL
      ? path.join(os.tmpdir(), 'estimate-manager')
      : path.join(process.cwd(), 'data'))
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true })
  }

  const dbPath = path.join(dataDir, 'invoices.db')
  const db = new DatabaseSync(dbPath)
  try {
    db.exec('PRAGMA busy_timeout = 5000;')

    // Performance & integrity PRAGMAs
    db.exec('PRAGMA journal_mode = WAL;')
    db.exec('PRAGMA foreign_keys = ON;')

    // ---- DDL ----
    db.exec(`
    CREATE TABLE IF NOT EXISTS invoices (
      id           INTEGER  PRIMARY KEY AUTOINCREMENT,
      title        TEXT     NOT NULL
                            CHECK(length(title) >= 1 AND length(title) <= 200),
      client_name  TEXT     NOT NULL
                            CHECK(length(client_name) >= 1 AND length(client_name) <= 200),
      status       TEXT     NOT NULL DEFAULT 'draft'
                            CHECK(status IN ('draft', 'sent', 'won', 'lost')),
      tax_rate     REAL     NOT NULL DEFAULT 10
                            CHECK(tax_rate >= 0 AND tax_rate <= 100),
      notes        TEXT,
      total_amount INTEGER  NOT NULL DEFAULT 0
                            CHECK(total_amount >= 0),
      created_at   TEXT     NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
      updated_at   TEXT     NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
    );

    CREATE TABLE IF NOT EXISTS invoice_items (
      id           INTEGER  PRIMARY KEY AUTOINCREMENT,
      invoice_id   INTEGER  NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
      description  TEXT     NOT NULL
                            CHECK(length(description) >= 1 AND length(description) <= 500),
      quantity     INTEGER  NOT NULL DEFAULT 1 CHECK(quantity >= 1),
      unit_price   INTEGER  NOT NULL DEFAULT 0 CHECK(unit_price >= 0),
      amount       INTEGER  NOT NULL DEFAULT 0 CHECK(amount >= 0)
    );

    CREATE INDEX IF NOT EXISTS idx_invoices_status
      ON invoices(status);

    CREATE INDEX IF NOT EXISTS idx_invoices_client_name
      ON invoices(client_name);

    CREATE INDEX IF NOT EXISTS idx_invoice_items_invoice_id
      ON invoice_items(invoice_id);
  `)

    if (process.env.SEED_SAMPLE_DATA === '1' || process.env.VERCEL === '1') {
      seedSampleData(db)
    }

    _db = db
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

// ============================================================
// Shared helper: fetch a single invoice with its items
// Returns null when not found.
// ============================================================

export function getInvoiceWithItems(id: number): InvoiceWithItems | null {
  const db = getDb()

  const invoice = db
    .prepare('SELECT * FROM invoices WHERE id = ?')
    .get(id) as unknown as InvoiceRow | undefined

  if (!invoice) return null

  const items = db
    .prepare('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY id ASC')
    .all(id) as unknown as ItemRow[]

  const subtotal = items.reduce((sum, item) => sum + item.amount, 0)
  const tax_amount = Math.round((subtotal * invoice.tax_rate) / 100)

  return { ...invoice, subtotal, tax_amount, items }
}
