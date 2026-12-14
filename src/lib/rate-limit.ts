// Small fixed-window rate limiter for the live AI endpoint, so one visitor
// cannot run up the Anthropic bill. In memory: each server instance counts
// on its own, which is enough for a single-instance or demo deployment.

export type RateLimiter = {
  /** Records one request for `key`; returns how long to wait if over the limit. */
  take(key: string, now?: number): { ok: true } | { ok: false; retryAfterSeconds: number }
}

export function createRateLimiter(limit: number, windowMs = 60_000, maxKeys = 10_000): RateLimiter {
  const windows = new Map<string, { start: number; count: number }>()
  return {
    take(key, now = Date.now()) {
      let entry = windows.get(key)
      if (!entry || now - entry.start >= windowMs) {
        // Forget old visitors before the map grows without bound.
        if (!entry && windows.size >= maxKeys) {
          for (const [k, v] of windows) if (now - v.start >= windowMs) windows.delete(k)
          if (windows.size >= maxKeys) windows.delete(windows.keys().next().value as string)
        }
        entry = { start: now, count: 0 }
        windows.set(key, entry)
      }
      entry.count += 1
      if (entry.count <= limit) return { ok: true }
      return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((entry.start + windowMs - now) / 1000)) }
    },
  }
}

/** Requests per minute per client for live Claude calls (AI_RATE_LIMIT_PER_MINUTE, default 10). */
export function rateLimitFromEnv(env: Record<string, string | undefined>): number {
  const n = Number(env.AI_RATE_LIMIT_PER_MINUTE)
  return Number.isSafeInteger(n) && n > 0 ? n : 10
}

/** Best-effort client key: first X-Forwarded-For address (set by Vercel), else one shared key. */
export function clientKey(headers: Headers): string {
  const forwarded = headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  return forwarded || headers.get('x-real-ip') || 'local'
}
