import type { Audit } from './api'

type Snapshot = Record<string, unknown>
const metadata = new Set(['operation', 'owners', 'builtin', 'operation_id', 'account_id', 'id', 'reason', 'count', 'name_key', 'description_key'])
const observations = new Set(['account_exported', 'account_sessions_revoked'])

function object(value: unknown): value is Snapshot {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function flatten(data: Snapshot, prefix = '', result: Snapshot = {}) {
  for (const [name, value] of Object.entries(data)) {
    if (metadata.has(name)) continue
    const key = prefix ? prefix + '.' + name : name
    if (object(value)) flatten(value, key, result)
    else if (value != null) result[key] = value
  }
  return result
}

export function auditChanges(row: Audit) {
  const before = row.before ?? {}
  const after = row.after ?? {}
  if (observations.has(row.action)) return []
  if (after.operation === 'delete' && row.kind === 'shop') return [{ key: 'status', old: before.status, next: after.status }]
  let previous = before
  let current = after
  if (object(after.state)) {
    current = after.state
    if (after.package) current = { ...current, package_code: after.package }
  }
  if (['account_soft_delete', 'account_purge'].includes(row.action)) {
    previous = { status: before.status }
    current = { status: after.state }
  }
  if (row.action === 'ai_subscription_revoked') {
    previous = { state: before.state }
    current = { state: after.state, revoked_at: after.revoked_at }
  }
  if (row.action === 'ai_override_removed') current = {}
  if (row.action === 'ai_offer_activation') {
    previous = { number: before.number, offer: before.offer }
    current = { number: after.number, offer: after.offer }
  }
  if (row.action === 'ai_refund_timeout') {
    previous = { state: before.state }
    current = { state: after.state }
  }
  const left = flatten(previous)
  const right = flatten(current)
  return Array.from(new Set([...Object.keys(left), ...Object.keys(right)]))
    .filter(key => JSON.stringify(left[key]) !== JSON.stringify(right[key]))
    .map(key => ({ key, old: left[key], next: right[key] }))
}

export function auditExplanation(row: Audit) {
  if (observations.has(row.action)) return row.action
  if (['ai_override_removed', 'admin_account_deleted'].includes(row.action)) return row.action
  if (row.before != null) return ''
  switch (row.action) {
    case 'account_password_changed':
    case 'account_auto_unlock':
    case 'account_locked':
    case 'account_unlocked':
    case 'account_password_reset':
    case 'account_purge':
    case 'account_soft_delete':
    case 'account_created':
    case 'ai_override_set':
    case 'ai_package_assigned':
    case 'ai_offer_activation':
    case 'ai_package_created':
    case 'ai_draft_created':
    case 'ai_subscription_granted':
    case 'audit_cleanup':
    case 'audit_exported':
      return row.action
    default: return 'missing'
  }
}

export function rememberedFilters(key: string): Record<string, string> {
  try {
    const data = JSON.parse(sessionStorage.getItem(key) || '{}')
    return Object.fromEntries(Object.entries<string>(data).filter(([name, value]) =>
      ['actor', 'action', 'kind', 'start', 'end', 'reason'].includes(name) && typeof value === 'string'))
  } catch { return {} }
}

// Match only values already present in the authorized, masked response.
export function matchesAudit(row: Audit, search: string, display: string[]) {
  const normalize = (text: string) => text.toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd')
  const query = normalize(search.trim())
  if (!query) return true
  const data = { ...row.before, ...row.after }
  const terms = [...display, row.id, row.action, data.operation_id, row.package_code, row.package_name,
    data.item_id, data.order, data.code, row.actor?.username, row.actor?.email, row.target?.username, row.target?.email]
  return terms.some(term => term != null && normalize(String(term)).includes(query))
}

export function auditTone(row: Audit) {
  const { action, after } = row
  if (row.kind === 'shop') {
    if (after?.operation === 'create' || after?.operation === 'restore') return 'positive'
    if (after?.operation === 'delete' || after?.operation === 'archive') return 'danger'
  }
  if (action === 'account_ai_lock_changed') return after?.ai_locked ? 'danger' : 'positive'
  if (action === 'account_access_changed' && row.before?.ai_locked !== after?.ai_locked && after?.ai_locked) return 'danger'
  if (['account_role_changed', 'account_access_changed', 'ai_package_assigned', 'ai_override_set',
    'ai_override_removed', 'ai_subscription_granted'].includes(action)) return 'permission'
  if (['account_locked', 'account_sessions_revoked', 'account_purge', 'account_soft_delete',
    'admin_account_deleted', 'ai_subscription_revoked', 'ai_version_retired', 'ai_order_cancel',
    'ai_schedule_rejected', 'audit_cleanup', 'ai_refund_timeout'].includes(action)) return 'danger'
  if (['account_unlocked', 'account_auto_unlock', 'account_created', 'ai_package_created',
    'ai_draft_created', 'ai_version_activated', 'ai_version_seeded'].includes(action)) return 'positive'
  return 'update'
}
