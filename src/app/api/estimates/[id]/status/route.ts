import { parseEstimateId } from '@/lib/estimate-validation'
import { errorBody } from '@/lib/api-errors'
import { writeLimited } from '@/lib/write-limit'
import { NextRequest, NextResponse } from 'next/server'
import getDb, { getEstimateWithItems, EstimateStatus } from '@/lib/db'

type RouteContext = {
  params: Promise<{ id: string }>
}

const VALID_STATUSES: EstimateStatus[] = ['draft', 'sent', 'won', 'lost']

// ============================================================
// PATCH /api/estimates/[id]/status: change the status
// ============================================================

export async function PATCH(request: NextRequest, context: RouteContext) {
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

    // Parse the request body
    let rawBody: unknown
    try {
      rawBody = await request.json()
    } catch {
      return NextResponse.json(
        errorBody('bad_json'),
        { status: 400 },
      )
    }

    if (!rawBody || typeof rawBody !== 'object') {
      return NextResponse.json(errorBody('status_required'), { status: 400 })
    }

    const body = rawBody as Record<string, unknown>

    // Validate the status
    if (body.status === undefined || body.status === null) {
      return NextResponse.json(errorBody('status_required'), { status: 400 })
    }
    if (!VALID_STATUSES.includes(body.status as EstimateStatus)) {
      return NextResponse.json(
        errorBody('status_invalid'),
        { status: 400 },
      )
    }

    const newStatus = body.status as EstimateStatus

    // Make sure the estimate exists
    const existing = getEstimateWithItems(id)
    if (!existing) {
      return NextResponse.json(
        errorBody('not_found'),
        { status: 404 },
      )
    }

    const now = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')

    // won_at records when the deal was won: set it when the status becomes
    // won, keep it if it was already won, clear it otherwise.
    const wonAt =
      newStatus !== 'won' ? null : existing.status === 'won' ? existing.won_at ?? now : now

    db.prepare(
      'UPDATE estimates SET status = ?, updated_at = ?, won_at = ? WHERE id = ?',
    ).run(newStatus, now, wonAt, id)

    const updated = getEstimateWithItems(id)
    return NextResponse.json(updated)
  } catch (error) {
    console.error('[PATCH /api/estimates/[id]/status]', error)
    return NextResponse.json(
      errorBody('internal'),
      { status: 500 },
    )
  }
}
