export type OrderState = 'created' | 'pending' | 'paid' | 'failed' | 'cancelled' | 'expired' | 'partially_refunded' | 'refunded'
export interface Term { term_count: number | null; term_unit: 'month' | 'day' | null }
export const planLimitKeys = [
  'daily_tokens', 'monthly_tokens', 'requests_per_minute', 'max_input_tokens', 'max_output_tokens',
  'max_tokens_per_request', 'max_context_length',
] as const
export type LimitKey = typeof planLimitKeys[number]
export interface Plan extends Term, Partial<Record<LimitKey, number | null>> {
  package_code: string
  version: number
  display_name: string
  benefits: string
  trial_price?: boolean
  checkout_allowed?: boolean
  price_vnd: number
  daily_tokens: number | null
  monthly_tokens: number | null
  features: { code: string; family?: string; mode: 'adaptive' | 'specialized' | 'standard' }[]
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
export type FreeReturn = { effective_at: string; key: string; package_code: string; confirmed: boolean }
export interface Membership extends PaymentInfo {
  return_to_free?: FreeReturn | null
  current: Period & Partial<Plan> & { expires_to_default: boolean }
  upcoming: Period[]
  last_expired: Period | null
  as_of: string
  has_more: boolean
}
export type PaymentMode = 'mock' | 'sandbox' | 'live' | 'disabled'
export type PaymentInfo = {
  sandbox: boolean
  payment_mode?: PaymentMode
  payment_provider?: string
  configured_mode?: PaymentMode
  payment_paused?: boolean
  can_checkout?: boolean
}
type WalletData = { deeplink?: string | null; qr_png?: string | null }

export function validEnvironment(value: PaymentInfo) {
  return value.sandbox === true ? value.payment_mode !== 'live'
    : value.sandbox === false && value.payment_provider === 'momo' &&
      (value.payment_mode === 'live' || (value.payment_mode === 'disabled' && value.configured_mode === 'live'))
}

export interface Checkout extends WalletData {
  mode?: PaymentMode
  provider?: string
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
export type Language = 'vi' | 'en'
export type Policy = 'terms' | 'refund' | 'privacy'
export const policies: Policy[] = ['terms', 'refund', 'privacy']
export interface Seller {
  name: string
  tax_id: string
  address: string
  email: string
  included: boolean | null
}
export interface Publication {
  seller: Seller
  draft: boolean
  version: string
  days: number | null
  documents: Record<Language, Record<Policy, [string, string][]>>
}
export interface Agreement { accepted: true; version: string; language: Language }
export const languageOf = (lang: string): Language => lang.startsWith('en') ? 'en' : 'vi'
export interface SupportResult { order: string; status: keyof typeof supportLabels; gateway?: string }
export const supportLabels = {
  active:'granted', scheduled:'scheduled', ended:'ended', pending:'wait', review:'issue', waiting:'waiting',
}
export interface OrderDetail extends Order, Term, PaymentInfo {
  redirect?: string | null
  consent?: {version: string; at: string; language: Language; publication: Publication} | null
  receipt?: {number: string; issued_at: string; legacy: boolean; draft: boolean; seller: Seller
    buyer: {account: string; email: string | null} | null; words: Record<Language, string>} | null
  support_status?: SupportResult['status'] | null
  subscription: Period | null
  refunds: {amount: number; state: string; created_at: string; settled_at: string | null}[]
}
export interface HistoryPage extends PaymentInfo { items: Order[]; has_more: boolean; offset: number; limit: number }
export type Listing = (Offer & { popular?: boolean; fallback?: false }) | (Plan & { fallback: true; popular?: false })
export interface Catalog extends PaymentInfo { publication?: Publication; comparison?: Listing[]; items: Offer[]; as_of: string }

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
  if (!validCode(order.code) || (order.sandbox !== true && !(order.sandbox === false && order.mode === 'live' && order.provider === 'momo_live')) ||
      order.currency !== 'VND' ||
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
  const momo = (order.sandbox && order.provider === 'momo' && order.mode === 'sandbox' &&
    url.origin === 'https://test-payment.momo.vn') || (!order.sandbox && url.origin === 'https://payment.momo.vn')
  if (momo && url.pathname === '/v2/gateway/pay' && url.search) return url.href
  if (!order.sandbox || order.provider?.startsWith('momo') || (!mock && !vnpay)) throw Error('unsafe_checkout')
  return url.href
}

export function requestKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('')
}

export function comparePlans(catalog: Catalog) {
  const rows: Listing[] = catalog.comparison ?? catalog.items
  const features = [...new Set(rows.flatMap(row => row.features.map(item => item.code)))]
  const limits = planLimitKeys.filter(key =>
    key === 'daily_tokens' || key === 'monthly_tokens' || rows.some(row => row[key] != null))
  return { rows, features, limits }
}

export function matrixFeatures(plan: Plan, codes: string[]) {
  const available = new Map(plan.features.map(value => [value.code, value]))
  return codes.map(code => ({ code, value: available.get(code) }))
}

export function isCurrent(plan: Listing, current: Membership['current']) {
  return plan.package_code === current.package_code && (plan.fallback || plan.version === current.version)
}

// Checkout POST uses mode. The authenticated GET uses payment_mode and may be
// paused or from an older provider. Never use a return URL as a capability.
export function isWallet(provider?: string) {
  return provider === 'momo' || provider === 'momo_live'
}

export function walletSession(order: OrderDetail, now = Date.now()) {
  if (!isWallet(order.provider) || order.state !== 'pending' || order.needs_review ||
      order.payment_paused || order.payment_provider !== 'momo' || !validEnvironment(order) ||
      order.amount <= 0 || !Number.isFinite(Date.parse(order.expires_at)) ||
      Date.parse(order.expires_at) <= now || typeof order.redirect !== 'string' ||
      !/^https:\/\/[^\s#\\]+$/.test(order.redirect)) return null
  const mode = order.payment_mode
  if (order.sandbox ? mode !== 'sandbox' || order.provider !== 'momo'
    : mode !== 'live' || order.provider !== 'momo_live') return null
  let fallback: string
  try {
    fallback = safeDestination({...order, mode, redirect:order.redirect}, '', 'https://localhost/')
  } catch {
    return null
  }
  const qr = order.qr_png
  const link = order.deeplink
  return {
    fallback,
    qr: typeof qr === 'string' && qr.length <= 160000 &&
      /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/.test(qr) ? qr : null,
    link: typeof link === 'string' && link.length <= 4096 &&
      /^momo:\/\/app\?[^\s#\\]+$/.test(link) ? link : null,
  }
}

export function timeLeft(at: string, now: number) {
  const seconds = Math.ceil((Date.parse(at) - now) / 1000)
  if (!Number.isFinite(seconds) || seconds <= 0) return null
  return Math.floor(seconds / 60).toString().padStart(2,'0') + ':' + String(seconds % 60).padStart(2,'0')
}

export function walletPolling(row: OrderDetail, started: number, now = Date.now()) {
  if (!isWallet(row.provider) || resultKind(row) !== 'pending' || !timeLeft(row.expires_at,now)) return false
  const elapsed = now-started
  return elapsed < 12000 ? 2000 : elapsed < pollTimeout ? 5000 : 15000
}
