import type { TFunction } from 'i18next'

// Only localize the seed's own text. Names and copy changed by an administrator are authoritative.
export function planLabel(t: TFunction, code: string, stored?: string | null, field: 'name' | 'description' = 'name') {
  if (!['default', 'standard', 'pro'].includes(code)) return stored || code
  const key = 'aiPlans.presets.' + code + '.' + field
  const original = t(key, { ns: 'settings', lng: 'vi' })
  const placeholder = field === 'name' && code === 'default' && (!stored || stored === 'Default' || stored === code)
  if (!placeholder && stored !== original) return stored || (field === 'name' ? code : '')
  return t(key, { ns: 'settings', defaultValue: stored || code })
}
