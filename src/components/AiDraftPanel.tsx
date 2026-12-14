'use client'

import { useEffect, useState } from 'react'
import type { DraftMode, DraftResult, EstimateDraft } from '@/lib/ai-estimate'
import { SAMPLE_REQUESTS } from '@/lib/sample-requests'
import type { Currency } from '@/lib/currency'
import { FEEDBACK_URL, useI18n } from './LanguageProvider'

export default function AiDraftPanel({
  onApply,
  currency = 'JPY',
}: {
  onApply: (draft: EstimateDraft) => void
  /** Currency the drafted unit prices are in (the form's current currency). */
  currency?: Currency
}) {
  const { t, lang } = useI18n()
  const [text, setText] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [mode, setMode] = useState<DraftMode | null>(null)
  const [applied, setApplied] = useState<DraftResult | null>(null)

  useEffect(() => {
    if (mode) return
    fetch('/api/estimates/draft')
      .then((res) => res.json())
      .then((data) => setMode(data.mode === 'claude' || data.mode === 'ollama' ? data.mode : 'demo'))
      .catch(() => setMode(null))
  }, [mode])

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
    <section
      className={`ai-hero no-print${loading ? ' is-drafting' : ''}`}
      aria-labelledby="ai-hero-title"
      aria-busy={loading}
    >
      <div className="ai-hero-main">
        <p className="ai-eyebrow">
          {t('ai.eyebrow')}
          {mode === 'demo' && <span className="ai-badge">{t('ai.badgeDemo')}</span>}
          {mode === 'claude' && <span className="ai-badge ai-badge-live">{t('ai.badgeLive')}</span>}
          {mode === 'ollama' && <span className="ai-badge ai-badge-live">{t('ai.badgeLocal')}</span>}
        </p>
        <h2 id="ai-hero-title" className="ai-hero-title">
          {t('ai.title')}
        </h2>
        <p className="ai-panel-help">{t('ai.help')}</p>
        <div className="ai-samples">
          {SAMPLE_REQUESTS.map((sample) => (
            <button
              key={sample.key}
              type="button"
              className="chip"
              onClick={() => setText(sample.text)}
            >
              {t('ai.samplePrefix', { label: t(sample.key) })}
            </button>
          ))}
        </div>
        <textarea
          className="form-textarea ai-input"
          aria-label={t('ai.inputLabel')}
          rows={6}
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
          className="btn btn-accent btn-lg"
          disabled={loading || !text.trim()}
          onClick={() => void run()}
        >
          {loading ? t('ai.running') : t('ai.run')}
        </button>
      </div>
      <aside className="ai-hero-side">
        {loading ? (
          // Same box as the result, so nothing below moves when the draft lands.
          <div className="ai-drafting" role="status">
            <strong className="ai-drafting-label">
              <span className="ai-drafting-dot" aria-hidden="true" />
              {t('ai.drafting')}
            </strong>
            <p className="ai-drafting-hint">
              {t(mode === 'ollama' ? 'ai.draftingHintLocal' : 'ai.draftingHint')}
            </p>
            <div className="ai-skeleton" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
          </div>
        ) : applied ? (
          <div className="ai-result" role="status">
            <strong>
              {t('ai.filled', { count: applied.draft.items.length })}
              {applied.mode === 'claude'
                ? t('ai.byModel', { model: applied.model ?? '' })
                : applied.mode === 'ollama'
                  ? t('ai.byLocal', { model: applied.model ?? '' })
                  : t('ai.byDemo')}
            </strong>
            {applied.draft.assumptions.length > 0 && (
              <>
                <div className="ai-result-label">{t('ai.confirm')}</div>
                <ul>
                  {applied.draft.assumptions.map((a) => (
                    <li key={a}>{a}</li>
                  ))}
                </ul>
              </>
            )}
          </div>
        ) : (
          <>
            <h3 className="ai-steps-title">{t('ai.stepsLabel')}</h3>
            <ol className="ai-steps">
              <li>{t('ai.step1')}</li>
              <li>{t('ai.step2')}</li>
              <li>{t('ai.step3')}</li>
            </ol>
          </>
        )}
        <p className="ai-feedback">
          <a href={FEEDBACK_URL} target="_blank" rel="noopener noreferrer">
            {t('feedback.link')}
          </a>
        </p>
      </aside>
    </section>
  )
}
