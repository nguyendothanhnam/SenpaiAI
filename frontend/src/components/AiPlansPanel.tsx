import { planLabel } from '../features/aiPackageLabels'
import { useEffect, useRef, useState } from 'react'
import { BookOpen, CalendarDays, Check, Clock, Info, Library, MessageSquare, Sun } from 'lucide-react'
import { useQuery, useQueryClient } from 'react-query'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router-dom'
import {
  activeQuotaAlerts, aiPlanQueryKey, aiPlansPath, aiPolicyNotice, allowedAiFeatures, firstQuotaAlert,
  formatPlanReset, isAiUsageSurface, modeLabels, planPeriods, requestLimitKeys, quotaAlertKey, quotaAlertLabels,
  shouldRefreshAiPlan, usageProgress, usedExternalAi, type AiEffectivePlan,
} from '../../../shared-games/ai-plans'
import { api } from '../services/api'
import { getErrorMessage } from '../utils/getErrorMessage'

function useAiPlan(userId: number, enabled = true) {
  return useQuery(aiPlanQueryKey(userId), ({ signal }) =>
    api.get<AiEffectivePlan>(aiPlansPath, { signal }).then(response => response.data),
  { enabled, staleTime: 30_000, refetchOnWindowFocus: true, refetchInterval: enabled ? 60_000 : false, retry: 1 })
}

function TokenInfoToggle({ plan }: { plan?: AiEffectivePlan }) {
  const { t } = useTranslation('settings')
  return <details className="plan-token-info">
    <summary><Info size={16} aria-hidden />{t('aiPlans.whatIsToken')}</summary>
    <p>{t('aiPlans.tokenHelp')}</p>
    {plan && <p className="mt-1 font-medium">{plan.version === null ? planLabel(t, plan.package.code, plan.package.name) : t('aiPlans.planVersion', { code: planLabel(t, plan.package.code, plan.package.name), version: plan.version })}</p>}
  </details>
}

type UsagePeriod = ReturnType<typeof planPeriods>[number]
type UsageAlert = ReturnType<typeof activeQuotaAlerts>[number]

function UsageStatCard({ item, timezone, alert }: { item: UsagePeriod; timezone: string; alert?: UsageAlert }) {
  const { t, i18n } = useTranslation('settings')
  const { period, reference, label, used, limit, reset } = item
  const Icon = period === 'day' ? Sun : CalendarDays
  const id = 'ai-usage-' + period
  const number = (amount: number) => amount.toLocaleString(i18n.language)
  return <div className="plan-card plan-stat" data-alert={alert?.level}>
    <dt id={id} className="pay-inline font-semibold">
      <span className="plan-icon"><Icon size={18} aria-hidden /></span>{t(label)}{reference && <small>{t('aiPlans.reference')}</small>}
    </dt>
    <dd className="flex flex-wrap items-baseline gap-x-1.5 text-sm font-medium tabular-nums">
      <strong className="text-2xl font-bold tracking-tight">{number(used)}</strong>
      <span className="pay-muted">{limit === null ? t('aiPlans.unlimitedTokens')
        : t('aiPlans.tokenLimit', { limit: number(limit) })}</span>
    </dd>
    <dd>
      {limit !== null ? <progress aria-labelledby={id} value={usageProgress(used, limit)} max={limit} />
        : <div className="plan-track" aria-hidden />}
    </dd>
    {alert && <dd className="plan-warning">{t(quotaAlertLabels[period][alert.level])}</dd>}
    <dd className="pay-inline pay-muted text-[13px]"><Clock size={14} aria-hidden />
      {t('aiPlans.resetsAt', { time: formatPlanReset(reset, i18n.language, timezone) })}
    </dd>
  </div>
}

const featureGroups = [
  { name: 'study', icon: BookOpen, codes: ['analysis_grammar', 'analysis_translate', 'analysis_jlpt_level', 'dictionary'] },
  { name: 'practice', icon: MessageSquare, codes: ['chat', 'grammar_practice', 'internship', 'voice', 'speech_transcription'] },
  { name: 'library', icon: Library, codes: ['library', 'listening', 'shiritori'] },
] as const

