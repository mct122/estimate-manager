import { NextResponse } from 'next/server'
import { errorBody } from './api-errors'
import { clientKey, createRateLimiter, type RateLimiter } from './rate-limit'

// The public demo has no login, so anyone can create, edit and delete its
// fictional estimates. That is the point of the demo, but one client should
// not be able to flood it. Writes are limited per client when the app runs on
// Vercel or WRITE_RATE_LIMIT_PER_MINUTE is set; a local install is not limited.

/** Writes per minute per client, or null when writes are not limited. */
export function writeLimitFromEnv(env: Record<string, string | undefined>): number | null {
  const n = Number(env.WRITE_RATE_LIMIT_PER_MINUTE)
  if (Number.isSafeInteger(n) && n > 0) return n
  return env.VERCEL === '1' ? 30 : null
}

let limiter: { limit: number; rl: RateLimiter } | undefined

/** A 429 response when this client is over the write limit, otherwise null. */
export function writeLimited(headers: Headers): NextResponse | null {
  const limit = writeLimitFromEnv(process.env)
  if (limit === null) return null
  if (limiter?.limit !== limit) limiter = { limit, rl: createRateLimiter(limit) }
  const allowed = limiter.rl.take(clientKey(headers))
  if (allowed.ok) return null
  return NextResponse.json(errorBody('rate_limited'), {
    status: 429,
    headers: { 'Retry-After': String(allowed.retryAfterSeconds) },
  })
}
