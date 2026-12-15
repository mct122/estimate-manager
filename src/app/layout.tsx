import type { Metadata } from 'next'
import { Plus_Jakarta_Sans } from 'next/font/google'
import { AppFooter, AppHeader, HtmlRoot, LanguageProvider } from '@/components/LanguageProvider'
import './globals.css'

// Plus Jakarta Sans is downloaded at build time and served from this app (no request to Google at
// runtime); it covers Latin text and is preloaded. Japanese has no web font: its glyphs fall
// through to the device's own Japanese fonts (see --font-sans in globals.css), so a Japanese page
// downloads no extra font files and its text is not repainted when a font arrives.
const latin = Plus_Jakarta_Sans({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-latin',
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
    <HtmlRoot className={latin.variable}>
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
