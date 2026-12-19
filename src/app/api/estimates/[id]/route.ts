import { validateBody, parseEstimateId } from '@/lib/estimate-validation'
import { errorBody } from '@/lib/api-errors'
import { writeLimited } from '@/lib/write-limit'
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
// GET /api/estimates/[id]: one estimate with its line items
// ============================================================

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const { id: idStr } = await context.params
    const id = parseEstimateId(idStr)

    if (id === null) {
      return NextResponse.json(
        errorBody('not_found'),
        { status: 404 },
      )
    }

    const estimate = getEstimateWithItems(id)
    if (!estimate) {
      return NextResponse.json(
        errorBody('not_found'),
        { status: 404 },
      )
    }

    return NextResponse.json(estimate)
  } catch (error) {
    console.error('[GET /api/estimates/[id]]', error)
    return NextResponse.json(
      errorBody('internal'),
      { status: 500 },
    )
  }
}

// ============================================================
// PUT /api/estimates/[id]: replace the whole estimate
// ============================================================

export async function PUT(request: NextRequest, context: RouteContext) {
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

    // Make sure the estimate exists
    const existing = getEstimateWithItems(id)
    if (!existing) {
      return NextResponse.json(
        errorBody('not_found'),
        { status: 404 },
      )
    }

    let rawBody: unknown
    try {
      rawBody = await request.json()
    } catch {
      return NextResponse.json(
        errorBody('bad_json'),
        { status: 400 },
      )
    }

    const validated = validateBody(rawBody)
    if ('error' in validated) {
      return NextResponse.json(errorBody(validated.error), { status: 400 })
    }

    const { title, client_name, currency, tax_rate, pst_rate, notes, items } = validated.data
    // An update without a currency keeps the estimate's current one.
    const currencyGiven = (rawBody as Record<string, unknown>).currency !== undefined
    const pstGiven = (rawBody as Record<string, unknown>).pst_rate !== undefined

    // Recalculate the totals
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
    // valid_days / payment_terms left out of the body keep their saved values (NULL -> COALESCE).
    const { valid_days, payment_terms } = validated.data
    const now = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')

    // One transaction: delete the old line items, insert the new ones, update the estimate
    db.exec('BEGIN')
    try {
      // Delete the line items explicitly (not through CASCADE)
      db.prepare('DELETE FROM estimate_items WHERE estimate_id = ?').run(id)

      // Insert the new line items
      const insertItem = db.prepare(
        'INSERT INTO estimate_items (estimate_id, description, quantity, unit_price, amount, source) VALUES (?, ?, ?, ?, ?, ?)',
      )
      for (const item of itemsWithAmounts) {
        insertItem.run(
          id,
          item.description,
          item.quantity,
          item.unit_price,
          item.amount,
          item.source ?? null,
        )
      }

      // Update the estimate; status is left alone (use PATCH /status for that)
      db.prepare(
        'UPDATE estimates SET title = ?, client_name = ?, currency = COALESCE(?, currency), tax_rate = ?, pst_rate = ?, notes = ?, valid_days = COALESCE(?, valid_days), payment_terms = COALESCE(?, payment_terms), total_amount = ?, updated_at = ? WHERE id = ?',
      ).run(title, client_name, currencyGiven ? currency : null, tax_rate, pstGiven ? pst_rate : savedPst, notes ?? null, valid_days ?? null, payment_terms ?? null, total_amount, now, id)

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
      errorBody('internal'),
      { status: 500 },
    )
  }
}

// ============================================================
// DELETE /api/estimates/[id]: delete an estimate (line items cascade)
// ============================================================

export async function DELETE(request: NextRequest, context: RouteContext) {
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

    // Make sure the estimate exists
    const existing = getEstimateWithItems(id)
    if (!existing) {
      return NextResponse.json(
        errorBody('not_found'),
        { status: 404 },
      )
    }

    // Delete; ON DELETE CASCADE removes the estimate_items rows too
    db.prepare('DELETE FROM estimates WHERE id = ?').run(id)

    return NextResponse.json({ message: 'deleted' })
  } catch (error) {
    console.error('[DELETE /api/estimates/[id]]', error)
    return NextResponse.json(
      errorBody('internal'),
      { status: 500 },
    )
  }
}

// suppress unused import warning
void VALID_STATUSES
