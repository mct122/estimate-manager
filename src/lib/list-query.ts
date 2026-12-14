/**
 * Sorting and paging for GET /api/estimates.
 * Shared by the API (to build SQL from a whitelist) and the list page.
 */

export const SORT_KEYS = ['created', 'title', 'client', 'total'] as const
export type SortKey = (typeof SORT_KEYS)[number]
export type SortOrder = 'asc' | 'desc'

export const DEFAULT_PER_PAGE = 20
export const MAX_PER_PAGE = 100

// Column names come only from this table, never from the request.
// Totals are grouped by currency first: CA$1,000 and ¥1,000 are not comparable.
const ORDER_SQL: Record<SortKey, (dir: string) => string> = {
  created: (dir) => `created_at ${dir}`,
  title: (dir) => `title COLLATE NOCASE ${dir}`,
  client: (dir) => `client_name COLLATE NOCASE ${dir}`,
  total: (dir) => `currency ASC, total_amount ${dir}`,
}

export function isSortKey(value: unknown): value is SortKey {
  return typeof value === 'string' && (SORT_KEYS as readonly string[]).includes(value)
}

/** The order a column starts in when it is first clicked. */
export function defaultOrder(sort: SortKey): SortOrder {
  return sort === 'created' || sort === 'total' ? 'desc' : 'asc'
}

export type ListQuery = {
  sort: SortKey
  order: SortOrder
  orderBy: string
  page: { page: number; perPage: number } | null
}

const positiveInt = (value: string) => (/^[1-9]\d{0,8}$/.test(value) ? Number(value) : null)

export function parseListQuery(params: URLSearchParams): ListQuery | { error: string } {
  const sortParam = params.get('sort')
  const orderParam = params.get('order')
  if (sortParam !== null && !isSortKey(sortParam)) {
    return { error: 'sortの値が不正です。created/title/client/totalのいずれかを指定してください' }
  }
  if (orderParam !== null && orderParam !== 'asc' && orderParam !== 'desc') {
    return { error: 'orderの値が不正です。ascかdescを指定してください' }
  }
  const sort: SortKey = sortParam ?? 'created'
  const order: SortOrder = orderParam ?? defaultOrder(sort)
  const dir = order === 'asc' ? 'ASC' : 'DESC'
  // id breaks ties, so pages never repeat or skip rows with equal values.
  const orderBy = `${ORDER_SQL[sort](dir)}, id ${dir}`

  const pageParam = params.get('page')
  const perPageParam = params.get('per_page')
  if (pageParam === null && perPageParam === null) {
    return { sort, order, orderBy, page: null }
  }
  const page = pageParam === null ? 1 : positiveInt(pageParam)
  const perPage = perPageParam === null ? DEFAULT_PER_PAGE : positiveInt(perPageParam)
  if (page === null) {
    return { error: 'pageは1以上の整数を指定してください' }
  }
  if (perPage === null || perPage > MAX_PER_PAGE) {
    return { error: `per_pageは1〜${MAX_PER_PAGE}の整数を指定してください` }
  }
  return { sort, order, orderBy, page: { page, perPage } }
}

export function pageCount(total: number, perPage: number): number {
  return Math.max(1, Math.ceil(total / perPage))
}
