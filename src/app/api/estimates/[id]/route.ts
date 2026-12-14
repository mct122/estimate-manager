import { validateBody, parseEstimateId } from '@/lib/estimate-validation'
import { NextRequest, NextResponse } from 'next/server'
import getDb, { getEstimateWithItems, EstimateStatus } from '@/lib/db'
import { taxLines } from '@/lib/currency'

type RouteContext = {
  params: Promise<{ id: string }>
}

const VALID_STATUSES: EstimateStatus[] = ['draft', 'sent', 'won', 'lost']

// ============================================================
// Shared validation helper (same logic as route.ts)
// ============================================================

// ============================================================
// GET /api/estimates/[id] — 見積書詳細取得
// ============================================================

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const { id: idStr } = await context.params
    const id = parseEstimateId(idStr)

    if (id === null) {
      return NextResponse.json(
        { error: '見積書が見つかりません' },
        { status: 404 },
      )
    }

    const estimate = getEstimateWithItems(id)
    if (!estimate) {
      return NextResponse.json(
        { error: '見積書が見つかりません' },
        { status: 404 },
      )
    }

    return NextResponse.json(estimate)
  } catch (error) {
    console.error('[GET /api/estimates/[id]]', error)
    return NextResponse.json(
      { error: 'Internal Server Error' },
      { status: 500 },
    )
  }
}

// ============================================================
// PUT /api/estimates/[id] — 見積書全体更新
// ============================================================

export async function PUT(request: NextRequest, context: RouteContext) {
  try {
    const db = getDb()
    const { id: idStr } = await context.params
    const id = parseEstimateId(idStr)

    if (id === null) {
      return NextResponse.json(
        { error: '見積書が見つかりません' },
        { status: 404 },
      )
    }

    // 存在確認
    const existing = getEstimateWithItems(id)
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

    const { title, client_name, currency, tax_rate, pst_rate, notes, items } = validated.data
    // An update without a currency keeps the estimate's current one.
    const currencyGiven = (rawBody as Record<string, unknown>).currency !== undefined
    const pstGiven = (rawBody as Record<string, unknown>).pst_rate !== undefined

    // 金額再計算
    const itemsWithAmounts = items.map((item) => ({
      ...item,
      amount: Math.round(item.quantity * item.unit_price),
    }))
    const subtotal = itemsWithAmounts.reduce(
      (sum, item) => sum + item.amount,
      0,
    )
    // Like currency, an update without pst_rate keeps the saved one.
    const savedPst = (
      db.prepare('SELECT pst_rate FROM estimates WHERE id = ?').get(id) as { pst_rate: number } | undefined
    )?.pst_rate ?? 0
    const { total_amount } = taxLines(subtotal, tax_rate, pstGiven ? pst_rate : savedPst)
    const now = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')

    // トランザクション: 既存明細を全削除 → 再挿入 → estimatesを更新
    db.exec('BEGIN')
    try {
      // 明細を全削除（CASCADE ではなく明示的に削除）
      db.prepare('DELETE FROM estimate_items WHERE estimate_id = ?').run(id)

      // 新しい明細を挿入
      const insertItem = db.prepare(
        'INSERT INTO estimate_items (estimate_id, description, quantity, unit_price, amount) VALUES (?, ?, ?, ?, ?)',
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

      // estimates を更新（status は変更不可 — PATCH /status を使うこと）
      db.prepare(
        'UPDATE estimates SET title = ?, client_name = ?, currency = COALESCE(?, currency), tax_rate = ?, pst_rate = ?, notes = ?, total_amount = ?, updated_at = ? WHERE id = ?',
      ).run(title, client_name, currencyGiven ? currency : null, tax_rate, pstGiven ? pst_rate : savedPst, notes ?? null, total_amount, now, id)

      db.exec('COMMIT')

      const updated = getEstimateWithItems(id)
      return NextResponse.json(updated)
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  } catch (error) {
    console.error('[PUT /api/estimates/[id]]', error)
    return NextResponse.json(
      { error: 'Internal Server Error' },
      { status: 500 },
    )
  }
}

// ============================================================
// DELETE /api/estimates/[id] — 見積書削除（CASCADE）
// ============================================================

export async function DELETE(_request: NextRequest, context: RouteContext) {
  try {
    const db = getDb()
    const { id: idStr } = await context.params
    const id = parseEstimateId(idStr)

    if (id === null) {
      return NextResponse.json(
        { error: '見積書が見つかりません' },
        { status: 404 },
      )
    }

    // 存在確認
    const existing = getEstimateWithItems(id)
    if (!existing) {
      return NextResponse.json(
        { error: '見積書が見つかりません' },
        { status: 404 },
      )
    }

    // 削除（ON DELETE CASCADE で estimate_items も自動削除）
    db.prepare('DELETE FROM estimates WHERE id = ?').run(id)

    return NextResponse.json({ message: 'deleted' })
  } catch (error) {
    console.error('[DELETE /api/estimates/[id]]', error)
    return NextResponse.json(
      { error: 'Internal Server Error' },
      { status: 500 },
    )
  }
}

// suppress unused import warning
void VALID_STATUSES
