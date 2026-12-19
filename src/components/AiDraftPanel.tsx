'use client'

import { useEffect, useId, useRef, useState } from 'react'
import type { DraftMode, DraftResult, EstimateDraft } from '@/lib/ai-estimate'
import { SAMPLE_REQUESTS, sampleFromQuery, type SampleRequest } from '@/lib/sample-requests'
import type { Currency } from '@/lib/currency'
import { isBackReference, itemSourceNotes, sourceSegments, type SourceSpan } from '@/lib/draft-sources'
import { useI18n } from './LanguageProvider'

/** Placeholder used to split a translated template around a React node. */
const SLOT = '\u0001'
/** Kana or kanji: the pasted text (or a quote from it) is Japanese. */
const JAPANESE_TEXT = /[\u3040-\u30ff\u4e00-\u9fff]/

export default function AiDraftPanel({
  onApply,
  currency = 'JPY',
  sample,
}: {
  onApply: (draft: EstimateDraft, sourceNotes?: (string | undefined)[]) => void
  /** Currency the drafted unit prices are in (the form's current currency). */
  currency?: Currency
  /** Deep-linked sample (from the prerendered sample page): in the HTML from the first paint. */
  sample?: SampleRequest
}) {
  const { t, lang } = useI18n()
  const [text, setText] = useState(sample?.text ?? '')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [mode, setMode] = useState<DraftMode | null>(null)
  const [applied, setApplied] = useState<DraftResult | null>(null)
  // The trimmed text the server drafted from; source ranges point into it.
  const [sourceText, setSourceText] = useState<string | null>(null)
  // Rows whose source phrases are highlighted (hover or focus on a row or a phrase).
  const [active, setActive] = useState<number[]>([])
  const sourceBox = useRef<HTMLDivElement>(null)
  const resultTitle = useRef<HTMLElement>(null)
  // Deep link (?sample=<slug>): the sample text waiting to be drafted once the mode is known.
  const [linkedSample, setLinkedSample] = useState<string | null>(sample?.text ?? null)
  // The linked sample, shown read-only in the source box until its draft lands (or will not
  // come), so the text is painted once and the highlights are added to the same box later.
  const [preview, setPreview] = useState<string | null>(sample ? sample.text.trim() : null)
  // Set when a deep-linked draft lands, so focus moves to its heading once.
  const focusResult = useRef(false)
  const uid = useId()
  const rowId = (index: number) => `${uid}-row-${index}`

  useEffect(() => {
    if (mode) return
    fetch('/api/estimates/draft')
      .then((res) => res.json())
      .then((data) => setMode(data.mode === 'claude' || data.mode === 'ollama' ? data.mode : 'demo'))
      .catch(() => {
        setMode(null)
        setPreview(null)
      })
  }, [mode])

  // A link like /estimates/new?sample=inquiry-email pastes that sample. Exact slugs are served by
  // the prerendered sample page (the prop); this also catches other spellings (case, spaces).
  // Unknown or empty: nothing.
  useEffect(() => {
    if (sample) return
    const linked = sampleFromQuery(window.location.search)
    if (!linked) return
    setText(linked.text)
    setLinkedSample(linked.text)
    setPreview(linked.text.trim())
    // Read once on mount.
  }, [])

  // Demo mode drafts the linked sample at once (free, rule-based). Live modes would call a
  // paid or slow model, so they only fill the text and wait for the button.
  useEffect(() => {
    if (linkedSample === null || mode === null) return
    setLinkedSample(null)
    if (mode !== 'demo') {
      setPreview(null)
      return
    }
    focusResult.current = true
    void run(linkedSample)
    // run reads the current lang and currency; it is left out of the dependencies so this runs once.
  }, [linkedSample, mode])

  useEffect(() => {
    if (!applied || !focusResult.current) return
    focusResult.current = false
    resultTitle.current?.focus()
  }, [applied])

  const run = async (input: string = text) => {
    if (loading) return
    setError('')
    setLoading(true)
    try {
      const res = await fetch('/api/estimates/draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // lang selects the language of rows and error messages; currency the unit prices.
        body: JSON.stringify({ text: input, lang, currency }),
      })
      const data = await res.json()
      if (!res.ok) {
        focusResult.current = false
        setError(data.error || t('ai.error'))
        return
      }
      const result = data as DraftResult
      onApply(result.draft, itemSourceNotes(input.trim(), result.sources, result.draft.items.length))
      setApplied(result)
      setActive([])
      setSourceText(input.trim())
    } catch {
      focusResult.current = false
      setError(t('ai.networkError'))
    } finally {
      setLoading(false)
      setPreview(null)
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
  const boxText = showSources ? (sourceText ?? '') : (preview ?? '')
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
        <div className="ai-samples">
          {SAMPLE_REQUESTS.map((sample) => (
            <button
              key={sample.key}
              type="button"
              className="chip"
              onClick={() => {
                setText(sample.text)
                setSourceText(null)
                setLinkedSample(null)
                setPreview(null)
              }}
            >
              {t('ai.samplePrefix', { label: t(sample.key) })}
            </button>
          ))}
        </div>
        {showSources || preview !== null ? (
          // Same box size as the text field, so nothing moves when it is swapped in.
          <div
            ref={sourceBox}
            className="ai-source"
            role="region"
            aria-label={t('ai.sourceText')}
            lang={JAPANESE_TEXT.test(boxText) ? 'ja' : undefined}
            tabIndex={0}
            data-testid="ai-source"
          >
            {sourceSegments(boxText, showSources ? sources : []).map((segment) =>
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
            disabled={loading || !text.trim() || preview !== null}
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
              {/* Focus target after a deep-linked draft (tabIndex -1: not in the Tab order). */}
              <strong ref={resultTitle} className="ai-result-title" tabIndex={-1}>
                {t('ai.filled', { count: applied.draft.items.length })}
                {applied.mode === 'claude'
                  ? t('ai.byModel', { model: applied.model ?? '' })
                  : applied.mode === 'ollama'
                    ? t('ai.byLocal', { model: applied.model ?? '' })
                    : t('ai.byDemo')}
              </strong>
              {applied.warnings?.includes('languageMismatch') && (
                <p className="ai-result-warning">{t('ai.languageWarning')}</p>
              )}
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
                        {sources[i]?.some((s) => isBackReference((sourceText ?? '').slice(s.start, s.end))) && (
                          <span className="ai-source-check">{t('ai.sourceBackRef')}</span>
                        )}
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
        </div>
      </aside>
    </section>
  )
}
