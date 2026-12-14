'use client'

import { useEffect, useState } from 'react'
import type { DraftResult, EstimateDraft } from '@/lib/ai-estimate'
import { SAMPLE_REQUESTS } from '@/lib/sample-requests'
import type { Currency } from '@/lib/currency'
import { useI18n } from './LanguageProvider'

export default function AiDraftPanel({
  onApply,
  currency = 'JPY',
}: {
  onApply: (draft: EstimateDraft) => void
  /** Currency the drafted unit prices are in (the form's current currency). */
  currency?: Currency
}) {
  const { t, lang } = useI18n()
  // Open by default: drafting from an email is the main way to start an estimate.
  const [open, setOpen] = useState(true)
  const [text, setText] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [mode, setMode] = useState<'claude' | 'demo' | null>(null)
  const [applied, setApplied] = useState<DraftResult | null>(null)

  useEffect(() => {
    if (!open || mode) return
    fetch('/api/estimates/draft')
      .then((res) => res.json())
      .then((data) => setMode(data.mode === 'claude' ? 'claude' : 'demo'))
      .catch(() => setMode(null))
  }, [open, mode])

  const run = async () => {
    if (loading) return
    setError('')
    setLoading(true)
    try {
      const res = await fetch('/api/estimates/draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // lang selects the language of rows and error messages; currency the unit prices.
        body: JSON.stringify({ text, lang, currency }),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data.error || t('ai.error'))
        return
      }
      const result = data as DraftResult
      onApply(result.draft)
      setApplied(result)
    } catch {
      setError(t('ai.networkError'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <section className="ai-panel no-print" aria-label={t('ai.region')}>
      <button
        type="button"
        className="ai-panel-toggle"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {t('ai.toggle')} {open ? '▲' : '▼'}
      </button>
      {open && (
        <div className="ai-panel-body">
          <p className="ai-panel-help">
            {t('ai.help')}
            {mode === 'demo' && <span className="ai-badge">{t('ai.badgeDemo')}</span>}
            {mode === 'claude' && <span className="ai-badge ai-badge-live">{t('ai.badgeLive')}</span>}
          </p>
          <div className="ai-samples">
            {SAMPLE_REQUESTS.map((sample) => (
              <button
                key={sample.key}
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setText(sample.text)}
              >
                {t('ai.samplePrefix', { label: t(sample.key) })}
              </button>
            ))}
          </div>
          <textarea
            className="form-textarea"
            aria-label={t('ai.inputLabel')}
            rows={7}
            maxLength={8000}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t('ai.placeholder')}
          />
          {error && (
            <div className="feedback feedback-error" role="alert">
              {error}
            </div>
          )}
          <button
            type="button"
            className="btn btn-primary"
            disabled={loading || !text.trim()}
            onClick={() => void run()}
          >
            {loading ? t('ai.running') : t('ai.run')}
          </button>
          {applied && (
            <div className="ai-result" role="status">
              <strong>
                {t('ai.filled', { count: applied.draft.items.length })}
                {applied.mode === 'claude'
                  ? t('ai.byModel', { model: applied.model ?? '' })
                  : t('ai.byDemo')}
              </strong>
              {applied.draft.assumptions.length > 0 && (
                <>
                  <div>{t('ai.confirm')}</div>
                  <ul>
                    {applied.draft.assumptions.map((a) => (
                      <li key={a}>{a}</li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
