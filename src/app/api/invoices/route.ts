import { validateBody } from '@/lib/invoice-validation'
import { NextRequest, NextResponse } from 'next/server'
import getDb, { getInvoiceWithItems, InvoiceRow, InvoiceStatus } from '@/lib/db'

const VALID_STATUSES: InvoiceStatus[] = ['draft', 'sent', 'won', 'lost']

// ============================================================
// Shared validation helper for POST / PUT request bodies
// ============================================================

// ============================================================
// GET /api/invoices — 一覧取得（検索・フィルタ対応）
// ============================================================

export async function GET(request: NextRequest) {
  try {
    const db = getDb()
    const { searchParams } = new URL(request.url)

    const statusParam = searchParams.get('status')
    const clientNameParam = searchParams.get('client_name')

    // status バリデーション
    if (statusParam && !VALID_STATUSES.includes(statusParam as InvoiceStatus)) {
      return NextResponse.json(
        {
          error:
            'statusの値が不正です。draft/sent/won/lostのいずれかを指定してください',
        },
        { status: 400 },
      )
    }

    // 動的クエリ構築
    let sql = 'SELECT * FROM invoices'
    const conditions: string[] = []
    const params: (string | number | null)[] = []

    if (statusParam) {
      conditions.push('status = ?')
      params.push(statusParam)
    }
    if (clientNameParam) {
      conditions.push("client_name LIKE ? ESCAPE '\\'")
      params.push(`%${clientNameParam.replace(/[\\%_]/g, '\\$&')}%`)
    }

    if (conditions.length > 0) {
      sql += ' WHERE ' + conditions.join(' AND ')
    }
    sql += ' ORDER BY created_at DESC'

    const invoices = db.prepare(sql).all(...params) as unknown as InvoiceRow[]

    return NextResponse.json(invoices)
  } catch (error) {
    console.error('[GET /api/invoices]', error)
    return NextResponse.json(
      { error: 'Internal Server Error' },
      { status: 500 },
    )
  }
}

// ============================================================
// POST /api/invoices — 見積書新規作成
// ============================================================

export async function POST(request: NextRequest) {
  try {
    const db = getDb()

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

    // 金額計算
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

    // トランザクション: invoices + invoice_items を原子的に挿入
    db.exec('BEGIN')
    try {
      const insertInvoice = db.prepare(
        'INSERT INTO invoices (title, client_name, status, tax_rate, notes, total_amount) VALUES (?, ?, ?, ?, ?, ?)',
      )
      const result = insertInvoice.run(
        title,
        client_name,
        'draft',
        tax_rate,
        notes ?? null,
        total_amount,
      )
      const invoiceId = Number(result.lastInsertRowid)

      const insertItem = db.prepare(
        'INSERT INTO invoice_items (invoice_id, description, quantity, unit_price, amount) VALUES (?, ?, ?, ?, ?)',
      )
      for (const item of itemsWithAmounts) {
        insertItem.run(
          invoiceId,
          item.description,
          item.quantity,
          item.unit_price,
          item.amount,
        )
      }

      db.exec('COMMIT')

      const created = getInvoiceWithItems(invoiceId)
      return NextResponse.json(created, { status: 201 })
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  } catch (error) {
    console.error('[POST /api/invoices]', error)
    return NextResponse.json(
      { error: 'Internal Server Error' },
      { status: 500 },
    )
  }
}
