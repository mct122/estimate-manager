import { parseEstimateId } from '@/lib/estimate-validation'
import { NextRequest, NextResponse } from 'next/server'
import getDb, { getEstimateWithItems, EstimateStatus } from '@/lib/db'

type RouteContext = {
  params: Promise<{ id: string }>
}

const VALID_STATUSES: EstimateStatus[] = ['draft', 'sent', 'won', 'lost']

// ============================================================
// PATCH /api/estimates/[id]/status — ステータス変更
// ============================================================

export async function PATCH(request: NextRequest, context: RouteContext) {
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

    // リクエストボディのパース
    let rawBody: unknown
    try {
      rawBody = await request.json()
    } catch {
      return NextResponse.json(
        { error: 'リクエストボディのJSONが不正です' },
        { status: 400 },
      )
    }

    if (!rawBody || typeof rawBody !== 'object') {
      return NextResponse.json({ error: 'statusは必須です' }, { status: 400 })
    }

    const body = rawBody as Record<string, unknown>

    // status バリデーション
    if (body.status === undefined || body.status === null) {
      return NextResponse.json({ error: 'statusは必須です' }, { status: 400 })
    }
    if (!VALID_STATUSES.includes(body.status as EstimateStatus)) {
      return NextResponse.json(
        {
          error:
            'statusの値が不正です。draft/sent/won/lostのいずれかを指定してください',
        },
        { status: 400 },
      )
    }

    const newStatus = body.status as EstimateStatus

    // 存在確認
    const existing = getEstimateWithItems(id)
    if (!existing) {
      return NextResponse.json(
        { error: '見積書が見つかりません' },
        { status: 404 },
      )
    }

    const now = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')

    // status と updated_at を更新
    db.prepare(
      'UPDATE estimates SET status = ?, updated_at = ? WHERE id = ?',
    ).run(newStatus, now, id)

    const updated = getEstimateWithItems(id)
    return NextResponse.json(updated)
  } catch (error) {
    console.error('[PATCH /api/estimates/[id]/status]', error)
    return NextResponse.json(
      { error: 'Internal Server Error' },
      { status: 500 },
    )
  }
}
