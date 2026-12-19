import { parseEstimateId, duplicateTitle, copyLang } from '@/lib/estimate-validation'
import { errorBody } from '@/lib/api-errors'
import { writeLimited } from '@/lib/write-limit'
import { NextRequest, NextResponse } from 'next/server'
import getDb, { getEstimateWithItems, ItemRow } from '@/lib/db'

type RouteContext = {
  params: Promise<{ id: string }>
}

// ============================================================
// POST /api/estimates/[id]/duplicate: copy an estimate
// Optional body: { lang: 'en' | 'ja' } picks the title prefix ("Copy of " or
// "[複製] "). No body, or an unknown lang, gets the English prefix.
// ============================================================

export async function POST(request: NextRequest, context: RouteContext) {
  const limited = writeLimited(request.headers)
  if (limited) return limited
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

    // Make sure the source estimate exists
    const source = getEstimateWithItems(id)
    if (!source) {
      return NextResponse.json(
        errorBody('not_found'),
        { status: 404 },
      )
    }

    const now = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
    // The body is optional, so an empty or unreadable one is not an error.
    const lang = copyLang(await request.json().catch(() => undefined))
    const newTitle = duplicateTitle(source.title, lang)

    // One transaction: insert the new estimate, then copy every line item
    db.exec('BEGIN')
    try {
      // Insert the new header: status goes back to draft, created_at / updated_at are now
      const insertEstimate = db.prepare(
        `INSERT INTO estimates
           (title, client_name, status, currency, tax_rate, pst_rate, notes, valid_days, payment_terms, total_amount, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      const result = insertEstimate.run(
        newTitle,
        source.client_name,
        'draft',
        source.currency,
        source.tax_rate,
        source.pst_rate ?? 0,
        source.notes ?? null,
        source.valid_days,
        source.payment_terms,
        source.total_amount,
        now,
        now,
      )
      const newEstimateId = Number(result.lastInsertRowid)

      // Copy all line items onto the new estimate_id
      const sourceItems = db
        .prepare(
          'SELECT * FROM estimate_items WHERE estimate_id = ? ORDER BY id ASC',
        )
        .all(id) as unknown as ItemRow[]

      const insertItem = db.prepare(
        'INSERT INTO estimate_items (estimate_id, description, quantity, unit_price, amount, source) VALUES (?, ?, ?, ?, ?, ?)',
      )
      for (const item of sourceItems) {
        insertItem.run(
          newEstimateId,
          item.description,
          item.quantity,
          item.unit_price,
          item.amount,
          item.source ?? null,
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
