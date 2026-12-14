'use client'

import { useEffect, useId, useRef, useState } from 'react'
import type { DraftMode, DraftResult, EstimateDraft } from '@/lib/ai-estimate'
import { SAMPLE_REQUESTS } from '@/lib/sample-requests'
import type { Currency } from '@/lib/currency'
import { sourceSegments, type SourceSpan } from '@/lib/draft-sources'
import { FEEDBACK_URL, useI18n } from './LanguageProvider'

/** Placeholder used to split a translated template around a React node. */
const SLOT = '\u0001'
/** Kana or kanji: the pasted text (or a quote from it) is Japanese. */
const JAPANESE_TEXT = /[\u3040-\u30ff\u4e00-\u9fff]/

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
  // The trimmed text the server drafted from; source ranges point into it.
  const [sourceText, setSourceText] = useState<string | null>(null)
  // Rows whose source phrases are highlighted (hover or focus on a row or a phrase).
  const [active, setActive] = useState<number[]>([])
  const sourceBox = useRef<HTMLDivElement>(null)
  const uid = useId()
  const rowId = (index: number) => `${uid}-row-${index}`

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
      setActive([])
      setSourceText(text.trim())
    } catch {
      setError(t('ai.networkError'))
    } finally {
      setLoading(false)
    }
  }

  // Ranges are re-checked against the text, so a stale or bad range is never drawn.
  const sources: SourceSpan[][] =
    applied && sourceText !== null
      ? applied.draft.items.map((_, i) =>
          (applied.sources?.[i] ?? []).filter((s) => s.start >= 0 && s.end <= sourceText.length && s.start < s.end),
        )
      : []
  const showSources = sourceText !== null && !loading && applied !== null
  /** "from: “a”, “b”" with each quote marked as Japanese when it is, so it is read (and tested) as such. */
  const fromText = (spans: SourceSpan[]) => {
    const [before, after] = t('ai.sourceFrom', { quotes: SLOT }).split(SLOT)
    const [open, close] = t('ai.sourceQuote', { quote: SLOT }).split(SLOT)
    return (
      <>
        {before}
        {spans.map((s, i) => {
          const quote = (sourceText ?? '').slice(s.start, s.end)
          return (
            <span key={s.start}>
              {i > 0 && t('ai.sourceSep')}
              {open}
              <span lang={JAPANESE_TEXT.test(quote) ? 'ja' : undefined}>{quote}</span>
              {close}
            </span>
          )
        })}
        {after}
      </>
    )
  }

  /** Highlights a row's phrases and scrolls the first one into view inside the text box only. */
  const activateRow = (index: number) => {
    setActive([index])
    const box = sourceBox.current
    const mark = box?.querySelector<HTMLElement>(`mark[data-items~="${index}"]`)
    if (!box || !mark) return
    const top = mark.offsetTop
    if (top < box.scrollTop || top + mark.offsetHeight > box.scrollTop + box.clientHeight) {
      box.scrollTop = Math.max(0, top - box.clientHeight / 3)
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
              onClick={() => {
                setText(sample.text)
                setSourceText(null)
              }}
            >
              {t('ai.samplePrefix', { label: t(sample.key) })}
            </button>
          ))}
        </div>
        {showSources ? (
          // Same box size as the text field, so nothing moves when it is swapped in.
          <div
            ref={sourceBox}
            className="ai-source"
            role="region"
            aria-label={t('ai.sourceText')}
            lang={JAPANESE_TEXT.test(sourceText ?? '') ? 'ja' : undefined}
            tabIndex={0}
            data-testid="ai-source"
          >
            {sourceSegments(sourceText ?? '', sources).map((segment) =>
              segment.items.length === 0 ? (
                <span key={segment.start}>{segment.text}</span>
              ) : (
                <mark
                  key={segment.start}
                  className={`ai-mark${segment.items.some((i) => active.includes(i)) ? ' is-active' : ''}`}
                  tabIndex={0}
                  data-items={segment.items.join(' ')}
                  aria-describedby={segment.items.map(rowId).join(' ')}
                  onMouseEnter={() => setActive(segment.items)}
                  onMouseLeave={() => setActive([])}
                  onFocus={() => setActive(segment.items)}
                  onBlur={() => setActive([])}
                >
                  {segment.text}
                </mark>
              ),
            )}
          </div>
        ) : (
          <textarea
            className="form-textarea ai-input"
            aria-label={t('ai.inputLabel')}
            rows={6}
            maxLength={8000}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t('ai.placeholder')}
          />
        )}
        {error && (
          <div className="feedback feedback-error" role="alert">
            {error}
          </div>
        )}
        <div className="ai-actions">
          <button
            type="button"
            className="btn btn-accent btn-lg"
            disabled={loading || !text.trim()}
            onClick={() => void run()}
          >
            {loading ? t('ai.running') : t('ai.run')}
          </button>
          {showSources && (
            <button
              type="button"
              className="ai-edit"
              onClick={() => {
                setSourceText(null)
                setActive([])
              }}
            >
              {t('ai.editText')}
            </button>
          )}
        </div>
      </div>
      <aside className="ai-hero-side">
        <div className="ai-side-inner">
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
              {showSources && (
                <>
                  <div className="ai-result-label">{t('ai.sourcesTitle')}</div>
                  <ol className="ai-source-list">
                    {applied.draft.items.map((item, i) => (
                      <li
                        key={i}
                        id={rowId(i)}
                        tabIndex={0}
                        className={`ai-source-item${active.includes(i) ? ' is-active' : ''}`}
                        onMouseEnter={() => activateRow(i)}
                        onMouseLeave={() => setActive([])}
                        onFocus={() => activateRow(i)}
                        onBlur={() => setActive([])}
                      >
                        <span className="ai-source-row">{item.description}</span>
                        <span className={`ai-source-from${sources[i]?.length ? '' : ' is-none'}`}>
                          {sources[i]?.length ? fromText(sources[i]) : t('ai.sourceNone')}
                        </span>
                      </li>
                    ))}
                  </ol>
                </>
              )}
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
        </div>
      </aside>
    </section>
  )
}
