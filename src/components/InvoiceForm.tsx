'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { validateBody } from '@/lib/invoice-validation'
import type { EstimateDraft } from '@/lib/ai-estimate'
import AiDraftPanel from './AiDraftPanel'

type ItemForm = {
  description: string
  quantity: string
  unit_price: string
}

type FormErrors = {
  title?: string
  client_name?: string
  tax_rate?: string
  items?: string
  itemErrors?: {
    description?: string
    quantity?: string
    unit_price?: string
  }[]
}

const emptyItem = (): ItemForm => ({
  description: '',
  quantity: '1',
  unit_price: '0',
})

function calcAmount(item: ItemForm): number {
  const q = Number(item.quantity)
  const p = Number(item.unit_price)
  if (
    !Number.isSafeInteger(q) ||
    !Number.isSafeInteger(p) ||
    q < 1 ||
    p < 0 ||
    !Number.isSafeInteger(q * p)
  )
    return 0
  return q * p
}

export type InvoiceFormData = {
  title: string
  client_name: string
  tax_rate: number
  notes: string | null
  items: { description: string; quantity: number; unit_price: number }[]
}

export default function InvoiceForm({
  initial,
  invoiceId,
}: {
  initial?: InvoiceFormData
  invoiceId?: string
}) {
  const router = useRouter()

  const [title, setTitle] = useState(initial?.title ?? '')
  const [clientName, setClientName] = useState(initial?.client_name ?? '')
  const [taxRate, setTaxRate] = useState(String(initial?.tax_rate ?? 10))
  const [notes, setNotes] = useState(initial?.notes ?? '')
  const [items, setItems] = useState<ItemForm[]>(
    initial?.items.map((item) => ({
      description: item.description,
      quantity: String(item.quantity),
      unit_price: String(item.unit_price),
    })) ?? [emptyItem()],
  )
  const [errors, setErrors] = useState<FormErrors>({})
  const [saving, setSaving] = useState(false)
  const saveLock = useRef(false)

  const [submitError, setSubmitError] = useState('')

  // リアルタイム金額計算
  const amounts = items.map(calcAmount)
  const subtotal = amounts.reduce((a, b) => a + b, 0)
  const taxRateNum = Number(taxRate)
  const totalsValid =
    items.every(
      (item) =>
        !!item.quantity.trim() &&
        !!item.unit_price.trim() &&
        Number.isSafeInteger(Number(item.quantity)) &&
        Number.isSafeInteger(Number(item.unit_price)) &&
        Number(item.quantity) >= 1 &&
        Number(item.unit_price) >= 0 &&
        Number.isSafeInteger(Number(item.quantity) * Number(item.unit_price)),
    ) &&
    !!taxRate.trim() &&
    Number.isFinite(taxRateNum) &&
    taxRateNum >= 0 &&
    taxRateNum <= 100 &&
    amounts.every(Number.isSafeInteger)
  const taxAmount = Math.round((subtotal * taxRateNum) / 100)
  const total = subtotal + taxAmount

  const fmt = (n: number) =>
    totalsValid && Number.isSafeInteger(n) ? n.toLocaleString('ja-JP') : '—'

  // AI draft fills the form only; the user still reviews and saves it.
  const applyDraft = (draft: EstimateDraft) => {
    setTitle(draft.title)
    if (draft.client_name) setClientName(draft.client_name)
    setItems(
      draft.items.map((item) => ({
        description: item.description,
        quantity: String(item.quantity),
        unit_price: String(item.unit_price),
      })),
    )
    setErrors({})
  }

  const addItem = () => setItems((prev) => [...prev, emptyItem()])

  const removeItem = (idx: number) => {
    if (items.length <= 1) return
    setItems((prev) => prev.filter((_, i) => i !== idx))
  }

  const updateItem = (idx: number, field: keyof ItemForm, value: string) => {
    setItems((prev) =>
      prev.map((it, i) => (i === idx ? { ...it, [field]: value } : it)),
    )
  }

  const validate = (): boolean => {
    const errs: FormErrors = {}

    if (!title.trim() || title.length > 200) {
      errs.title = '案件名は必須です（200文字以内）'
    }
    if (!clientName.trim() || clientName.length > 200) {
      errs.client_name = '顧客名は必須です（200文字以内）'
    }
    const tr = Number(taxRate)
    if (!taxRate.trim() || !Number.isFinite(tr) || tr < 0 || tr > 100) {
      errs.tax_rate = '税率は0〜100の数値を入力してください'
    }
    if (items.length < 1) {
      errs.items = '明細行を1件以上追加してください'
    }

    const itemErrors = items.map((item) => {
      const e: {
        description?: string
        quantity?: string
        unit_price?: string
      } = {}
      if (!item.description.trim() || item.description.length > 500) {
        e.description = '品目名は必須です（500文字以内）'
      }
      const q = Number(item.quantity)
      if (!Number.isSafeInteger(q) || q < 1) {
        e.quantity = '数量は1以上の整数を入力してください'
      }
      const p = Number(item.unit_price)
      if (!item.unit_price.trim() || !Number.isSafeInteger(p) || p < 0) {
        e.unit_price = '単価は0以上の整数を入力してください'
      }
      return e
    })

    const hasItemError = itemErrors.some((e) => Object.keys(e).length > 0)
    if (hasItemError) errs.itemErrors = itemErrors

    setErrors(errs)
    return Object.keys(errs).length === 0 && !hasItemError
  }

  const handleSubmit = async () => {
    if (saveLock.current || !validate()) return
    saveLock.current = true
    setSubmitError('')
    setSaving(true)
    let saved = false
    try {
      const body = {
        title: title.trim(),
        client_name: clientName.trim(),
        tax_rate: Number(taxRate),
        notes: notes.trim() || undefined,
        items: items.map((item) => ({
          description: item.description.trim(),
          quantity: Number(item.quantity),
          unit_price: Number(item.unit_price),
        })),
      }
      const validated = validateBody(body)
      if ('error' in validated) {
        setSubmitError(validated.error)
        return
      }
      const res = await fetch(
        invoiceId ? `/api/invoices/${invoiceId}` : '/api/invoices',
        {
          method: invoiceId ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
      )
      if (!res.ok) {
        const data = await res.json()
        setSubmitError(data.error || '保存に失敗しました。')
        return
      }
      saved = true
      router.push('/')
    } catch {
      setSubmitError(
        '保存に失敗しました。入力内容は保持されています。接続を確認して再度お試しください。',
      )
    } finally {
      if (!saved) {
        saveLock.current = false
        setSaving(false)
      }
    }
  }

  return (
    <main className="page-container">
      <div className="page-header no-print">
        <h1 className="page-title">
          {invoiceId ? '見積書編集' : '見積書新規作成'}
        </h1>
      </div>

      <form
        className="card"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          void handleSubmit()
        }}
      >
        <fieldset disabled={saving}>
          {submitError && (
            <div className="feedback feedback-error" role="alert">
              {submitError}
            </div>
          )}
          {!invoiceId && <AiDraftPanel onApply={applyDraft} />}
          {/* ヘッダーセクション */}
          <div className="section-title">基本情報</div>

          <div className="form-group">
            <label className="form-label" htmlFor="title">
              案件名 <span className="required">*</span>
            </label>
            <input
              type="text"
              className={`form-input${errors.title ? ' error' : ''}`}
              id="title"
              value={title}
              maxLength={200}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例: Webサイトリニューアル見積"
            />
            {errors.title && <div className="form-error">{errors.title}</div>}
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="client_name">
              顧客名 <span className="required">*</span>
            </label>
            <input
              type="text"
              className={`form-input${errors.client_name ? ' error' : ''}`}
              id="client_name"
              value={clientName}
              maxLength={200}
              onChange={(e) => setClientName(e.target.value)}
              placeholder="例: 株式会社サンプル"
            />
            {errors.client_name && (
              <div className="form-error">{errors.client_name}</div>
            )}
          </div>

          <div className="form-group" style={{ maxWidth: 200 }}>
            <label className="form-label" htmlFor="tax_rate">
              税率（%） <span className="required">*</span>
            </label>
            <input
              type="number"
              className={`form-input${errors.tax_rate ? ' error' : ''}`}
              id="tax_rate"
              value={taxRate}
              min={0}
              max={100}
              onChange={(e) => setTaxRate(e.target.value)}
            />
            {errors.tax_rate && (
              <div className="form-error">{errors.tax_rate}</div>
            )}
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="notes">
              備考
            </label>
            <textarea
              className="form-textarea"
              id="notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="備考・特記事項など"
              rows={3}
            />
          </div>

          {/* 明細行 */}
          <div className="section-title" style={{ marginTop: 24 }}>
            明細行
          </div>
          {errors.items && (
            <div className="form-error" style={{ marginBottom: 8 }}>
              {errors.items}
            </div>
          )}

          <table className="items-table">
            <thead>
              <tr>
                <th style={{ width: '40%' }}>品目名</th>
                <th style={{ width: '12%' }}>数量</th>
                <th style={{ width: '20%' }}>単価（円）</th>
                <th style={{ width: '20%', textAlign: 'right' }}>金額（円）</th>
                <th style={{ width: '8%' }}></th>
              </tr>
            </thead>
            <tbody>
              {items.map((item, idx) => (
                <tr key={idx}>
                  <td data-label="品目名">
                    <input
                      type="text"
                      className={
                        errors.itemErrors?.[idx]?.description ? 'error' : ''
                      }
                      aria-label={`明細 ${idx + 1} 品目名`}
                      value={item.description}
                      maxLength={500}
                      onChange={(e) =>
                        updateItem(idx, 'description', e.target.value)
                      }
                      placeholder="例: フロントエンド開発"
                    />
                    {errors.itemErrors?.[idx]?.description && (
                      <div className="form-error">
                        {errors.itemErrors[idx].description}
                      </div>
                    )}
                  </td>
                  <td data-label="数量">
                    <input
                      type="number"
                      className={
                        errors.itemErrors?.[idx]?.quantity ? 'error' : ''
                      }
                      aria-label={`明細 ${idx + 1} 数量`}
                      value={item.quantity}
                      min={1}
                      onChange={(e) =>
                        updateItem(idx, 'quantity', e.target.value)
                      }
                    />
                    {errors.itemErrors?.[idx]?.quantity && (
                      <div className="form-error">
                        {errors.itemErrors[idx].quantity}
                      </div>
                    )}
                  </td>
                  <td data-label="単価（円）">
                    <input
                      type="number"
                      className={
                        errors.itemErrors?.[idx]?.unit_price ? 'error' : ''
                      }
                      aria-label={`明細 ${idx + 1} 単価`}
                      value={item.unit_price}
                      min={0}
                      onChange={(e) =>
                        updateItem(idx, 'unit_price', e.target.value)
                      }
                    />
                    {errors.itemErrors?.[idx]?.unit_price && (
                      <div className="form-error">
                        {errors.itemErrors[idx].unit_price}
                      </div>
                    )}
                  </td>
                  <td data-label="金額（円）" className="amount-display">
                    {fmt(amounts[idx])}
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      disabled={items.length <= 1}
                      onClick={() => removeItem(idx)}
                      title="行を削除"
                      aria-label={`明細 ${idx + 1} を削除`}
                    >
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <button type="button" className="btn btn-secondary" onClick={addItem}>
            ＋ 明細行を追加
          </button>

          {/* 合計サマリー */}
          <div className="summary-box">
            <div className="summary-row">
              <span>小計</span>
              <span>{fmt(subtotal)} 円</span>
            </div>
            <div className="summary-row">
              <span>消費税（{taxRateNum}%）</span>
              <span>{fmt(taxAmount)} 円</span>
            </div>
            <div className="summary-row total">
              <span>合計</span>
              <span>{fmt(total)} 円</span>
            </div>
          </div>

          {/* フォームアクション */}
          <div className="form-actions no-print">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => router.push('/')}
            >
              キャンセル
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? '保存中...' : invoiceId ? '更新する' : '保存（下書き）'}
            </button>
          </div>
        </fieldset>
      </form>
    </main>
  )
}
