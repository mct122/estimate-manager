import { DatabaseSync } from 'node:sqlite'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import { seedSampleData } from './sample-data'

// ============================================================
// Row types (for `as unknown as XxxRow` casting)
// ============================================================

export type EstimateStatus = 'draft' | 'sent' | 'won' | 'lost'

import { taxLines, type Currency } from './currency'
import { PAYMENT_TERMS, validUntil, type PaymentTerms } from './estimate-terms'
export type { Currency } from './currency'
export type { PaymentTerms } from './estimate-terms'

export type EstimateRow = {
  id: number
  title: string
  client_name: string
  status: EstimateStatus
  currency: Currency
  tax_rate: number
  /** Provincial sales tax (BC PST), 0 when not charged. */
  pst_rate: number
  notes: string | null
  /** Days the estimate stays valid after its issue date (1-365). */
  valid_days: number
  payment_terms: PaymentTerms
  total_amount: number
  created_at: string
  updated_at: string
  /** When the status last became "won" (UTC ISO). Null unless won. */
  won_at: string | null
}

export type ItemRow = {
  id: number
  estimate_id: number
  description: string
  quantity: number
  unit_price: number
  amount: number
  /** Request phrases an AI-drafted row was based on, one per line; null when typed by hand. */
  source: string | null
}

export type EstimateWithItems = EstimateRow & {
  subtotal: number
  tax_amount: number
  pst_amount: number
  /** Issue date + valid_days, "YYYY-MM-DD". */
  valid_until: string
  items: ItemRow[]
}

// ============================================================
// Lazy-initialized DB singleton
// ============================================================

let _db: DatabaseSync | null = null

// ============================================================
// Migration from the earlier "invoice" naming (before 2026-12-14).
// Existing local data keeps working: the file and tables are renamed once.
// ============================================================

const LEGACY_DB_FILE = 'invoices.db'

/** Renames data/invoices.db (and its WAL/SHM files) to estimates.db if only the old file exists. */
export function moveLegacyDbFile(dataDir: string, dbPath: string): void {
  const legacy = path.join(dataDir, LEGACY_DB_FILE)
  if (fs.existsSync(dbPath) || !fs.existsSync(legacy)) return
  for (const suffix of ['', '-wal', '-shm']) {
    if (fs.existsSync(legacy + suffix)) fs.renameSync(legacy + suffix, dbPath + suffix)
  }
}

