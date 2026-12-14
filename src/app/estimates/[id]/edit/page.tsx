'use client'
import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import EstimateForm, { type EstimateFormData } from '@/components/EstimateForm'
import { useI18n } from '@/components/LanguageProvider'
import type { MessageKey } from '@/lib/i18n'

export default function EditEstimatePage() {
  const { id } = useParams<{ id: string }>()
  const { t } = useI18n()
  const [estimate, setEstimate] = useState<EstimateFormData | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    setEstimate(null)
    setError('')
    fetch(`/api/estimates/${id}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok)
          throw new Error(
            response.status === 404
              ? 'detail.notFound'
              : 'detail.fetchError',
          )
        const data = await response.json()
        if (!controller.signal.aborted) setEstimate(data)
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
          {t(error as MessageKey)}
        </div>
        <Link href="/">{t('action.backPlain')}</Link>
      </main>
    )
  if (!estimate)
    return (
      <main className="page-container">
        <div className="loading-text" role="status">
          {t('form.loading')}
        </div>
      </main>
    )
  return <EstimateForm key={id} initial={estimate} estimateId={id} />
}
