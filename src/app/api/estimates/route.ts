import { validateBody } from '@/lib/estimate-validation'
import { NextRequest, NextResponse } from 'next/server'
import getDb, { getEstimateWithItems, EstimateRow, EstimateStatus } from '@/lib/db'
import { isCurrency, taxLines } from '@/lib/currency'
import { parseListQuery } from '@/lib/list-query'

const VALID_STATUSES: EstimateStatus[] = ['draft', 'sent', 'won', 'lost']

// ============================================================
// Shared validation helper for POST / PUT request bodies
// ============================================================

// ============================================================
// GET /api/estimates — 一覧取得（検索・フィルタ対応）
// ============================================================

export async function GET(request: NextRequest) {
  try {
    const db = getDb()
    const { searchParams } = new URL(request.url)

    const statusParam = searchParams.get('status')
    const clientNameParam = searchParams.get('client_name')
    const currencyParam = searchParams.get('currency')

    // status バリデーション
    if (statusParam && !VALID_STATUSES.includes(statusParam as EstimateStatus)) {
      return NextResponse.json(
        {
          error:
            'statusの値が不正です。draft/sent/won/lostのいずれかを指定してください',
        },
        { status: 400 },
      )
    }

    if (currencyParam && !isCurrency(currencyParam)) {
      return NextResponse.json(
        { error: 'currencyの値が不正です。JPYかCADを指定してください' },
        { status: 400 },
      )
    }

    // 動的クエリ構築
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
      return NextResponse.json({ error: listQuery.error }, { status: 400 })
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
      { error: 'Internal Server Error' },
      { status: 500 },
    )
  }
}

// ============================================================
// POST /api/estimates — 見積書新規作成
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

    const { title, client_name, currency, tax_rate, pst_rate, notes, items } = validated.data

    // 金額計算
    const itemsWithAmounts = items.map((item) => ({
      ...item,
      amount: Math.round(item.quantity * item.unit_price),
    }))
    const subtotal = itemsWithAmounts.reduce(
      (sum, item) => sum + item.amount,
      0,
    )
    const { total_amount } = taxLines(subtotal, tax_rate, pst_rate)

    // トランザクション: estimates + estimate_items を原子的に挿入
    db.exec('BEGIN')
    try {
      const insertEstimate = db.prepare(
        'INSERT INTO estimates (title, client_name, status, currency, tax_rate, pst_rate, notes, total_amount) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      )
      const result = insertEstimate.run(
        title,
        client_name,
        'draft',
        currency,
        tax_rate,
        pst_rate,
        notes ?? null,
        total_amount,
      )
      const estimateId = Number(result.lastInsertRowid)

      const insertItem = db.prepare(
        'INSERT INTO estimate_items (estimate_id, description, quantity, unit_price, amount) VALUES (?, ?, ?, ?, ?)',
      )
      for (const item of itemsWithAmounts) {
        insertItem.run(
          estimateId,
          item.description,
          item.quantity,
          item.unit_price,
          item.amount,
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
      { error: 'Internal Server Error' },
      { status: 500 },
    )
  }
}
