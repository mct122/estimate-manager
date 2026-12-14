// ============================================================
// Demo-mode drafter: deterministic, rule-based, no network, no API key.
// Used for the public demo and for local runs without ANTHROPIC_API_KEY.
// The UI labels its output as a demo draft, not as Claude's answer.
// Rows and notes are written in the language the user selected.
// ============================================================

import type { Lang } from './i18n'
import type { Currency } from './currency'

type RawDraft = {
  title: string
  client_name: string
  items: { description: string; quantity: number; unit_price: number }[]
  assumptions: string[]
}

type Text = Record<Lang, string>

type Rule = {
  pattern: RegExp
  description: Text
  unit_price: number
  /** Default quantity (person-days unless the description says otherwise). */
  quantity: number
}

// Unit prices are illustrative sample rates for the demo, not market data.
const RULES: Rule[] = [
  { pattern: /要件|ヒアリング|requirement/i, description: { ja: '要件定義（人日）', en: 'Requirements definition (person-days)' }, unit_price: 80_000, quantity: 3 },
  { pattern: /デザイン|design|ワイヤー|figma|(?<![A-Za-z])(?:UI|UX)(?![A-Za-z])/i, description: { ja: 'UIデザイン（人日）', en: 'UI design (person-days)' }, unit_price: 60_000, quantity: 5 },
  { pattern: /フロント|front|react|next\.?js|画面/i, description: { ja: 'フロントエンド開発（人日）', en: 'Frontend development (person-days)' }, unit_price: 70_000, quantity: 10 },
  { pattern: /バックエンド|backend|サーバー|server|データベース|database|(?<![A-Za-z])(?:API|DB)(?![A-Za-z])/i, description: { ja: 'バックエンド・API開発（人日）', en: 'Backend and API development (person-days)' }, unit_price: 75_000, quantity: 10 },
  { pattern: /ログイン|認証|会員|login|auth|sign.?in/i, description: { ja: 'ログイン・会員機能（人日）', en: 'Login and accounts (person-days)' }, unit_price: 75_000, quantity: 4 },
  { pattern: /決済|支払|stripe|payment|checkout|カート|(?<![A-Za-z])EC(?![A-Za-z])/i, description: { ja: '決済機能連携（人日）', en: 'Payment integration (person-days)' }, unit_price: 80_000, quantity: 5 },
  { pattern: /管理画面|管理者|admin|dashboard|ダッシュボード/i, description: { ja: '管理画面開発（人日）', en: 'Admin dashboard (person-days)' }, unit_price: 70_000, quantity: 6 },
  { pattern: /スマホ|スマートフォン|モバイル|レスポンシブ|mobile|responsive|iOS|Android/i, description: { ja: 'スマートフォン対応（人日）', en: 'Mobile-friendly layout (person-days)' }, unit_price: 65_000, quantity: 3 },
  { pattern: /問い合わせ|問合せ|contact form|inquiry form|enquiry form/i, description: { ja: 'お問い合わせフォーム（人日）', en: 'Contact form (person-days)' }, unit_price: 65_000, quantity: 2 },
  { pattern: /CMS|WordPress|お知らせ|ブログ|blog|news/i, description: { ja: 'CMS構築・更新機能（人日）', en: 'CMS and content updates (person-days)' }, unit_price: 65_000, quantity: 4 },
  { pattern: /移行|migration|インポート|import|CSV/i, description: { ja: 'データ移行（人日）', en: 'Data migration (person-days)' }, unit_price: 70_000, quantity: 3 },
  { pattern: /クラウド|cloud|インフラ|infra|ホスティング|hosting|vercel|(?<![A-Za-z])AWS(?![A-Za-z])/i, description: { ja: 'インフラ構築（人日）', en: 'Infrastructure setup (person-days)' }, unit_price: 75_000, quantity: 3 },
  { pattern: /ChatGPT|Claude|チャットボット|chatbot|生成AI|(?<![A-Za-z])(?:AI|LLM)(?![A-Za-z])/i, description: { ja: 'AI機能連携（人日）', en: 'AI feature integration (person-days)' }, unit_price: 85_000, quantity: 5 },
]

const TEXT = {
  pages: { ja: 'ページ制作（ページ）', en: 'Page production (pages)' },
  testing: { ja: 'テスト・品質保証（人日）', en: 'Testing and QA (person-days)' },
  maintenance: { ja: '保守・運用（月）', en: 'Maintenance and support (months)' },
  requirements: { ja: '要件定義・ヒアリング（人日）', en: 'Requirements and hearing (person-days)' },
  pm: { ja: 'プロジェクト管理（一式）', en: 'Project management (lump sum)' },
  demoNote: {
    ja: 'デモモードの下書きです（ルールベース、Claudeは使用していません）。単価はサンプル値です。',
    en: 'Demo-mode draft (rule-based, Claude was not used). Unit prices are sample values.',
  },
  noMonths: {
    ja: '保守期間が書かれていないため12か月で仮置きしています。',
    en: 'No maintenance period was given, so 12 months is assumed.',
  },
  nothingFound: {
    ja: '具体的な作業内容が読み取れなかったため、まず要件定義のみを計上しています。',
    en: 'No concrete work was recognised, so only requirements definition is included.',
  },
  noPages: {
    ja: 'ページ数が書かれていないため、ページ制作費は計上していません。',
    en: 'No page count was given, so page production is not included.',
  },
  deadline: {
    ja: '納期「{d}」に間に合うか、体制を確認してください。',
    en: 'Check that the team can meet the deadline "{d}".',
  },
  titleSuffix: { ja: 'の見積', en: ' estimate' },
  defaultTitle: { ja: 'Web制作の見積', en: 'Web project estimate' },
} satisfies Record<string, Text>

