import axios from 'axios'
import { API_BASE_URL } from '../../services/api'
import { adminEmail } from './logic'

const client = axios.create({ baseURL: API_BASE_URL, headers: { 'Content-Type': 'application/json' } })
const tokenKey = 'senpai-admin-access'
export const adminSessionEvent = 'senpai-admin-session'

export function adminToken() {
  return sessionStorage.getItem(tokenKey)
}

function setAdminToken(value: string | null) {
  if (value) sessionStorage.setItem(tokenKey, value)
  else sessionStorage.removeItem(tokenKey)
  window.dispatchEvent(new Event(adminSessionEvent))
}

export async function adminLogin(password: string) {
  const response = await client.post<{ access_token: string }>(
    '/admin/ai/auth/login', { email: adminEmail, password },
  )
  setAdminToken(response.data.access_token)
}

export function clearAdminToken(expected: string | null) {
  if (expected && adminToken() === expected) setAdminToken(null)
}

export async function adminLogout() {
  const token = adminToken()
  try {
    await client.post(root + '/auth/logout', {}, { headers: authorization(token), timeout: 10_000 })
  } catch (error) {
    if (!axios.isAxiosError(error) || ![401, 403].includes(error.response?.status ?? 0)) throw error
  }
  clearAdminToken(token)
}

function authorization(token: string | null) {
  return token ? { Authorization: `Bearer ${token}` } : {}
}

export type Mode = 'off' | 'observe' | 'enforce'
export type Role = 'user' | 'admin'
export type Limit = 'max_input_tokens' | 'max_output_tokens' | 'max_tokens_per_request' | 'max_context_length' | 'daily_tokens' | 'monthly_tokens' | 'requests_per_minute'
export const limits: Limit[] = ['max_input_tokens', 'max_output_tokens', 'max_tokens_per_request', 'max_context_length', 'daily_tokens', 'monthly_tokens', 'requests_per_minute']
export interface Choice { provider: string; model: string }
export type Task = 'simple' | 'complex'
export interface Configuration extends Record<Limit, number | null> {
  allowed_features: string[]
  models_by_feature: Record<string, Choice>
  models_by_task: Record<string, Partial<Record<Task, Choice>>>
  on_quota_exhausted: 'fallback' | 'reject'
  on_request_too_large: 'reject' | 'truncate'
}
export interface Plan { trial_price?: boolean; code: string; name: string; description: string; enabled: boolean; is_default: boolean; active_version: number | null; users_using: number }
export interface ComparedPlan extends Plan {
  limits: Record<Limit, number | null>
  features: string[]
  preserved: number
  custom_models: boolean
  offer: { price_vnd: number; term_unit: 'day' | 'month'; term_count: number } | null
}
export interface Version {
  trial_price?: boolean
  number: number; state: 'draft' | 'active' | 'retired'; configuration: Configuration; notes: string; users_using: number
  created_at: string; effective_at: string | null; activated_at: string | null; withdrawn_at: string | null
}
export interface Account {
  status: 'active' | 'locked' | 'deleted'
  locked_at: string | null; locked_until: string | null; locked_by: number | null; lock_reason: string | null
  last_login_at: string | null; lock_public: boolean; must_change: boolean; deleted_at: string | null
  id: number; username: string; email: string; is_active: boolean; ai_locked: boolean; role: Role
  package: Pick<Plan, 'code' | 'name'>; version: number | null; monthly_limit: number | null; quota_month_tokens: number
}
export interface Usage {
  day?: string; feature?: string; provider?: string; model?: string; user_id?: number
  total_tokens: number; calls: number; estimated_cost_microusd: number
}
export interface Overview {
  today: string; start: string; end: string; today_tokens: number; month_tokens: number; totals: Usage
  error_rate: number | null; median_latency_ms: number | null
  by_day: Usage[]; by_feature: Page<Usage>; by_model: Page<Usage>; top_users: Page<Usage>
}
export interface Operations {
  controls: { disabled: boolean; disabled_features: string[] }
  quota_mode: Mode; timezone: string; today: string; default_package: string; features: string[]; models: Record<string, string[]>
}
export interface Override { kind: Limit; value: number; expires_at: string | null; reason: string }
export interface UsageEvent { id: string; started_at: string; feature: string; provider: string; model: string; input_tokens: number; output_tokens: number; outcome: string }
export interface AccountUsage extends Page<UsageEvent> { account: Account; by_day: Usage[]; by_feature: Usage[]; overrides: Override[]; start: string; end: string }
export interface Difference { field: string; before: unknown; after: unknown }
export interface AuditPerson { id: number; username?: string; email?: string; deleted?: boolean }
export interface Audit {
  id: string; actor_id: number | null; target_id: number | null; source: string; action: string
  before: Record<string, unknown> | null; after: Record<string, unknown> | null; created_at: string
  actor?: AuditPerson | null; target?: AuditPerson | null; kind?: string
  package_name?: string; package_code?: string
}
export interface Page<T> { items: T[]; has_more: boolean }
export const pageSize = 20
export const root = '/admin/ai'
export function read<T>(path: string, params?: object) {
  const token = adminToken()
  return client.get<T>(root + path, { params, headers: authorization(token) }).then(response => response.data, error => {
    if (error.response?.status === 401) clearAdminToken(token)
    throw error
  })
}
export function write<T>(method: 'post' | 'put' | 'patch', path: string, data: unknown) {
  const token = adminToken()
  return client.request<T>({ method, url: root + path, data, headers: authorization(token) }).then(response => response.data, error => {
    if (error.response?.status === 401) clearAdminToken(token)
    throw error
  })
}

export function exportAccount(id: number, data: unknown) {
  return download('/users/' + id + '/export', data, 'account-' + id + '.zip')
}

export function exportAudit(params: object, reason: string, labels: Record<string, string>) {
  return download('/audit/export', { confirm: true, reason, labels }, 'audit.csv', params)
}

export function reconciliationFile() {
  return download('/payments/reconciliation.csv', undefined, 'reconciliation.csv', undefined, 'get')
}

async function download(path: string, data: unknown, filename: string, params?: object, method: 'get'|'post' = 'post') {
  const token = adminToken()
  const file = await client.request<Blob>({ method, url: root + path, data, params,
    headers: authorization(token), responseType: 'blob',
  }).catch(error => {
    if (error.response?.status === 401) clearAdminToken(token)
    throw error
  })
  const url = URL.createObjectURL(file.data)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 30000)
}


export function previewImage(file: File) {
  const token = adminToken()
  return client.post<{ image: string; digest: string }>(root + '/shop/preview', file, {
    headers: { ...authorization(token), 'Content-Type': 'application/octet-stream' },
    timeout: 30000,
  }).then(response => response.data, error => {
    if (error.response?.status === 401) clearAdminToken(token)
    throw error
  })
}
