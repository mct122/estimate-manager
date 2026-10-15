import { parseInvoiceId, duplicateTitle } from '@/lib/invoice-validation'
import { NextRequest, NextResponse } from 'next/server'
import getDb, { getInvoiceWithItems, ItemRow } from '@/lib/db'

type RouteContext = {
  params: Promise<{ id: string }>
}

// ============================================================
// POST /api/invoices/[id]/duplicate — 見積書複製
// ============================================================

export async function POST(_request: NextRequest, context: RouteContext) {
  try {
    const db = getDb()
    const { id: idStr } = await context.params
    const id = parseInvoiceId(idStr)

    if (id === null) {
      return NextResponse.json(
        { error: '見積書が見つかりません' },
        { status: 404 },
      )
    }

    // 複製元の存在確認
    const source = getInvoiceWithItems(id)
    if (!source) {
      return NextResponse.json(
        { error: '見積書が見つかりません' },
        { status: 404 },
      )
    }

    const now = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
    const newTitle = duplicateTitle(source.title)

    // トランザクション: invoices 挿入 → invoice_items 全件コピー
    db.exec('BEGIN')
    try {
      // 新しいヘッダーを挿入（status は draft にリセット、created_at / updated_at を現在時刻）
      const insertInvoice = db.prepare(
        `INSERT INTO invoices
           (title, client_name, status, tax_rate, notes, total_amount, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      const result = insertInvoice.run(
        newTitle,
        source.client_name,
        'draft',
        source.tax_rate,
        source.notes ?? null,
        source.total_amount,
        now,
        now,
      )
      const newInvoiceId = Number(result.lastInsertRowid)

      // 複製元の明細を全件コピー（新しい invoice_id に紐付け）
      const sourceItems = db
        .prepare(
          'SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY id ASC',
        )
        .all(id) as unknown as ItemRow[]

      const insertItem = db.prepare(
        'INSERT INTO invoice_items (invoice_id, description, quantity, unit_price, amount) VALUES (?, ?, ?, ?, ?)',
      )
      for (const item of sourceItems) {
        insertItem.run(
          newInvoiceId,
          item.description,
          item.quantity,
          item.unit_price,
          item.amount,
        )
      }

      db.exec('COMMIT')

      const duplicated = getInvoiceWithItems(newInvoiceId)
      return NextResponse.json(duplicated, { status: 201 })
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  } catch (error) {
    console.error('[POST /api/invoices/[id]/duplicate]', error)
    return NextResponse.json(
      { error: 'Internal Server Error' },
      { status: 500 },
    )
  }
}