const PAGE_PRICE = 30_000
const MAINTENANCE_PRICE = 50_000
const PM_RATE = 0.1

function firstMatch(text: string, pattern: RegExp): number | null {
  const match = text.match(pattern)
  if (!match) return null
  const n = Number(match[1].replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0)))
  return Number.isSafeInteger(n) && n > 0 ? n : null
}

function findClient(text: string): string {
  const patterns = [
    /((?:株式会社|有限会社|合同会社)\s?[^\s、。,.\n「」様]{1,30})/,
    /([^\s、。,.\n「」]{1,30}\s?(?:株式会社|有限会社|合同会社))/,
    /([^\s、。,.\n「」:：]{1,30})\s?様/,
    /((?:[A-Z][\w&.\-]*\s){1,5}(?:Inc\.?|Ltd\.?|LLC|Co\.,? Ltd\.?|Corp\.?))/,
  ]
  for (const pattern of patterns) {
    const match = text.match(pattern)
    if (match) return match[1].trim()
  }
  return ''
}

function findTitle(text: string, matched: string[], lang: Lang): string {
  const subject = text.match(/^(?:件名|subject)\s*[:：]\s*(?:re:\s*|fwd?:\s*)*(.+)$/im)
  if (subject) return subject[1].trim()
  const headline = matched
    .slice(0, 2)
    .map((d) => d.replace(/\s*[（(].*[）)]$/, ''))
    .join(lang === 'ja' ? '・' : ' and ')
  return headline ? `${headline}${TEXT.titleSuffix[lang]}` : TEXT.defaultTitle[lang]
}

export function demoDraft(text: string, lang: Lang = 'ja', currency: Currency = 'JPY'): RawDraft {
  const items: RawDraft['items'] = []
  const assumptions: string[] = [TEXT.demoNote[lang]]

  // Accepts "5 pages", "5-page site" and "5ページ".
  const pages = firstMatch(text, /([0-9０-９]+)[\s-]*(?:ページ|頁|pages?)/i)
  if (pages) items.push({ description: TEXT.pages[lang], quantity: pages, unit_price: PAGE_PRICE })

  for (const rule of RULES) {
    if (rule.pattern.test(text)) {
      items.push({ description: rule.description[lang], quantity: rule.quantity, unit_price: rule.unit_price })
    }
  }

  if (/テスト|検証|testing|(?<![A-Za-z])(?:QA|test)(?![A-Za-z])/i.test(text) || items.length >= 3) {
    items.push({ description: TEXT.testing[lang], quantity: Math.max(2, Math.ceil(items.length / 2)), unit_price: 60_000 })
  }

  const months = firstMatch(text, /([0-9０-９]+)\s*(?:ヶ月|か月|カ月|ケ月|months?)/i)
  if (/保守|運用|maintenance|サポート|support/i.test(text)) {
    items.push({ description: TEXT.maintenance[lang], quantity: months ?? 12, unit_price: MAINTENANCE_PRICE })
    if (!months) assumptions.push(TEXT.noMonths[lang])
  }

  if (items.length === 0) {
    items.push({ description: TEXT.requirements[lang], quantity: 3, unit_price: 80_000 })
    assumptions.push(TEXT.nothingFound[lang])
  } else {
    const work = items.reduce((sum, item) => sum + item.quantity * item.unit_price, 0)
    items.push({ description: TEXT.pm[lang], quantity: 1, unit_price: Math.round((work * PM_RATE) / 1000) * 1000 })
  }

  if (!pages && /サイト|website|ページ|(?<![A-Za-z])(?:LP|site|page)(?![A-Za-z])/i.test(text)) {
    assumptions.push(TEXT.noPages[lang])
  }
  const deadline = text.match(/(\d{1,2}月(?:\d{1,2}日|末|上旬|中旬|下旬)?|来月|今月中|年内|[0-9]+週間)(?:まで|までに|中|以内)?/)
  if (deadline) assumptions.push(TEXT.deadline[lang].replace('{d}', deadline[0]))

  return {
    title: findTitle(text, items.map((i) => i.description), lang),
    client_name: findClient(text),
    // Rates above are yen; CAD uses the same table at 1/100 (e.g. 80,000 yen -> CA$800 a day),
    // a round demo rate rather than a live exchange rate.
    items: currency === 'CAD' ? items.map((i) => ({ ...i, unit_price: Math.round(i.unit_price / 100) })) : items,
    assumptions,
  }
}
