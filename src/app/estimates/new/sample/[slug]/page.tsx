import { notFound } from 'next/navigation'
import EstimateForm from '@/components/EstimateForm'
import { sampleBySlug } from '@/lib/sample-requests'
import { SAMPLE_SLUGS } from '@/lib/sample-slugs'

// One static page per sample; /estimates/new?sample=<slug> is rewritten here (next.config.ts).
export const dynamicParams = false

export function generateStaticParams() {
  return SAMPLE_SLUGS.map((slug) => ({ slug }))
}

export default async function SampleEstimatePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const sample = sampleBySlug(slug)
  if (!sample) notFound()
  return <EstimateForm sample={sample} />
}
