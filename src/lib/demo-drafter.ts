// ============================================================
// Demo-mode drafter: deterministic, rule-based, no network, no API key.
// Used for the public demo and for local runs without ANTHROPIC_API_KEY.
// The UI labels its output as a demo draft, not as Claude's answer.
// Rows and notes are written in the language the user selected.
// ============================================================

import type { Lang } from './i18n'
import type { Currency } from './currency'
import { matchSpans, type SourceSpan } from './draft-sources'

type RawDraft = {
  title: string
  client_name: string
  /** spans: the words in the request that produced the row (empty for rows the drafter adds itself). */
  items: { description: string; quantity: number; unit_price: number; spans: SourceSpan[] }[]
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
  titleSuffix: { ja: 'の見積', en: ' estimate' },
  defaultTitle: { ja: 'Web制作の見積', en: 'Web project estimate' },
} satisfies Record<string, Text>

/**
 * Gaps a salesperson should close before sending the estimate. Each one is
 * added only when the email does not already answer it.
 */
const GAPS = {
  noMonths: {
    ja: '保守期間が書かれていないため12か月で仮置きしています。期間を確認してください。',
    en: 'No maintenance period was given, so 12 months is assumed. Confirm the period.',
  },
  nothingFound: {
    ja: '具体的な作業内容が読み取れなかったため、まず要件定義のみを計上しています。',
    en: 'No concrete work was recognised, so only requirements definition is included.',
  },
  noPages: {
    ja: 'ページ数が書かれていないため、ページ制作費は計上していません。ページ数を確認してください。',
    en: 'No page count was given, so page production is not included. Ask how many pages.',
  },
  deadline: {
    ja: '納期「{d}」に間に合うか、体制を確認してください。',
    en: 'Check that the team can meet the deadline "{d}".',
  },
  deadlineInEmail: {
    ja: 'メールにある納期に間に合うか、体制を確認してください。',
    en: 'Check that the team can meet the deadline given in the email.',
  },
  noDeadline: {
    ja: '納期・公開希望日が書かれていません。',
    en: 'No deadline or launch date was given.',
  },
  noBudget: {
    ja: '予算が書かれていません。範囲を聞くと、範囲に合わせて内容を調整できます。',
    en: 'No budget was given. Ask for a range so the scope can match it.',
  },
  vagueBudget: {
    ja: '予算は触れられていますが金額がありません。上限の目安を確認してください。',
    en: 'Budget is mentioned but no amount is given. Ask for an upper limit.',
  },
  paymentFees: {
    ja: '決済手数料（例: Stripeの取引ごとの手数料）をどちらが負担するか確認してください。見積には含めていません。',
    en: "Who pays the payment provider's fees (e.g. Stripe's per-transaction fee)? They are not in this estimate.",
  },
  hosting: {
    ja: 'サーバー・ドメインの用意と費用負担が書かれていません。',
    en: 'Hosting and the domain are not mentioned: who provides and pays for them?',
  },
  content: {
    ja: '文章・写真などの素材をどちらが用意するか確認してください。原稿作成・撮影は含めていません。',
    en: 'Who provides the text and photos? Copywriting and photography are not included.',
  },
  dataFormat: {
    ja: '移行する既存データの件数と形式（列の内容）を確認してください。',
    en: 'Confirm the size and format (columns) of the existing data to migrate.',
  },
  users: {
    ja: '利用者の人数と権限の種類（一般・管理者など）を確認してください。',
    en: 'Confirm how many users there are and which roles (staff, admin, ...) they need.',
  },
} satisfies Record<string, Text>