/** Renames the old invoices / invoice_items tables in one transaction. */
export function renameLegacyTables(db: DatabaseSync): void {
  const has = (name: string) =>
    db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) !== undefined
  if (!has('invoices') || has('estimates')) return
  db.exec('BEGIN')
  try {
    db.exec(`
      DROP INDEX IF EXISTS idx_invoices_status;
      DROP INDEX IF EXISTS idx_invoices_client_name;
      DROP INDEX IF EXISTS idx_invoice_items_invoice_id;
      ALTER TABLE invoices RENAME TO estimates;
      ALTER TABLE invoice_items RENAME TO estimate_items;
      ALTER TABLE estimate_items RENAME COLUMN invoice_id TO estimate_id;
    `)
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

/** Adds the currency column to databases created before CAD support (2026-12-14). */
export function addCurrencyColumn(db: DatabaseSync): void {
  const columns = db.prepare('PRAGMA table_info(estimates)').all() as { name: string }[]
  if (columns.length === 0 || columns.some((c) => c.name === 'currency')) return
  db.exec(
    "ALTER TABLE estimates ADD COLUMN currency TEXT NOT NULL DEFAULT 'JPY' CHECK(currency IN ('JPY', 'CAD'))",
  )
}

/** Adds the PST column (second tax line) to databases created before it existed. */
export function addPstColumn(db: DatabaseSync): void {
  const columns = db.prepare('PRAGMA table_info(estimates)').all() as { name: string }[]
  if (columns.length === 0 || columns.some((c) => c.name === 'pst_rate')) return
  db.exec(
    'ALTER TABLE estimates ADD COLUMN pst_rate REAL NOT NULL DEFAULT 0 CHECK(pst_rate >= 0 AND pst_rate <= 100)',
  )
}

/**
 * Adds won_at (when an estimate was won) to older databases. Estimates that
 * are already won get their last update time, the best record we have.
 */
export function addWonAtColumn(db: DatabaseSync): void {
  const columns = db.prepare('PRAGMA table_info(estimates)').all() as { name: string }[]
  if (columns.length === 0 || columns.some((c) => c.name === 'won_at')) return
  db.exec('ALTER TABLE estimates ADD COLUMN won_at TEXT')
  db.exec("UPDATE estimates SET won_at = updated_at WHERE status = 'won'")
}

const TERMS_SQL = PAYMENT_TERMS.map((t) => `'${t}'`).join(', ')

/**
 * Adds the validity period and payment terms (printed on the estimate) to
 * older databases. Existing JPY estimates get the usual Japanese terms.
 */
export function addTermsColumns(db: DatabaseSync): void {
  const columns = db.prepare('PRAGMA table_info(estimates)').all() as { name: string }[]
  if (columns.length === 0) return
  if (!columns.some((c) => c.name === 'valid_days')) {
    db.exec(
      'ALTER TABLE estimates ADD COLUMN valid_days INTEGER NOT NULL DEFAULT 30 CHECK(valid_days >= 1 AND valid_days <= 365)',
    )
  }
  if (!columns.some((c) => c.name === 'payment_terms')) {
    db.exec(
      `ALTER TABLE estimates ADD COLUMN payment_terms TEXT NOT NULL DEFAULT 'net30' CHECK(payment_terms IN (${TERMS_SQL}))`,
    )
    db.exec("UPDATE estimates SET payment_terms = 'month_end_next' WHERE currency = 'JPY'")
  }
}

/**
 * Adds the request phrases each AI-drafted line item was based on, so the
 * reason a row was drafted (or flagged) is still there after it is saved.
 */
export function addItemSourceColumn(db: DatabaseSync): void {
  const columns = db.prepare('PRAGMA table_info(estimate_items)').all() as { name: string }[]
  if (columns.length === 0) return
  if (!columns.some((c) => c.name === 'source')) {
    db.exec('ALTER TABLE estimate_items ADD COLUMN source TEXT')
  }
}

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

  const dbPath = path.join(dataDir, 'estimates.db')
  moveLegacyDbFile(dataDir, dbPath)
  const db = new DatabaseSync(dbPath)
  try {
    db.exec('PRAGMA busy_timeout = 5000;')

    // Performance & integrity PRAGMAs
    db.exec('PRAGMA journal_mode = WAL;')
    db.exec('PRAGMA foreign_keys = ON;')

    renameLegacyTables(db)

    // ---- DDL ----
    db.exec(`
    CREATE TABLE IF NOT EXISTS estimates (
      id           INTEGER  PRIMARY KEY AUTOINCREMENT,
      title        TEXT     NOT NULL
                            CHECK(length(title) >= 1 AND length(title) <= 200),
      client_name  TEXT     NOT NULL
                            CHECK(length(client_name) >= 1 AND length(client_name) <= 200),
      status       TEXT     NOT NULL DEFAULT 'draft'
                            CHECK(status IN ('draft', 'sent', 'won', 'lost')),
      currency     TEXT     NOT NULL DEFAULT 'JPY'
                            CHECK(currency IN ('JPY', 'CAD')),
      tax_rate     REAL     NOT NULL DEFAULT 10
                            CHECK(tax_rate >= 0 AND tax_rate <= 100),
      pst_rate     REAL     NOT NULL DEFAULT 0
                            CHECK(pst_rate >= 0 AND pst_rate <= 100),
      notes        TEXT,
      valid_days   INTEGER  NOT NULL DEFAULT 30
                            CHECK(valid_days >= 1 AND valid_days <= 365),
      payment_terms TEXT    NOT NULL DEFAULT 'net30'
                            CHECK(payment_terms IN (${TERMS_SQL})),
      total_amount INTEGER  NOT NULL DEFAULT 0
                            CHECK(total_amount >= 0),
      created_at   TEXT     NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
      updated_at   TEXT     NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
      won_at       TEXT
    );

    CREATE TABLE IF NOT EXISTS estimate_items (
      id           INTEGER  PRIMARY KEY AUTOINCREMENT,
      estimate_id   INTEGER  NOT NULL REFERENCES estimates(id) ON DELETE CASCADE,
      description  TEXT     NOT NULL
                            CHECK(length(description) >= 1 AND length(description) <= 500),
      quantity     INTEGER  NOT NULL DEFAULT 1 CHECK(quantity >= 1),
      unit_price   INTEGER  NOT NULL DEFAULT 0 CHECK(unit_price >= 0),
      amount       INTEGER  NOT NULL DEFAULT 0 CHECK(amount >= 0),
      source       TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_estimates_status
      ON estimates(status);

    CREATE INDEX IF NOT EXISTS idx_estimates_client_name
      ON estimates(client_name);

    CREATE INDEX IF NOT EXISTS idx_estimate_items_estimate_id
      ON estimate_items(estimate_id);

    CREATE INDEX IF NOT EXISTS idx_estimates_created_at
      ON estimates(created_at, id);
  `)
    addCurrencyColumn(db)
    addPstColumn(db)
    addWonAtColumn(db)
    addTermsColumns(db)
    addItemSourceColumn(db)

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
// Shared helper: fetch a single estimate with its items
// Returns null when not found.
// ============================================================

export function getEstimateWithItems(id: number): EstimateWithItems | null {
  const db = getDb()

  const estimate = db
    .prepare('SELECT * FROM estimates WHERE id = ?')
    .get(id) as unknown as EstimateRow | undefined

  if (!estimate) return null

  const items = db
    .prepare('SELECT * FROM estimate_items WHERE estimate_id = ? ORDER BY id ASC')
    .all(id) as unknown as ItemRow[]

  const subtotal = items.reduce((sum, item) => sum + item.amount, 0)
  const { tax_amount, pst_amount } = taxLines(subtotal, estimate.tax_rate, estimate.pst_rate ?? 0)

  const valid_until = validUntil(estimate.created_at, estimate.valid_days)

  return { ...estimate, subtotal, tax_amount, pst_amount, valid_until, items }
}
