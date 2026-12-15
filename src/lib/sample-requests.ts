// Sample inputs so demo visitors can try the feature in one click.
import type { MessageKey } from './i18n'
import type { SampleSlug } from './sample-slugs'

export type SampleRequest = {
  /** Stable, URL-friendly id for deep links: /estimates/new?sample=<slug>. */
  slug: SampleSlug
  key: MessageKey
  label: string
  text: string
}

export const SAMPLE_REQUESTS: SampleRequest[] = [
  {
    slug: 'inquiry-email',
    key: 'ai.sample.email',
    label: '問い合わせメール',
    text: `件名: コーポレートサイトリニューアルのご相談

株式会社ミナトベーカリー 広報の佐藤です。
現在のホームページが古く、スマホで見づらいため全面リニューアルを検討しています。
トップ・会社概要・商品紹介・採用・お問い合わせの5ページ程度で、
お知らせを自分たちで更新できるようにしたいです。
公開後の保守もお願いしたく、6ヶ月ほどの契約を想定しています。
3月末までに公開できると助かります。`,
  },
  {
    slug: 'app-requirements',
    key: 'ai.sample.app',
    label: '業務アプリの要件',
    text: `社内の備品貸出を管理するWebアプリを作りたいです。
社員はログインして備品を予約し、総務は管理画面で貸出・返却を記録します。
今はExcelで管理しているので、既存データのCSV移行も必要です。
AWSで動かしたいと考えています。`,
  },
  {
    slug: 'english-request',
    key: 'ai.sample.english',
    label: 'English request',
    text: `Hi, this is Emma from Northwind Trading Inc.
We need a small e-commerce site with Stripe payment, an admin dashboard
for orders, and a mobile-friendly design. About 8 pages.`,
  },
]

/**
 * The sample named by `?sample=<slug>` in a query string, or null when the
 * parameter is missing, empty or unknown (the page then opens as usual).
 */
export function sampleFromQuery(search: string | URLSearchParams): SampleRequest | null {
  const params = typeof search === 'string' ? new URLSearchParams(search) : search
  const slug = params.get('sample')?.trim().toLowerCase()
  if (!slug) return null
  return SAMPLE_REQUESTS.find((sample) => sample.slug === slug) ?? null
}

/** The sample with this exact slug, or null. */
export function sampleBySlug(slug: string): SampleRequest | null {
  return SAMPLE_REQUESTS.find((sample) => sample.slug === slug) ?? null
}
