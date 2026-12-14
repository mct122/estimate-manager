import { NextRequest, NextResponse } from 'next/server'
import { errorBody } from '@/lib/api-errors'
import {
  DRAFT_MESSAGES,
  DraftError,
  draftEstimate,
  requestLang,
  resolveMode,
  validateDraftInput,
} from '@/lib/ai-estimate'
import { DEFAULT_LANG } from '@/lib/i18n'
import { clientKey, createRateLimiter, rateLimitFromEnv } from '@/lib/rate-limit'

export const maxDuration = 60

// Only live Claude calls are limited; demo mode costs nothing.
// Created on first use so the limit is read from the runtime environment.
let limiter: ReturnType<typeof createRateLimiter> | undefined

// ============================================================
// GET /api/estimates/draft  - which drafting mode is active (for the UI label)
// ============================================================

export async function GET() {
  return NextResponse.json({ mode: resolveMode(process.env) })
}

// ============================================================
// POST /api/estimates/draft  - draft line items from free text
// Body: { text: string, lang?: 'en' | 'ja', currency?: 'JPY' | 'CAD' }. Saves nothing; returns a draft
// for the form. Error messages and the draft itself follow `lang`; every error also has a `code`.
// ============================================================

export async function POST(request: NextRequest) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: DRAFT_MESSAGES[DEFAULT_LANG].badBody, code: 'badBody' }, { status: 400 })
  }

  const lang = requestLang(body)
  const input = validateDraftInput(body)
  if ('error' in input) {
    return NextResponse.json({ error: DRAFT_MESSAGES[lang][input.error], code: input.error }, { status: 400 })
  }

  if (resolveMode(process.env) === 'claude') {
    limiter ??= createRateLimiter(rateLimitFromEnv(process.env))
    const allowed = limiter.take(clientKey(request.headers))
    if (!allowed.ok) {
      return NextResponse.json(
        { error: DRAFT_MESSAGES[lang].rateLimited, code: 'rateLimited' },
        { status: 429, headers: { 'Retry-After': String(allowed.retryAfterSeconds) } },
      )
    }
  }

  try {
    return NextResponse.json(await draftEstimate(input.text, { lang: input.lang, currency: input.currency }))
  } catch (error) {
    if (error instanceof DraftError) {
      return NextResponse.json({ error: DRAFT_MESSAGES[lang][error.code], code: error.code }, { status: error.status })
    }
    console.error('[POST /api/estimates/draft]', error)
    return NextResponse.json(errorBody('internal'), { status: 500 })
  }
}
