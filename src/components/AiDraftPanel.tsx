'use client'

import { useEffect, useState } from 'react'
import type { DraftResult, EstimateDraft } from '@/lib/ai-estimate'
import { SAMPLE_REQUESTS } from '@/lib/sample-requests'


export default function AiDraftPanel({
  onApply,
}: {
  onApply: (draft: EstimateDraft) => void
}) {
  const [open, setOpen] = useState(false)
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
        body: JSON.stringify({ text }),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data.error || '下書きの作成に失敗しました')
        return
      }
      const result = data as DraftResult
      onApply(result.draft)
      setApplied(result)
    } catch {
      setError('下書きの作成に失敗しました。接続を確認して再度お試しください')
    } finally {
      setLoading(false)
    }
  }

  return (
    <section className="ai-panel no-print" aria-label="AIで明細を下書き">
      <button
        type="button"
        className="ai-panel-toggle"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        ✨ メールや案件メモから明細をAIで下書き {open ? '▲' : '▼'}
      </button>
      {open && (
        <div className="ai-panel-body">
          <p className="ai-panel-help">
            顧客からのメールや案件の説明を貼り付けると、案件名・顧客名・明細行を下書きしてフォームに入れます。
            保存前に必ず内容を確認・修正してください。
            {mode === 'demo' && (
              <span className="ai-badge">デモモード（ルールベース・APIキー不要）</span>
            )}
            {mode === 'claude' && <span className="ai-badge ai-badge-live">Claude API</span>}
          </p>
          <div className="ai-samples">
            {SAMPLE_REQUESTS.map((sample) => (
              <button
                key={sample.label}
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setText(sample.text)}
              >
                例: {sample.label}
              </button>
            ))}
          </div>
          <textarea
            className="form-textarea"
            aria-label="案件の説明・メール本文"
            rows={7}
            maxLength={8000}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="例: 5ページのコーポレートサイトをスマホ対応でリニューアルしたい…"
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
            {loading ? '下書き中…' : '明細を下書きする'}
          </button>
          {applied && (
            <div className="ai-result" role="status">
              <strong>
                {applied.draft.items.length}件の明細をフォームに入れました
                {applied.mode === 'claude' ? `（${applied.model}）` : '（デモモード）'}。
              </strong>
              {applied.draft.assumptions.length > 0 && (
                <>
                  <div>顧客に確認したい点:</div>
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
