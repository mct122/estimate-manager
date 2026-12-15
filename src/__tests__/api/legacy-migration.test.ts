if (process.env.ISOLATED_TEST_RUN !== '1') throw new Error('Use npm test: original data must never be opened');
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { moveLegacyDbFile, renameLegacyTables } from '../../lib/db';

// Databases created before the invoice -> estimate rename must keep their data.
function legacyDb(file: string) {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE invoices (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, client_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft', tax_rate REAL NOT NULL DEFAULT 10, notes TEXT,
      total_amount INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT '');
    CREATE TABLE invoice_items (id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
      description TEXT NOT NULL, quantity INTEGER NOT NULL, unit_price INTEGER NOT NULL, amount INTEGER NOT NULL);
    CREATE INDEX idx_invoices_status ON invoices(status);
    CREATE INDEX idx_invoice_items_invoice_id ON invoice_items(invoice_id);
    INSERT INTO invoices (title, client_name, total_amount) VALUES ('Old estimate', 'Old client', 11000);
    INSERT INTO invoice_items (invoice_id, description, quantity, unit_price, amount) VALUES (1, 'Old row', 1, 10000, 10000);
  `);
  return db;
}

describe('Legacy invoice naming migration', () => {
  it('renames tables and the foreign key column, keeping rows and cascade', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'em-legacy-'));
    const db = legacyDb(path.join(dir, 'x.db'));
    renameLegacyTables(db);
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map((r) => (r as { name: string }).name);
    assert.ok(tables.includes('estimates') && tables.includes('estimate_items'));
    assert.ok(!tables.includes('invoices') && !tables.includes('invoice_items'));
    assert.deepEqual({ ...db.prepare('SELECT estimate_id, description FROM estimate_items').get() }, { estimate_id: 1, description: 'Old row' });
    db.exec('DELETE FROM estimates WHERE id = 1');
    assert.deepEqual({ ...db.prepare('SELECT count(*) n FROM estimate_items').get() }, { n: 0 });
    renameLegacyTables(db); // running again is a no-op
    db.close();
  });
  it('moves invoices.db to estimates.db only when the new file does not exist', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'em-legacy-'));
    fs.writeFileSync(path.join(dir, 'invoices.db'), 'old');
    fs.writeFileSync(path.join(dir, 'invoices.db-wal'), 'wal');
    moveLegacyDbFile(dir, path.join(dir, 'estimates.db'));
    assert.equal(fs.readFileSync(path.join(dir, 'estimates.db'), 'utf8'), 'old');
    assert.equal(fs.readFileSync(path.join(dir, 'estimates.db-wal'), 'utf8'), 'wal');
    assert.ok(!fs.existsSync(path.join(dir, 'invoices.db')));
    fs.writeFileSync(path.join(dir, 'invoices.db'), 'stale');
    moveLegacyDbFile(dir, path.join(dir, 'estimates.db'));
    assert.equal(fs.readFileSync(path.join(dir, 'estimates.db'), 'utf8'), 'old');
  });
});

describe('Legacy /api/invoices alias', () => {
  it('rewrites every old API path to the estimates handlers and marks it deprecated', async () => {
    const { default: config, LEGACY_API_REWRITES } = await import('../../next.config');
    const rewrites = await config.rewrites!();
    assert.ok(!Array.isArray(rewrites));
    assert.deepEqual(rewrites.afterFiles, LEGACY_API_REWRITES);
    assert.deepEqual(LEGACY_API_REWRITES, [
      { source: '/api/invoices', destination: '/api/estimates' },
      { source: '/api/invoices/:path*', destination: '/api/estimates/:path*' },
    ]);
    const headers = await config.headers!();
    for (const source of ['/api/invoices', '/api/invoices/:path*']) {
      const rule = headers.find((h) => h.source === source)!;
      assert.ok(rule.headers.some((h) => h.key === 'Deprecation' && h.value === 'true'), source);
    }
    const redirects = await config.redirects!();
    assert.deepEqual(redirects, [{ source: '/invoices/:path*', destination: '/estimates/:path*', permanent: true }]);
  });
});
