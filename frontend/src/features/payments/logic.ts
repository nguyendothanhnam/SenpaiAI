export type OrderState = 'created' | 'pending' | 'paid' | 'failed' | 'cancelled' | 'expired' | 'partially_refunded' | 'refunded'
export interface Term { term_count: number | null; term_unit: 'month' | 'day' | null }
export interface Plan extends Term {
  package_code: string
  version: number
  display_name: string
  benefits: string
  price_vnd: number
  daily_tokens: number | null
  monthly_tokens: number | null
  features: { code: string; mode: 'adaptive' | 'specialized' | 'standard' }[]
  tier: number
}
export interface Offer extends Plan {
  preview: { starts_at: string; ends_at: string; action: 'upgrade' | 'later' | 'renew' | 'start'; pending_code: string | null }
}
export interface Period {
  state: 'active' | 'scheduled' | 'grace' | 'revoked' | 'expired'
  source: 'admin' | 'free' | 'paid' | 'default'
  starts_at: string | null
  ends_at: string | null
  grace_until: string | null
  order_code: string | null
  package_code: string
  version: number | null
}
export interface Membership {
  sandbox: true
  current: Period & Partial<Plan> & { expires_to_default: boolean }
  upcoming: Period[]
  last_expired: Period | null
  as_of: string
  has_more: boolean
}
export interface Checkout {
  code: string
  amount: number
  state: OrderState
  currency: 'VND'
  sandbox: boolean
  expires_at: string
  redirect: string | null
}
export interface Order extends Omit<Checkout, 'redirect'> {
  package_code: string
  display_name: string | null
  version: number
  created_at: string
  paid_at: string | null
  refunded: number
  needs_review: boolean
}
export interface OrderDetail extends Order, Term {
  subscription: Period | null
  refunds: {amount: number; state: string; created_at: string; settled_at: string | null}[]
}
export interface HistoryPage { items: Order[]; has_more: boolean; offset: number; limit: number; sandbox: true }
export interface Catalog { items: Offer[]; sandbox: true; as_of: string }

export const validCode = (code: string) => /^[0-9a-f]{32}$/.test(code)
export const isOpen = (state: OrderState) => state === 'pending' || state === 'created'
export const isSettled = (state: OrderState) => ['paid', 'partially_refunded', 'refunded'].includes(state)
export const pollTimeout = 60_000

export function resultKind(order: Order) {
  if (order.needs_review) return 'review'
  return isOpen(order.state) ? 'pending' : order.state
}

export function money(amount: number, lang: string) {
  if (!Number.isSafeInteger(amount) || amount < 0) throw Error('invalid_amount')
  return new Intl.NumberFormat(lang.startsWith('vi') ? 'vi-VN' : 'en-US', {
    style: 'currency', currency: 'VND', maximumFractionDigits: 0,
  }).format(amount)
}

export function dateTime(value: string, lang: string) {
  return new Intl.DateTimeFormat(lang.startsWith('vi') ? 'vi-VN' : 'en-GB', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short',
  }).format(new Date(value))
}

export function dueNotice(data: Membership) {
  const sub = data.current
  if (sub.source === 'default' && data.last_expired) return 'expired'
  if (sub.state === 'grace') return 'grace'
  if (!sub.ends_at || !sub.expires_to_default || data.upcoming.length) return null
  const left = Date.parse(sub.ends_at) - Date.parse(data.as_of)
  return left > 0 && left <= 7 * 86400000 ? 'soon' : null
}

export function safeDestination(order: Checkout, backend: string, page: string) {
  if (!validCode(order.code) || order.sandbox !== true || order.currency !== 'VND' ||
      !Number.isSafeInteger(order.amount) || order.amount < 0) throw Error('invalid_checkout')
  if (!order.redirect || order.state !== 'pending') return '/payments/result/' + order.code
  const api = new URL(backend, page)
  const url = new URL(order.redirect, api)
  if (url.username || url.password || url.hash || !['http:', 'https:'].includes(url.protocol)) throw Error('unsafe_checkout')
  const mock = url.origin === api.origin && !url.search &&
    url.pathname.startsWith('/api/payments/mock/' + order.code + '.') &&
    /^\/api\/payments\/mock\/[a-f0-9]{32}\.[a-f0-9]{128}$/.test(url.pathname)
  const vnpay = url.origin === 'https://sandbox.vnpayment.vn' && url.pathname === '/paymentv2/vpcpay.html' &&
    url.searchParams.get('vnp_TxnRef') === order.code
  if (!mock && !vnpay) throw Error('unsafe_checkout')
  return url.href
}

export function requestKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('')
}