const knownFeatures = new Set<string>(featureGroups.flatMap(group => group.codes))

function FeatureGroupList({ features }: { features: ReturnType<typeof allowedAiFeatures> }) {
  const { t } = useTranslation('settings')
  const allowed = new Set<string>(features)
  return <section className="plan-card plan-features pay-panel">
    <h2 className="text-lg font-bold">{t('aiPlans.allowedFeatures')}</h2>
    {!features.length ? <p className="pay-muted mt-2 text-sm">{t('aiPlans.noFeatures')}</p> :
      <div className="plan-groups">
        {featureGroups.map(({ name, icon: Icon, codes }) => {
          const included: string[] = codes.filter(code => allowed.has(code))
          if (name === 'library') included.push(...features.filter(code => !knownFeatures.has(code)))
          if (!included.length) return null
          return <div key={name} className="min-w-0">
            <h3 className="pay-inline font-semibold"><Icon size={17} aria-hidden />{t(`aiPlans.groups.${name}`)}</h3>
            <ul className="mt-3 space-y-2.5 text-sm">
              {included.map(code => <li key={code} className="flex items-start gap-2">
                <Check className="mt-0.5 shrink-0" size={16} aria-hidden strokeWidth={2.5} />
                {t(`aiPlans.features.${code}`, {defaultValue:code})}
              </li>)}
            </ul>
          </div>
        })}
      </div>}
  </section>
}

export function AiPlansPanel({ userId }: { userId: number }) {
  const { t, i18n } = useTranslation('settings')
  const section = useRef<HTMLElement>(null)
  const { hash } = useLocation()
  useEffect(() => {
    if (hash === '#ai-usage') {
      section.current?.scrollIntoView()
      section.current?.focus({ preventScroll: true })
    }
  }, [hash])
  const query = useAiPlan(userId)
  const plan = query.data
  const alerts = activeQuotaAlerts(plan)
  const features = plan ? allowedAiFeatures(plan) : []

  return <section ref={section} id="ai-usage" tabIndex={-1} aria-labelledby="ai-usage-title"
    className="plan-usage scroll-mt-24 space-y-4">
    <div className="plan-usage-head space-y-1">
      <div className="pay-heading">
        <h2 id="ai-usage-title" className="font-heading text-lg font-bold">{t('aiPlans.usageTitle')}</h2>
        <TokenInfoToggle plan={plan} />
      </div>
      {plan?.enforcement_mode && <p className="pay-muted text-[13px]">{t(modeLabels[plan.enforcement_mode])}</p>}
    </div>
    {query.isLoading && <p className="plan-card p-4" role="status">{t('aiPlans.loading')}</p>}
    {query.isError && <div role="alert" className="plan-card space-y-2 p-4">
      <p>{getErrorMessage(query.error)}</p>
      <button type="button" className="min-h-11 underline" onClick={() => void query.refetch()}>{t('aiPlans.retry')}</button>
    </div>}
    {plan && <>
      {plan.ai_locked && plan.enforcement_mode === 'enforce' && <p className="plan-card plan-warning p-4">{t('details.ai_access_locked', { ns: 'errors' })}</p>}
      {plan.legacy_policy && <p className="pay-muted text-sm">{t('aiPlans.legacy')}</p>}
      <dl className="grid gap-4 sm:grid-cols-2">
        {planPeriods(plan).map(item => <UsageStatCard key={item.period} item={item} timezone={plan.timezone}
          alert={alerts.find(alert => alert.period === item.period)} />)}
      </dl>
      <dl className="flex flex-wrap gap-2 text-sm">
        {requestLimitKeys.map(key => {
          const value = plan.limits[key] ?? plan.published_limits?.[key]
          return value == null ? null : <div key={key} className="plan-card flex flex-wrap items-center gap-2 px-3 py-2">
            <dt className="pay-muted">{t('compare.' + key,{ns:'payments'})}</dt>
            <dd className="font-semibold tabular-nums">{value.toLocaleString(i18n.language)}</dd>
          </div>
        })}
      </dl>
      {plan.allowed_features && <FeatureGroupList features={features} />}
      {!!plan.external_ai_features?.length && <p className="pay-muted text-[13px]">{t('aiPlans.externalPrivacy')}</p>}
    </>}
  </section>
}

