import type { NextConfig } from 'next'
import { SECURITY_HEADERS } from './lib/security-headers'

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
    return LEGACY_API_REWRITES
  },
}

export default nextConfig
