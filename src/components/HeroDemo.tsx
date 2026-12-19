'use client'

import { useEffect, useMemo, useState } from 'react'
import { useI18n } from '@/components/LanguageProvider'
import { prefersReducedMotion } from '@/components/draft-motion'
import { heroDemo } from '@/lib/hero-demo'

/** Milliseconds per typed character, pause before the rows, and between rows. */
export const TYPE_MS = 16
export const ROWS_PAUSE_MS = 350
export const ROW_STEP_MS = 280

/**
 * The hero's small live demo: a client email types itself, then the drafted
 * line items and the total appear one by one. It plays once per language.
 * Every element is in the page from the start (hidden until its turn), so the
 * hero never changes height. Reduced motion shows the finished state at once.
 * The panels are decorative (aria-hidden); a one-line summary is read instead.
 */
export default function HeroDemo() {
  const { t, lang, money } = useI18n()
  const demo = useMemo(() => heroDemo(lang), [lang])
  const steps = demo.rows.length + (demo.more.count ? 1 : 0) + 1 // rows, "more", total
  const [typed, setTyped] = useState(0)
  const [shown, setShown] = useState(0)

  useEffect(() => {
    if (prefersReducedMotion()) {
      setTyped(demo.email.length)
      setShown(steps)
      return
    }
    setTyped(0)
    setShown(0)
    let chars = 0
    let rows = 0
    let timer: ReturnType<typeof setTimeout>
    const nextRow = () => {
      rows += 1
      setShown(rows)
      if (rows < steps) timer = setTimeout(nextRow, ROW_STEP_MS)
    }
    const type = () => {
      chars = Math.min(demo.email.length, chars + 2)
      setTyped(chars)
      timer = chars < demo.email.length ? setTimeout(type, TYPE_MS * 2) : setTimeout(nextRow, ROWS_PAUSE_MS)
    }
    timer = setTimeout(type, TYPE_MS * 2)
    return () => clearTimeout(timer)
  }, [demo, steps])

  const typing = typed < demo.email.length
  const lines = [
    ...demo.rows.map((r) => ({ label: r.description, amount: r.amount })),
    ...(demo.more.count ? [{ label: t('hero.demo.more', { count: demo.more.count }), amount: demo.more.amount }] : []),
  ]
  return (
    <div className="hero-demo" data-testid="hero-demo" data-typed={typed} data-shown={shown}>
      <p className="sr-only">{t('hero.demo.summary', { rows: demo.rows.length + demo.more.count, total: money(demo.total, demo.currency) })}</p>
      <div className="hero-demo-panel hero-demo-mail" aria-hidden="true">
        <p className="hero-demo-label">{t('hero.demo.email')}</p>
        <p className="hero-demo-typed">
          <span className="hero-demo-text">{demo.email.slice(0, typed)}</span>
          {typing && <span className="hero-demo-caret" />}
          <span className="hero-demo-ghost">{demo.email.slice(typed)}</span>
        </p>
      </div>
      <div className="hero-demo-panel" aria-hidden="true">
        <p className="hero-demo-label">{t('hero.demo.items')}</p>
        <ul className="hero-demo-rows">
          {lines.map((l, i) => (
            <li key={i} data-testid="hero-demo-row" className={i < shown ? 'is-shown' : ''}>
              <span>{l.label}</span>
              <span className="hero-demo-amount">{money(l.amount, demo.currency)}</span>
            </li>
          ))}
        </ul>
        <p data-testid="hero-demo-total" className={`hero-demo-total ${shown >= steps ? 'is-shown' : ''}`}>
          <span>{t('hero.demo.total', { rate: demo.taxRate })}</span>
          <span>{money(demo.total, demo.currency)}</span>
        </p>
      </div>
    </div>
  )
}