/** What is being built, most specific first. The first match names the project. */
const KINDS: { pattern: RegExp; name: Text }[] = [
  { pattern: /e-?commerce|online (?:shop|store)|ネットショップ|通販|(?<![A-Za-z])EC(?![A-Za-z])/i, name: { en: 'E-commerce site', ja: 'ECサイト' } },
  { pattern: /landing page|ランディングページ|(?<![A-Za-z])LP(?![A-Za-z])/i, name: { en: 'Landing page', ja: 'ランディングページ' } },
  { pattern: /corporate (?:site|website)|company website|コーポレートサイト|企業サイト/i, name: { en: 'Corporate website', ja: 'コーポレートサイト' } },
  { pattern: /web ?app|業務アプリ|webアプリ|管理システム|社内システム/i, name: { en: 'Web app', ja: 'Webアプリ' } },
  { pattern: /(?<![A-Za-z])(?:iOS|Android)(?![A-Za-z])|mobile app|スマホアプリ|アプリ/i, name: { en: 'Mobile app', ja: 'スマホアプリ' } },
  { pattern: /website|web site|ホームページ|サイト/i, name: { en: 'Website', ja: 'Webサイト' } },
]

/** The headline feature, most specific first ("E-commerce site with Stripe checkout"). */
const FEATURES: { pattern: RegExp; name: Text }[] = [
  { pattern: /stripe/i, name: { en: 'Stripe checkout', ja: 'Stripe決済' } },
  { pattern: /決済|payment|checkout/i, name: { en: 'online payment', ja: 'オンライン決済' } },
  { pattern: /予約|booking|reservation/i, name: { en: 'online booking', ja: 'オンライン予約' } },
  { pattern: /ChatGPT|Claude|チャットボット|chatbot|生成AI|(?<![A-Za-z])(?:AI|LLM)(?![A-Za-z])/i, name: { en: 'AI features', ja: 'AI機能' } },
  { pattern: /ログイン|会員|login|sign.?in|accounts?/i, name: { en: 'member login', ja: '会員ログイン' } },
  { pattern: /お知らせ|ブログ|blog|news|CMS|WordPress/i, name: { en: 'news updates', ja: 'お知らせ更新' } },
  { pattern: /問い合わせ|問合せ|contact form/i, name: { en: 'a contact form', ja: 'お問い合わせフォーム' } },
]

const RENEWAL = /リニューアル|作り直|renew|redesign|rebuild/i
const DESIGN_ONLY = /デザインのみ|デザインだけ|design only|only the design|just the design/i
/** Ongoing care of something that already exists, with no new build asked for. */
function isMaintenanceOnly(text: string): boolean {
  return (
    /保守|運用|maintenance/i.test(text) &&
    !/新規|リニューアル|作りたい|作って|new (?:site|website|app)|build (?:a|an|us)\b/i.test(text)
  )
}
const SITE_LIKE = /サイト|website|ページ|ホームページ|(?<![A-Za-z])(?:LP|site|page)(?![A-Za-z])/i
const HAS_JAPANESE = /[぀-ヿ一-鿿]/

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

/** What the thing manages: "order tracking" for "track customer orders" (and the Japanese "...を管理する" form). */
function purpose(text: string, lang: Lang): string {
  if (lang === 'ja') {
    const ja = text.match(/([^\s、。「」をの]{2,12})を管理する/)
    return ja ? `${ja[1]}管理` : ''
  }
  const en = text.match(/\b(?:track|manage|tracking|managing)\s+(?:of\s+)?(?:our\s+|the\s+|customer\s+)*([a-z]{3,20}s?)\b/i)
  return en ? `${en[1].toLowerCase().replace(/s$/, '')} tracking` : ''
}

/** A short subject line, when it is in the output language and says more than "inquiry". */
function cleanSubject(text: string, lang: Lang): string {
  const subject = text.match(/^(?:件名|subject)\s*[:：]\s*(?:re:\s*|fwd?:\s*)*(.+)$/im)?.[1].trim() ?? ''
  if (!subject || HAS_JAPANESE.test(subject) !== (lang === 'ja')) return ''
  return subject
    .replace(/\s*(?:のご相談|についてのご相談|について|のお見積り?(?:依頼|のお願い)?|のご依頼|のお願い)$/, '')
    .replace(/^(?:quote|estimate|inquiry|request)\s+(?:for|about)\s+/i, '')
    .trim()
}

