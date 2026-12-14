import { NextRequest, NextResponse } from 'next/server'
import getDb from '@/lib/db'
import { isCurrency } from '@/lib/currency'
import { pipelineSummary } from '@/lib/summary'

// ============================================================
// GET /api/estimates/summary — per-currency pipeline summary
// (won this month, awaiting reply, win rate). ?currency=CAD|JPY narrows it.
// ============================================================

export async function GET(request: NextRequest) {
  try {
    const currency = new URL(request.url).searchParams.get('currency')
    if (!currency) return NextResponse.json(pipelineSummary(getDb()))
    if (!isCurrency(currency)) {
      return NextResponse.json(
        { error: 'currencyの値が不正です。JPYかCADを指定してください' },
        { status: 400 },
      )
    }
    return NextResponse.json(pipelineSummary(getDb(), { currency }))
  } catch (error) {
    console.error('[GET /api/estimates/summary]', error)
    return NextResponse.json(
      { error: 'Internal Server Error' },
      { status: 500 },
    )
  }
}
