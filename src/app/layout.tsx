import type { Metadata } from 'next'
import { AppFooter, AppHeader, LanguageProvider } from '@/components/LanguageProvider'
import './globals.css'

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
    <html lang="en">
      <body>
        <LanguageProvider>
          <AppHeader />
          {children}
          <AppFooter />
        </LanguageProvider>
      </body>
    </html>
  )
}