/**
 * Names the project from what the email asks for, e.g. "E-commerce site with
 * Stripe checkout" (or the Japanese equivalent).
 * Falls back to the subject line, then to the first drafted rows.
 */
export function findTitle(text: string, matched: string[], lang: Lang): string {
  const kind = KINDS.find((k) => k.pattern.test(text))?.name[lang]
  if (kind && isMaintenanceOnly(text)) return lang === 'ja' ? `${kind}保守` : `${kind} maintenance`
  if (kind && DESIGN_ONLY.test(text)) return lang === 'ja' ? `${kind}デザイン` : `${kind} design`
  if (kind) {
    const renewal = RENEWAL.test(text) ? (lang === 'ja' ? 'リニューアル' : ' renewal') : ''
    const what = purpose(text, lang)
    const feature = FEATURES.find((f) => f.pattern.test(text))?.name[lang]
    if (lang === 'ja') {
      return `${what}${kind}${renewal}${feature ? `（${feature}付き）` : ''}`
    }
    const head = what ? `${what[0].toUpperCase()}${what.slice(1)} ${kind.toLowerCase()}` : kind
    return `${head}${renewal}${feature ? ` with ${feature}` : ''}`
  }
  const subject = cleanSubject(text, lang)
  if (subject) return subject
  const headline = matched
    .slice(0, 2)
    .map((d) => d.replace(/\s*[（(].*[）)]$/, ''))
    .join(lang === 'ja' ? '・' : ' and ')
  return headline ? `${headline}${TEXT.titleSuffix[lang]}` : TEXT.defaultTitle[lang]
}

/** Points to confirm: only the questions this email leaves open. */
export function findGaps(text: string, lang: Lang, found: { pages: number | null; months: number | null; items: string[] }): string[] {
  const gaps: string[] = []
  const site = SITE_LIKE.test(text)
  const app = /アプリ|システム|(?<![A-Za-z])app(?![A-Za-z])|web ?app|software|tool/i.test(text)
  const maintenanceOnly = isMaintenanceOnly(text)

  if (found.items.length === 0) gaps.push(GAPS.nothingFound[lang])

  const deadline =
    text.match(/(\d{1,2}月(?:\d{1,2}日|末|上旬|中旬|下旬)?|来月(?:中旬|上旬|下旬|中|末)?(?!から)|今月中|年内|[0-9]+週間)(?:まで|までに|中|以内)?/) ??
    text.match(/\b(?:by|before)\s+(?:the\s+)?((?:end|middle|start) of\s+)?(?:January|February|March|April|May|June|July|August|September|October|November|December|next month|next week|[0-9]{1,2}\/[0-9]{1,2})\b/i)
  // Quote the deadline only when it is in the output language.
  if (deadline && HAS_JAPANESE.test(deadline[0]) === (lang === 'ja')) gaps.push(GAPS.deadline[lang].replace('{d}', deadline[0]))
  else if (deadline) gaps.push(GAPS.deadlineInEmail[lang])
  else if (!maintenanceOnly) gaps.push(GAPS.noDeadline[lang])

  if (!/予算|budget|万円|[0-9][0-9,]*\s*円|[$¥￥][0-9]|CA\$|\bk\b/i.test(text)) gaps.push(GAPS.noBudget[lang])
  else if (!/万円|[0-9][0-9,]*\s*円|[$¥￥][0-9]|[0-9]+\s*(?:k|dollars|CAD)\b/i.test(text)) gaps.push(GAPS.vagueBudget[lang])

  if (!found.pages && site && !maintenanceOnly && !/(?<![A-Za-z])LP(?![A-Za-z])|landing page|ランディングページ/i.test(text)) {
    gaps.push(GAPS.noPages[lang])
  }
  if (/決済|支払|stripe|payment|checkout/i.test(text)) gaps.push(GAPS.paymentFees[lang])
  if ((site || app) && !maintenanceOnly && !/サーバー|server|ドメイン|domain|hosting|ホスティング|AWS|vercel|firebase|クラウド|cloud|既存の?(?:サイト|アプリ)|existing|already have/i.test(text)) {
    gaps.push(GAPS.hosting[lang])
  }
  if (site && !maintenanceOnly && !/原稿|写真|素材|画像|文章|テキスト|photos?|images?|copy|text|content|ロゴ/i.test(text)) {
    gaps.push(GAPS.content[lang])
  }
  if (/移行|migration|インポート|import|CSV|Excel|spreadsheet/i.test(text)) gaps.push(GAPS.dataFormat[lang])
  if (/ログイン|認証|会員|login|auth|sign.?in|社員|staff|team/i.test(text) && app) gaps.push(GAPS.users[lang])
  if (found.items.some((d) => /保守|Maintenance/.test(d)) && !found.months) gaps.push(GAPS.noMonths[lang])
  return gaps
}

