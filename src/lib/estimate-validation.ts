import { isCurrency, taxLines, type Currency } from './currency'

type ItemInput = {
  description: string
  quantity: number
  unit_price: number
}

type EstimateBody = {
  title: string
  client_name: string
  currency: Currency
  tax_rate: number
  pst_rate: number
  notes?: string
  items: ItemInput[]
}

export function validateBody(
  body: unknown,
): { data: EstimateBody } | { error: string } {
  if (!body || typeof body !== 'object') {
    return { error: 'リクエストボディが不正です' }
  }
  const b = body as Record<string, unknown>

  if (
    !b.title ||
    typeof b.title !== 'string' ||
    b.title.trim().length < 1 ||
    b.title.length > 200
  ) {
    return { error: 'titleは必須です' }
  }
  if (
    !b.client_name ||
    typeof b.client_name !== 'string' ||
    b.client_name.trim().length < 1 ||
    b.client_name.length > 200
  ) {
    return { error: 'client_nameは必須です' }
  }
  if (b.currency !== undefined && !isCurrency(b.currency)) {
    return { error: 'currencyはJPYかCADを指定してください' }
  }
  if (
    b.tax_rate === undefined ||
    b.tax_rate === null ||
    typeof b.tax_rate !== 'number' ||
    !Number.isFinite(b.tax_rate) ||
    b.tax_rate < 0 ||
    b.tax_rate > 100
  ) {
    return { error: 'tax_rateは0〜100の数値を指定してください' }
  }
  if (
    b.pst_rate !== undefined &&
    (typeof b.pst_rate !== 'number' ||
      !Number.isFinite(b.pst_rate) ||
      b.pst_rate < 0 ||
      b.pst_rate > 100)
  ) {
    return { error: 'pst_rateは0〜100の数値を指定してください' }
  }
  if (
    b.notes !== undefined &&
    b.notes !== null &&
    typeof b.notes !== 'string'
  ) {
    return { error: 'notesは文字列で指定してください' }
  }
  if (
    !b.items ||
    !Array.isArray(b.items) ||
    (b.items as unknown[]).length < 1
  ) {
    return { error: '明細行は1件以上必要です' }
  }

  for (const item of b.items as unknown[]) {
    if (!item || typeof item !== 'object')
      return { error: '明細行の形式が不正です' }
    const it = item as Record<string, unknown>
    if (
      !it.description ||
      typeof it.description !== 'string' ||
      it.description.trim().length < 1 ||
      it.description.length > 500
    ) {
      return { error: 'descriptionは必須です（1〜500文字）' }
    }
    if (!Number.isSafeInteger(it.quantity) || (it.quantity as number) < 1) {
      return { error: 'quantityは1以上の整数を指定してください' }
    }
    if (!Number.isSafeInteger(it.unit_price) || (it.unit_price as number) < 0) {
      return { error: 'unit_priceは0以上の整数を指定してください' }
    }
  }

  // JSON numbers and SQLite reads must remain within JavaScript's exact integer range.
  const amounts = (b.items as ItemInput[]).map(
    (item) => item.quantity * item.unit_price,
  )
  const subtotal = amounts.reduce((sum, amount) => sum + amount, 0)
  const total = taxLines(subtotal, b.tax_rate as number, (b.pst_rate as number | undefined) ?? 0).total_amount
  if (
    amounts.some((amount) => !Number.isSafeInteger(amount)) ||
    !Number.isSafeInteger(subtotal) ||
    !Number.isSafeInteger(total)
  ) {
    return { error: '金額が安全に計算できる整数の範囲を超えています' }
  }

  return {
    data: {
      title: (b.title as string).trim(),
      client_name: (b.client_name as string).trim(),
      currency: (b.currency as Currency | undefined) ?? 'JPY',
      tax_rate: b.tax_rate as number,
      pst_rate: (b.pst_rate as number | undefined) ?? 0,
      notes:
        b.notes !== undefined && b.notes !== null
          ? (b.notes as string)
          : undefined,
      items: (b.items as Record<string, unknown>[]).map((it) => ({
        description: (it.description as string).trim(),
        quantity: it.quantity as number,
        unit_price: it.unit_price as number,
      })),
    },
  }
}

/** Never interpret an ID prefix as a different estimate (e.g. "1abc" as 1). */
export function parseEstimateId(value: string): number | null {
  if (!/^\d+$/.test(value)) return null
  const id = Number(value)
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

/** Keep the copy label within the existing 200 UTF-16-unit title limit. */
export function duplicateTitle(title: string): string {
  let result = ''
  for (const character of '[複製] ' + title) {
    if (result.length + character.length > 200) break
    result += character
  }
  return result
}
