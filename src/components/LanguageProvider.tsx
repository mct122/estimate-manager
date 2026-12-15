'use client'

import Link from 'next/link'
import { useSelectedLayoutSegments } from 'next/navigation'
import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import {
  DEFAULT_LANG,
  LANG_STORAGE_KEY,
  formatYen,
  isLang,
  langFromQuery,
  translate,
  type Lang,
  type MessageKey,
} from '@/lib/i18n'
import { formatMoney, type Currency } from '@/lib/currency'

type I18n = {
  lang: Lang
  setLang: (lang: Lang) => void
  t: (key: MessageKey, params?: Record<string, string | number>) => string
  yen: (amount: number) => string
  /** Amount in the given currency (JPY when omitted), in the current language. */
  money: (amount: number, currency?: Currency) => string
}

const I18nContext = createContext<I18n | null>(null)

/**
 * The language a route is rendered in, or null for the default. The Japanese variants (the
 * targets of the ?lang=ja rewrites in next.config.ts) have one, so a Japanese link is in Japanese
 * from the first paint instead of switching after load:
 * /ja, /estimates/<id or new>/ja, /estimates/<id>/edit/ja, /estimates/<id>/preview/ja and
 * /estimates/new/sample/<slug>/ja.
 */
export function routeLang(segments: string[] | null): Lang | null {
  if (!segments || segments.at(-1) !== 'ja') return null
  const [a, b, c, d] = segments
  const n = segments.length
  if (n === 1) return 'ja'
  if (a !== 'estimates' || !b || b === 'ja') return null
  if (n === 3) return 'ja'
  if (n === 4 && (c === 'edit' || c === 'preview') && b !== 'new') return 'ja'
  if (n === 5 && b === 'new' && c === 'sample' && d && d !== 'ja') return 'ja'
  return null
}

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  // Read once: later navigation keeps the language the visitor has.
  const segments = useSelectedLayoutSegments()
  const [fromRoute] = useState(() => routeLang(segments))
  const [lang, setLangState] = useState<Lang>(fromRoute ?? DEFAULT_LANG)

  // The choice is remembered in this browser only (no account needed).
  // A shared link can name the language (?lang=ja); that wins and is remembered.
  useEffect(() => {
    const linked = langFromQuery(window.location.search) ?? fromRoute
    if (linked) {
      setLangState(linked)
      try {
        window.localStorage.setItem(LANG_STORAGE_KEY, linked)
      } catch {
        // Ignore: the language still applies to this page view.
      }
      return
    }
    try {
      const saved = window.localStorage.getItem(LANG_STORAGE_KEY)
      if (isLang(saved)) setLangState(saved)
    } catch {
      // Storage can be blocked; keep the default language.
    }
  }, [])

  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])

  const setLang = useCallback((next: Lang) => {
    setLangState(next)
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, next)
    } catch {
      // Ignore: the switch still applies to this page view.
    }
  }, [])

  const t = useCallback<I18n['t']>((key, params) => translate(lang, key, params), [lang])
  const yen = useCallback((amount: number) => formatYen(lang, amount), [lang])
  const money = useCallback(
    (amount: number, currency: Currency = 'JPY') => formatMoney(lang, amount, currency),
    [lang],
  )

  return (
    <I18nContext.Provider value={{ lang, setLang, t, yen, money }}>{children}</I18nContext.Provider>
  )
}

export function useI18n(): I18n {
  const value = useContext(I18nContext)
  if (!value) throw new Error('useI18n must be used inside LanguageProvider')
  return value
}

export function LanguageToggle() {
  const { lang, setLang, t } = useI18n()
  return (
    <div className="lang-toggle" role="group" aria-label={t('lang.label')}>
      {(
        [
          ['en', 'EN'],
          ['ja', '日本語'],
        ] as const
      ).map(([value, label]) => (
        <button
          key={value}
          type="button"
          lang={value}
          className={`lang-option${lang === value ? ' active' : ''}`}
          aria-pressed={lang === value}
          onClick={() => setLang(value)}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

/** Public GitHub issue form for demo feedback (no email, no third-party form service). */
export const FEEDBACK_URL =
  'https://github.com/mct122/estimate-manager/issues/new?template=demo-feedback.yml'

export function AppFooter() {
  const { t } = useI18n()
  return (
    <footer className="app-footer no-print">
      <a href={FEEDBACK_URL} target="_blank" rel="noopener noreferrer">
        {t('feedback.link')}
      </a>
      <span className="app-footer-note">{t('feedback.note')}</span>
    </footer>
  )
}

export function AppHeader() {
  const { t } = useI18n()
  return (
    <header className="app-header no-print">
      <Link href="/" className="brand">
        <span className="brand-mark" aria-hidden="true" />
        {t('app.title')}
      </Link>
      <LanguageToggle />
    </header>
  )
}

/**
 * <html> with the route's language in the server HTML (Japanese on the Japanese variants).
 * Read once; after that LanguageProvider keeps the attribute in step with the toggle.
 */
export function HtmlRoot({ className, children }: { className?: string; children: React.ReactNode }) {
  const segments = useSelectedLayoutSegments()
  const [lang] = useState(() => routeLang(segments) ?? DEFAULT_LANG)
  return (
    <html lang={lang} className={className}>
      {children}
    </html>
  )
}
