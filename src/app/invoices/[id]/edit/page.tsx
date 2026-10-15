'use client'
import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import InvoiceForm, { type InvoiceFormData } from '@/components/InvoiceForm'

export default function EditInvoicePage() {
  const { id } = useParams<{ id: string }>()
  const [invoice, setInvoice] = useState<InvoiceFormData | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    setInvoice(null)
    setError('')
    fetch(`/api/invoices/${id}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok)
          throw new Error(
            response.status === 404
              ? '見積書が見つかりません。'
              : '見積書の取得に失敗しました。',
          )
        const data = await response.json()
        if (!controller.signal.aborted) setInvoice(data)
      })
      .catch((error) => {
        if (!controller.signal.aborted) setError(error.message)
      })
    return () => controller.abort()
  }, [id])
  if (error)
    return (
      <main className="page-container">
        <div className="feedback feedback-error" role="alert">
          {error}
        </div>
        <Link href="/">一覧へ戻る</Link>
      </main>
    )
  if (!invoice)
    return (
      <main className="page-container">
        <div className="loading-text" role="status">
          読み込み中...
        </div>
      </main>
    )
  return <InvoiceForm key={id} initial={invoice} invoiceId={id} />
}