export function demoDraft(text: string, lang: Lang = 'ja', currency: Currency = 'JPY'): RawDraft {
  const items: RawDraft['items'] = []

  // Accepts "5 pages", "5-page site" and "5ページ".
  const pagesPattern = /([0-9０-９]+)[\s-]*(?:ページ|頁|pages?)/i
  const pages = firstMatch(text, pagesPattern)
  if (pages) {
    items.push({ description: TEXT.pages[lang], quantity: pages, unit_price: PAGE_PRICE, spans: matchSpans(text, pagesPattern).slice(0, 1) })
  }

  for (const rule of RULES) {
    if (rule.pattern.test(text)) {
      items.push({ description: rule.description[lang], quantity: rule.quantity, unit_price: rule.unit_price, spans: matchSpans(text, rule.pattern) })
    }
  }

  const testing = /テスト|検証|testing|(?<![A-Za-z])(?:QA|test)(?![A-Za-z])/i
  if (testing.test(text) || items.length >= 3) {
    // Without a testing keyword the row is the drafter's own addition, so it has no source.
    items.push({ description: TEXT.testing[lang], quantity: Math.max(2, Math.ceil(items.length / 2)), unit_price: 60_000, spans: matchSpans(text, testing) })
  }

  const monthsPattern = /([0-9０-９]+)\s*(?:ヶ月|か月|カ月|ケ月|months?)/i
  const months = firstMatch(text, monthsPattern)
  const maintenance = /保守|運用|maintenance|サポート|support/i
  if (maintenance.test(text)) {
    const spans = [...matchSpans(text, maintenance), ...(months ? matchSpans(text, monthsPattern).slice(0, 1) : [])]
    items.push({ description: TEXT.maintenance[lang], quantity: months ?? 12, unit_price: MAINTENANCE_PRICE, spans })
  }

  const recognised = items.map((i) => i.description)
  if (items.length === 0) {
    items.push({ description: TEXT.requirements[lang], quantity: 3, unit_price: 80_000, spans: [] })
  } else {
    const work = items.reduce((sum, item) => sum + item.quantity * item.unit_price, 0)
    items.push({ description: TEXT.pm[lang], quantity: 1, unit_price: Math.round((work * PM_RATE) / 1000) * 1000, spans: [] })
  }

  // The real gaps first, then the demo notice (the list is capped at 10 when sanitised).
  const assumptions = [...findGaps(text, lang, { pages, months, items: recognised }).slice(0, 9), TEXT.demoNote[lang]]

  return {
    title: findTitle(text, items.map((i) => i.description), lang),
    client_name: findClient(text),
    // Rates above are yen; CAD uses the same table at 1/100 (e.g. 80,000 yen -> CA$800 a day),
    // a round demo rate rather than a live exchange rate.
    items: currency === 'CAD' ? items.map((i) => ({ ...i, unit_price: Math.round(i.unit_price / 100) })) : items,
    assumptions,
  }
}
