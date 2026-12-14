import type { NextConfig } from 'next'
import { SECURITY_HEADERS } from './lib/security-headers'

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{ source: '/:path*', headers: SECURITY_HEADERS }]
  },
  // Pages moved from /invoices to /estimates on 2026-12-14; keep old links working.
  async redirects() {
    return [{ source: '/invoices/:path*', destination: '/estimates/:path*', permanent: true }]
  },
}

export default nextConfig
