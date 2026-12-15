import type { NextConfig } from 'next'
import { SECURITY_HEADERS } from './lib/security-headers'
import { SAMPLE_SLUGS } from './lib/sample-slugs'

/**
 * The app was first built around "invoices"; it was renamed to "estimates" on
 * 2026-12-14. Old page links redirect, and the old API paths stay working as
 * aliases (same handlers, every method) with a Deprecation header that points
 * callers at the new path.
 */
export const LEGACY_API_REWRITES = [
  { source: '/api/invoices', destination: '/api/estimates' },
  { source: '/api/invoices/:path*', destination: '/api/estimates/:path*' },
]

/**
 * Deep link /estimates/new?sample=<slug> (README "Try it in 60 seconds"): served by a page
 * prerendered per sample, so the sample text is in the HTML and painted at once. The address
 * bar keeps the query link; unknown values fall through to the normal empty form.
 */
const SAMPLE_QUERY = { type: 'query' as const, key: 'sample', value: `(?<slug>${SAMPLE_SLUGS.join('|')})` }

/** ?sample=<slug>&lang=ja: the same sample page, prerendered in Japanese. Listed first. */
export const SAMPLE_REWRITE_JA = {
  source: '/estimates/new',
  has: [SAMPLE_QUERY, { type: 'query' as const, key: 'lang', value: 'ja' }],
  destination: '/estimates/new/sample/:slug/ja',
}

export const SAMPLE_REWRITE = {
  source: '/estimates/new',
  has: [SAMPLE_QUERY],
  destination: '/estimates/new/sample/:slug',
}

/**
 * ?lang=ja on the list, the new-estimate form and an estimate's pages: rewritten to a Japanese
 * variant of the same page (a `ja` segment at the end), which the root layout renders in Japanese
 * on the server (routeLang in components/LanguageProvider.tsx). The address bar keeps the link,
 * pages stay static where they were, and nothing switches language after load. Only `lang=ja`
 * exactly; other spellings still switch in the browser.
 */
const LANG_JA = { type: 'query' as const, key: 'lang', value: 'ja' }
export const LANG_REWRITES_JA = [
  { source: '/', has: [LANG_JA], destination: '/ja' },
  // Also /estimates/new (the static form) -> /estimates/new/ja.
  { source: '/estimates/:id', has: [LANG_JA], destination: '/estimates/:id/ja' },
  { source: '/estimates/:id/edit', has: [LANG_JA], destination: '/estimates/:id/edit/ja' },
  { source: '/estimates/:id/preview', has: [LANG_JA], destination: '/estimates/:id/preview/ja' },
]

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      { source: '/:path*', headers: SECURITY_HEADERS },
      {
        source: '/api/invoices/:path*',
        headers: [
          { key: 'Deprecation', value: 'true' },
          { key: 'Link', value: '</api/estimates>; rel="successor-version"' },
        ],
      },
      {
        source: '/api/invoices',
        headers: [
          { key: 'Deprecation', value: 'true' },
          { key: 'Link', value: '</api/estimates>; rel="successor-version"' },
        ],
      },
    ]
  },
  async redirects() {
    return [{ source: '/invoices/:path*', destination: '/estimates/:path*', permanent: true }]
  },
  async rewrites() {
    return { beforeFiles: [SAMPLE_REWRITE_JA, SAMPLE_REWRITE, ...LANG_REWRITES_JA], afterFiles: LEGACY_API_REWRITES, fallback: [] }
  },
}

export default nextConfig
