// Sample inputs so demo visitors can try the feature in one click.
import type { MessageKey } from './i18n'

export const SAMPLE_REQUESTS: { key: MessageKey; label: string; text: string }[] = [
  {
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
    key: 'ai.sample.app',
    label: '業務アプリの要件',
    text: `社内の備品貸出を管理するWebアプリを作りたいです。
社員はログインして備品を予約し、総務は管理画面で貸出・返却を記録します。
今はExcelで管理しているので、既存データのCSV移行も必要です。
AWSで動かしたいと考えています。`,
  },
  {
    key: 'ai.sample.english',
    label: 'English request',
    text: `Hi, this is Emma from Northwind Trading Inc.
We need a small e-commerce site with Stripe payment, an admin dashboard
for orders, and a mobile-friendly design. About 8 pages.`,
  },
]
