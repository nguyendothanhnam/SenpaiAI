export const aiPlansPath = '/ai-plans/effective'
export const aiPlanQueryKey = (userId: number) => ['ai-effective-plan', userId] as const

export interface AiQuotaAlert {
  period: 'day' | 'month'
  level: 'near' | 'exhausted'
  reset_at: string
}

export const requestLimitKeys = ["requests_per_minute", "max_input_tokens", "max_output_tokens", "max_tokens_per_request", "max_context_length"] as const
type RequestLimits = Partial<Record<typeof requestLimitKeys[number], number | null>>

type Usage = { today_tokens: number; month_tokens: number }
export interface AiEffectivePlan {
  package: { code: string; name: string; description: string }
  version: number | null
  allowed_features?: string[]
  limits: RequestLimits & { daily_tokens: number | null; monthly_tokens: number | null }
  legacy_policy?: boolean
  published_limits?: Partial<Record<keyof AiEffectivePlan['limits'], number | null>>
  usage: Usage
  quota_usage?: Usage
  quota_alerts?: AiQuotaAlert[]
  reset_at: { day: string; month: string }
  timezone: string
  ai_locked: boolean
  external_ai_features?: string[]
  enforcement_mode?: 'off' | 'observe' | 'enforce'
}

export const modeLabels = {
  off: 'aiPlans.modeOff',
  observe: 'aiPlans.modeObserve',
  enforce: 'aiPlans.modeEnforce',
} as const

export const quotaAlertLabels = {
  day: { near: 'aiPlans.nearDay', exhausted: 'aiPlans.exhaustedDay' },
  month: { near: 'aiPlans.nearMonth', exhausted: 'aiPlans.exhaustedMonth' },
} as const

export const aiFeatureNames = [
  'analysis_grammar', 'analysis_translate', 'analysis_jlpt_level', 'chat', 'dictionary',
  'grammar_practice', 'internship', 'library', 'listening', 'shiritori', 'voice', 'speech_transcription',
] as const

export function allowedAiFeatures(plan: AiEffectivePlan) {
  return aiFeatureNames.filter(feature => plan.allowed_features?.includes(feature))
}

export function planPeriods(plan: AiEffectivePlan) {
  const { today_tokens, month_tokens } = plan.quota_usage ?? plan.usage
  function cap(key: keyof AiEffectivePlan['limits']) {
    const effective = plan.limits[key]
    const reference = effective === null ? plan.published_limits?.[key] : null
    return { limit: effective ?? reference ?? null, reference: reference != null }
  }
  return [
    { period: 'day', label: 'aiPlans.todayUsage', used: today_tokens, ...cap('daily_tokens'), reset: plan.reset_at.day },
    { period: 'month', label: 'aiPlans.monthUsage', used: month_tokens, ...cap('monthly_tokens'), reset: plan.reset_at.month },
  ] as const
}

export function usageProgress(used: number, limit: number) {
  return Math.min(limit, Math.max(0, used))
}

export function activeQuotaAlerts(plan: AiEffectivePlan | undefined, now = Date.now()) {
  if (!plan || plan.enforcement_mode !== 'enforce' || plan.ai_locked) return []
  return (plan.quota_alerts ?? []).filter(alert => Date.parse(alert.reset_at) > now)
}

export function firstQuotaAlert(plan: AiEffectivePlan | undefined, now = Date.now()) {
  const alerts = activeQuotaAlerts(plan, now)
  return alerts.find(alert => alert.period === 'month' && alert.level === 'exhausted')
    ?? alerts.find(alert => alert.level === 'exhausted')
    ?? alerts.find(alert => alert.period === 'month')
    ?? alerts[0]
}

export function quotaAlertKey(alert: AiQuotaAlert) {
  return [alert.period, alert.level, alert.reset_at].join(':')
}

// Route visibility only. Whether a model call uses or exceeds a quota is decided by the server.
export function isAiUsageSurface(path: string) {
  return /^\/(chat|conversation|grammar(?:-lesson|-progress)?|voice|library(?:-document|-editor)?|listening(?:-editor)?|interview|internship|kanji|learning|games)(\/|$)/.test(path)
}

const policyCodes = new Set([
  'ai_access_locked', 'ai_feature_unavailable', 'ai_request_rate_exceeded',
  'ai_token_quota_exhausted', 'ai_request_too_large', 'ai_model_unavailable',
  'ai_policy_unavailable', 'ai_service_unavailable',
  'ai_emergency_disabled', 'ai_system_budget_exhausted', 'ai_external_unavailable', 'ai_price_unavailable',
])

export function usedExternalAi(response?: { headers?: unknown }) {
  return (response?.headers as Record<string, unknown> | undefined)?.['x-ai-external'] === '1'
}

export function aiPolicyNotice(response?: { data?: unknown; headers?: unknown }, fallback = false) {
  const headers = response?.headers as Record<string, unknown> | undefined
  const data = response?.data as { detail?: { code?: unknown; reset_at?: unknown } } | undefined
  const code = fallback ? headers?.['x-ai-fallback'] : data?.detail?.code
  if (typeof code !== 'string' || !policyCodes.has(code)) return
  const resetAt = data?.detail?.reset_at
  return !fallback && code === 'ai_token_quota_exhausted' && typeof resetAt === 'string' && Number.isFinite(Date.parse(resetAt))
    ? { code, fallback, resetAt } : { code, fallback }
}

export function shouldRefreshAiPlan(response?: { headers?: unknown }, notice?: ReturnType<typeof aiPolicyNotice>) {
  return (response?.headers as Record<string, unknown> | undefined)?.['x-ai-usage-changed'] === '1'
    || notice?.code === 'ai_token_quota_exhausted'
}

export function formatPlanReset(value: string, language: string, timeZone: string) {
  return new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short', timeZone })
    .format(new Date(value))
}