export function AiPolicyNotice({ userId }: { userId: number }) {
  const { t, i18n } = useTranslation('settings')
  const { pathname } = useLocation()
  const client = useQueryClient()
  const [notice, setNotice] = useState<ReturnType<typeof aiPolicyNotice>>()
  const [external, setExternal] = useState(false)
  const [usagePath, setUsagePath] = useState<string>()
  const [dismissed, setDismissed] = useState<string[]>([])
  const informed = useRef(false)
  const location = useRef(pathname)
  location.current = pathname
  const active = pathname !== '/ai-plan' && (isAiUsageSurface(pathname) || usagePath === pathname)
  const plan = useAiPlan(userId, active || !!notice).data
  const latest = active ? firstQuotaAlert(plan) : undefined
  const warning = latest && !dismissed.includes(quotaAlertKey(latest)) ? latest : undefined

  useEffect(() => {
    let mounted = true
    const observer = (response: { headers?: unknown; data?: unknown } | undefined, fallback: boolean) => {
      if (!mounted || !response) return
      if (!informed.current && usedExternalAi(response)) {
        informed.current = true
        setExternal(true)
      }
      const next = aiPolicyNotice(response, fallback)
      if (next) setNotice(next)
      if (shouldRefreshAiPlan(response, next)) {
        setUsagePath(location.current)
        void client.invalidateQueries(aiPlanQueryKey(userId), { exact: true }, { cancelRefetch: true })
      }
    }
    const interceptor = api.interceptors.response.use(response => {
      observer(response, true)
      return response
    }, error => {
      observer(error?.response, false)
      return Promise.reject(error)
    })
    return () => { mounted = false; api.interceptors.response.eject(interceptor) }
  }, [client, userId])

  function dismiss() {
    if (warning && (!notice || notice.code === 'ai_token_quota_exhausted')) {
      setDismissed(keys => [...keys.slice(-15), quotaAlertKey(warning)])
    }
    setNotice(undefined)
    setExternal(false)
  }
  if (!notice && !warning && !external) return null
  const quotaDenied = notice?.code === 'ai_token_quota_exhausted'
  const reset = notice?.resetAt ?? (!notice ? warning?.reset_at : undefined)
  return <aside role="status" className="theme-card fixed inset-x-3 top-3 z-50 ml-auto max-w-md space-y-2 p-4 shadow-lg">
    {notice ? <p>{quotaDenied ? t(notice.fallback ? 'aiPlans.quotaFallback' : 'aiPlans.quotaDenied')
      : notice.fallback ? t('aiPlans.fallbackNotice') : t(`details.${notice.code}`, { ns: 'errors' })}</p>
      : warning && <p>{t(quotaAlertLabels[warning.period][warning.level])}</p>}
    {reset && plan && <p className="text-sm">{t('aiPlans.resetsAt', {
      time: formatPlanReset(reset, i18n.language, plan.timezone),
    })}</p>}
    {external && <p>{t('aiPlans.externalPrivacy')}</p>}
    <div className="flex flex-wrap items-center gap-x-4">
      <Link to="/ai-plan#ai-usage" onClick={dismiss} className="inline-flex min-h-11 items-center font-medium underline">
        {t('aiPlans.viewUsage')}
      </Link>
      <button type="button" className="min-h-11" onClick={dismiss}>{t('aiPlans.dismiss')}</button>
    </div>
  </aside>
}
