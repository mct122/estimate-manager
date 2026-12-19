import { validateBody } from '@/lib/estimate-validation'
import { errorBody } from '@/lib/api-errors'
import { writeLimited } from '@/lib/write-limit'
import { NextRequest, NextResponse } from 'next/server'
import getDb, { getEstimateWithItems, EstimateRow, EstimateStatus } from '@/lib/db'
import { isCurrency, taxLines } from '@/lib/currency'
import { parseListQuery } from '@/lib/list-query'
import { DEFAULT_VALID_DAYS, defaultPaymentTerms } from '@/lib/estimate-terms'

const VALID_STATUSES: EstimateStatus[] = ['draft', 'sent', 'won', 'lost']

// ============================================================
// Shared validation helper for POST / PUT request bodies
// ============================================================

// ============================================================
// GET /api/estimates: list estimates (search, filters, sort, paging)
// ============================================================

export async function GET(request: NextRequest) {
  try {
    const db = getDb()
    const { searchParams } = new URL(request.url)

    const statusParam = searchParams.get('status')
    const clientNameParam = searchParams.get('client_name')
    const currencyParam = searchParams.get('currency')

    // Validate the status filter
    if (statusParam && !VALID_STATUSES.includes(statusParam as EstimateStatus)) {
      return NextResponse.json(
        errorBody('status_invalid'),
        { status: 400 },
      )
    }

    if (currencyParam && !isCurrency(currencyParam)) {
      return NextResponse.json(
        errorBody('currency_invalid'),
        { status: 400 },
      )
    }

    // Build the WHERE clause from the given filters
    let sql = 'SELECT * FROM estimates'
    const conditions: string[] = []
    const params: (string | number | null)[] = []

    if (statusParam) {
      conditions.push('status = ?')
      params.push(statusParam)
    }
    if (currencyParam) {
      conditions.push('currency = ?')
      params.push(currencyParam)
    }
    if (clientNameParam) {
      conditions.push("client_name LIKE ? ESCAPE '\\'")
      params.push(`%${clientNameParam.replace(/[\\%_]/g, '\\$&')}%`)
    }

    const listQuery = parseListQuery(searchParams)
    if ('error' in listQuery) {
      return NextResponse.json(errorBody(listQuery.error), { status: 400 })
    }

    const where = conditions.length > 0 ? ' WHERE ' + conditions.join(' AND ') : ''
    sql += where + ' ORDER BY ' + listQuery.orderBy
    const pageParams: number[] = []
    if (listQuery.page) {
      sql += ' LIMIT ? OFFSET ?'
      pageParams.push(listQuery.page.perPage, (listQuery.page.page - 1) * listQuery.page.perPage)
    }

    const estimates = db.prepare(sql).all(...params, ...pageParams) as unknown as EstimateRow[]
    const { n: total } = db
      .prepare('SELECT COUNT(*) AS n FROM estimates' + where)
      .get(...params) as { n: number }

    // The body stays a plain array; the match count travels in a header so
    // older callers that read the whole list keep working.
    return NextResponse.json(estimates, {
      headers: { 'X-Total-Count': String(total) },
    })
  } catch (error) {
    console.error('[GET /api/estimates]', error)
    return NextResponse.json(
      errorBody('internal'),
      { status: 500 },
    )
  }
}

// ============================================================
// POST /api/estimates: create an estimate
// ============================================================

export async function POST(request: NextRequest) {
  const limited = writeLimited(request.headers)
  if (limited) return limited
  try {
    const db = getDb()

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
    const valid_days = validated.data.valid_days ?? DEFAULT_VALID_DAYS
    const payment_terms = validated.data.payment_terms ?? defaultPaymentTerms(currency)

    // Work out the totals
    const itemsWithAmounts = items.map((item) => ({
      ...item,
      amount: Math.round(item.quantity * item.unit_price),
    }))
    const subtotal = itemsWithAmounts.reduce(
      (sum, item) => sum + item.amount,
      0,
    )
    const { total_amount } = taxLines(subtotal, tax_rate, pst_rate)

    // One transaction: insert the estimate and its line items together
    db.exec('BEGIN')
    try {
      const insertEstimate = db.prepare(
        'INSERT INTO estimates (title, client_name, status, currency, tax_rate, pst_rate, notes, valid_days, payment_terms, total_amount) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      const result = insertEstimate.run(
        title,
        client_name,
        'draft',
        currency,
        tax_rate,
        pst_rate,
        notes ?? null,
        valid_days,
        payment_terms,
        total_amount,
      )
      const estimateId = Number(result.lastInsertRowid)

      const insertItem = db.prepare(
        'INSERT INTO estimate_items (estimate_id, description, quantity, unit_price, amount, source) VALUES (?, ?, ?, ?, ?, ?)',
      )
      for (const item of itemsWithAmounts) {
        insertItem.run(
          estimateId,
          item.description,
          item.quantity,
          item.unit_price,
          item.amount,
          item.source ?? null,
        )
      }

      db.exec('COMMIT')

      const created = getEstimateWithItems(estimateId)
      return NextResponse.json(created, { status: 201 })
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  } catch (error) {
    console.error('[POST /api/estimates]', error)
    return NextResponse.json(
      errorBody('internal'),
      { status: 500 },
    )
  }
}
