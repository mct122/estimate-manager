import type { Metadata } from 'next'
import { Noto_Sans_JP, Plus_Jakarta_Sans } from 'next/font/google'
import { AppFooter, AppHeader, HtmlRoot, LanguageProvider } from '@/components/LanguageProvider'
import './globals.css'

// Fonts are downloaded at build time and served from this app (no request to Google at runtime).
// Plus Jakarta Sans covers Latin text and is preloaded. Noto Sans JP is not preloaded: its CSS is
// split into small unicode-range files, so a browser fetches only the slices for the Japanese
// characters actually on screen, and nothing at all while the page is in English.
const latin = Plus_Jakarta_Sans({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-latin',
})
const japanese = Noto_Sans_JP({
  preload: false,
  display: 'swap',
  variable: '--font-ja',
})

export const metadata: Metadata = {
  title: 'Estimate Manager | 見積書マネージャー',
  description: 'Estimates with AI-drafted line items, in English and Japanese',
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <HtmlRoot className={`${latin.variable} ${japanese.variable}`}>
      <body>
        <LanguageProvider>
          <AppHeader />
          {children}
          <AppFooter />
        </LanguageProvider>
      </body>
    </HtmlRoot>
  )
}
