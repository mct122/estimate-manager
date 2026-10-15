import { validateBody, parseInvoiceId } from '@/lib/invoice-validation'
import { NextRequest, NextResponse } from 'next/server'
import getDb, { getInvoiceWithItems, InvoiceStatus } from '@/lib/db'

type RouteContext = {
  params: Promise<{ id: string }>
}

const VALID_STATUSES: InvoiceStatus[] = ['draft', 'sent', 'won', 'lost']

// ============================================================
// Shared validation helper (same logic as route.ts)
// ============================================================

// ============================================================
// GET /api/invoices/[id] — 見積書詳細取得
// ============================================================

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const { id: idStr } = await context.params
    const id = parseInvoiceId(idStr)

    if (id === null) {
      return NextResponse.json(
        { error: '見積書が見つかりません' },
        { status: 404 },
      )
    }

    const invoice = getInvoiceWithItems(id)
    if (!invoice) {
      return NextResponse.json(
        { error: '見積書が見つかりません' },
        { status: 404 },
      )
    }

    return NextResponse.json(invoice)
  } catch (error) {
    console.error('[GET /api/invoices/[id]]', error)
    return NextResponse.json(
      { error: 'Internal Server Error' },
      { status: 500 },
    )
  }
}

// ============================================================
// PUT /api/invoices/[id] — 見積書全体更新
// ============================================================

export async function PUT(request: NextRequest, context: RouteContext) {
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

    // 存在確認
    const existing = getInvoiceWithItems(id)
    if (!existing) {
      return NextResponse.json(
        { error: '見積書が見つかりません' },
        { status: 404 },
      )
    }

    let rawBody: unknown
    try {
      rawBody = await request.json()
    } catch {
      return NextResponse.json(
        { error: 'リクエストボディのJSONが不正です' },
        { status: 400 },
      )
    }

    const validated = validateBody(rawBody)
    if ('error' in validated) {
      return NextResponse.json({ error: validated.error }, { status: 400 })
    }

    const { title, client_name, tax_rate, notes, items } = validated.data

    // 金額再計算
    const itemsWithAmounts = items.map((item) => ({
      ...item,
      amount: Math.round(item.quantity * item.unit_price),
    }))
    const subtotal = itemsWithAmounts.reduce(
      (sum, item) => sum + item.amount,
      0,
    )
    const tax_amount = Math.round((subtotal * tax_rate) / 100)
    const total_amount = subtotal + tax_amount
    const now = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')

    // トランザクション: 既存明細を全削除 → 再挿入 → invoicesを更新
    db.exec('BEGIN')
    try {
      // 明細を全削除（CASCADE ではなく明示的に削除）
      db.prepare('DELETE FROM invoice_items WHERE invoice_id = ?').run(id)

      // 新しい明細を挿入
      const insertItem = db.prepare(
        'INSERT INTO invoice_items (invoice_id, description, quantity, unit_price, amount) VALUES (?, ?, ?, ?, ?)',
      )
      for (const item of itemsWithAmounts) {
        insertItem.run(
          id,
          item.description,
          item.quantity,
          item.unit_price,
          item.amount,
        )
      }

      // invoices を更新（status は変更不可 — PATCH /status を使うこと）
      db.prepare(
        'UPDATE invoices SET title = ?, client_name = ?, tax_rate = ?, notes = ?, total_amount = ?, updated_at = ? WHERE id = ?',
      ).run(title, client_name, tax_rate, notes ?? null, total_amount, now, id)

      db.exec('COMMIT')

      const updated = getInvoiceWithItems(id)
      return NextResponse.json(updated)
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  } catch (error) {
    console.error('[PUT /api/invoices/[id]]', error)
    return NextResponse.json(
      { error: 'Internal Server Error' },
      { status: 500 },
    )
  }
}

// ============================================================
// DELETE /api/invoices/[id] — 見積書削除（CASCADE）
// ============================================================

export async function DELETE(_request: NextRequest, context: RouteContext) {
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

    // 存在確認
    const existing = getInvoiceWithItems(id)
    if (!existing) {
      return NextResponse.json(
        { error: '見積書が見つかりません' },
        { status: 404 },
      )
    }

    // 削除（ON DELETE CASCADE で invoice_items も自動削除）
    db.prepare('DELETE FROM invoices WHERE id = ?').run(id)

    return NextResponse.json({ message: 'deleted' })
  } catch (error) {
    console.error('[DELETE /api/invoices/[id]]', error)
    return NextResponse.json(
      { error: 'Internal Server Error' },
      { status: 500 },
    )
  }
}

// suppress unused import warning
void VALID_STATUSES
