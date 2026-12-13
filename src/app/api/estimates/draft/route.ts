import { NextRequest, NextResponse } from 'next/server'
import { DraftError, draftEstimate, resolveMode, validateDraftInput } from '@/lib/ai-estimate'

export const maxDuration = 60

// ============================================================
// GET /api/estimates/draft  - which drafting mode is active (for the UI label)
// ============================================================

export async function GET() {
  return NextResponse.json({ mode: resolveMode(process.env) })
}

// ============================================================
// POST /api/estimates/draft  - draft line items from free text
// Body: { text: string }. Saves nothing; returns a draft for the form.
// ============================================================

export async function POST(request: NextRequest) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'リクエストボディのJSONが不正です' }, { status: 400 })
  }

  const input = validateDraftInput(body)
  if ('error' in input) {
    return NextResponse.json({ error: input.error }, { status: 400 })
  }

  try {
    return NextResponse.json(await draftEstimate(input.text))
  } catch (error) {
    if (error instanceof DraftError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    console.error('[POST /api/estimates/draft]', error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}
