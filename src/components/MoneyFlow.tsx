'use client'

import NumberFlow from '@number-flow/react'
import { formatMoney, type Currency } from '@/lib/currency'

// ============================================================
// A money amount whose changed digits roll into place (NumberFlow), so
// typing a quantity or price shows which part of the total moved.
// Screen readers and text search read the plain amount from the hidden
// span; the rolling digits are decoration. NumberFlow itself skips the
// roll when the OS asks for reduced motion.
// ============================================================

/** "CA$0" -> ["CA$", ""], "0 円" -> ["", " 円"]: the text around the number. */
export function moneyAffixes(lang: 'en' | 'ja', currency: Currency): [string, string] {
  const template = formatMoney(lang, 0, currency)
  const at = template.indexOf('0')
  return [template.slice(0, at), template.slice(at + 1)]
}

export default function MoneyFlow({
  value,
  text,
  lang,
  currency,
}: {
  /** The amount to show, or null while it cannot be computed. */
  value: number | null
  /** The same amount as plain text ("CA$1,234", or a dash). */
  text: string
  lang: 'en' | 'ja'
  currency: Currency
}) {
  if (value === null) return <span>{text}</span>
  const [prefix, suffix] = moneyAffixes(lang, currency)
  return (
    <span className="money-flow">
      <NumberFlow
        aria-hidden="true"
        value={value}
        prefix={prefix}
        suffix={suffix}
        locales={lang === 'ja' ? 'ja-JP' : 'en-US'}
        format={{ useGrouping: true, maximumFractionDigits: 0 }}
        transformTiming={{ duration: 450, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }}
        spinTiming={{ duration: 450, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }}
      />
      <span className="sr-only">{text}</span>
    </span>
  )
}
