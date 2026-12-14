import { parseEstimateId, duplicateTitle } from '@/lib/estimate-validation'
import { errorBody } from '@/lib/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import getDb, { getEstimateWithItems, ItemRow } from '@/lib/db'

type RouteContext = {
  params: Promise<{ id: string }>
}

// ============================================================
// POST /api/estimates/[id]/duplicate — 見積書複製
// ============================================================

export async function POST(_request: NextRequest, context: RouteContext) {
  try {
    const db = getDb()
    const { id: idStr } = await context.params
    const id = parseEstimateId(idStr)

    if (id === null) {
      return NextResponse.json(
        errorBody('not_found'),
        { status: 404 },
      )
    }

    // 複製元の存在確認
    const source = getEstimateWithItems(id)
    if (!source) {
      return NextResponse.json(
        errorBody('not_found'),
        { status: 404 },
      )
    }

    const now = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
    const newTitle = duplicateTitle(source.title)

    // トランザクション: estimates 挿入 → estimate_items 全件コピー
    db.exec('BEGIN')
    try {
      // 新しいヘッダーを挿入（status は draft にリセット、created_at / updated_at を現在時刻）
      const insertEstimate = db.prepare(
        `INSERT INTO estimates
           (title, client_name, status, currency, tax_rate, pst_rate, notes, total_amount, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      const result = insertEstimate.run(
        newTitle,
        source.client_name,
        'draft',
        source.currency,
        source.tax_rate,
        source.pst_rate ?? 0,
        source.notes ?? null,
        source.total_amount,
        now,
        now,
      )
      const newEstimateId = Number(result.lastInsertRowid)

      // 複製元の明細を全件コピー（新しい estimate_id に紐付け）
      const sourceItems = db
        .prepare(
          'SELECT * FROM estimate_items WHERE estimate_id = ? ORDER BY id ASC',
        )
        .all(id) as unknown as ItemRow[]

      const insertItem = db.prepare(
        'INSERT INTO estimate_items (estimate_id, description, quantity, unit_price, amount) VALUES (?, ?, ?, ?, ?)',
      )
      for (const item of sourceItems) {
        insertItem.run(
          newEstimateId,
          item.description,
          item.quantity,
          item.unit_price,
          item.amount,
        )
      }

      db.exec('COMMIT')

      const duplicated = getEstimateWithItems(newEstimateId)
      return NextResponse.json(duplicated, { status: 201 })
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  } catch (error) {
    console.error('[POST /api/estimates/[id]/duplicate]', error)
    return NextResponse.json(
      errorBody('internal'),
      { status: 500 },
    )
  }
}
