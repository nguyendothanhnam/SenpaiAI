import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from 'react-query'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router-dom'
import {
  activeQuotaAlerts, aiPlanQueryKey, aiPlansPath, aiPolicyNotice, allowedAiFeatures, firstQuotaAlert,
  formatPlanReset, isAiUsageSurface, modeLabels, planPeriods, quotaAlertKey, quotaAlertLabels,
  shouldRefreshAiPlan, usageProgress, usedExternalAi, type AiEffectivePlan,
} from '../../../shared-games/ai-plans'
import { api } from '../services/api'
import { getErrorMessage } from '../utils/getErrorMessage'

function useAiPlan(userId: number, enabled = true) {
  return useQuery(aiPlanQueryKey(userId), ({ signal }) =>
    api.get<AiEffectivePlan>(aiPlansPath, { signal }).then(response => response.data),
  { enabled, staleTime: 30_000, refetchOnWindowFocus: true, refetchInterval: enabled ? 60_000 : false, retry: 1 })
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
  const number = (amount: number) => amount.toLocaleString(i18n.language)
  const alerts = activeQuotaAlerts(plan)
  const features = plan ? allowedAiFeatures(plan) : []

  return <section ref={section} id="ai-usage" tabIndex={-1} aria-labelledby="ai-usage-title"
    className="theme-card scroll-mt-24 space-y-4 p-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--primary)] sm:p-5">
    <h2 id="ai-usage-title" className="text-lg font-semibold">{t('aiPlans.title')}</h2>
    {query.isLoading && <p role="status">{t('aiPlans.loading')}</p>}
    {query.isError && <div role="alert" className="space-y-2">
      <p>{getErrorMessage(query.error)}</p>
      <button type="button" className="min-h-11 underline" onClick={() => void query.refetch()}>{t('aiPlans.retry')}</button>
    </div>}
    {plan && <>
      <div>
        <p className="break-words font-medium">{plan.version === null ? plan.package.name
          : t('aiPlans.planVersion', { code: plan.package.name, version: plan.version })}</p>
        {plan.enforcement_mode && <p className="text-sm text-[color:var(--text-muted)]">{t(modeLabels[plan.enforcement_mode])}</p>}
      </div>
      {plan.ai_locked && plan.enforcement_mode === 'enforce' && <p>{t('details.ai_access_locked', { ns: 'errors' })}</p>}
      <dl className="grid gap-3 sm:grid-cols-2">
        {planPeriods(plan).map(({ period, label, used, limit, reset }) => {
          const alert = alerts.find(item => item.period === period)
          return <div key={period} className="min-w-0 space-y-1 rounded-lg border border-[color:var(--border)] p-3">
            <dt id={`ai-usage-${period}`} className="font-medium">{t(label)}</dt>
            <dd>{limit === null ? t('aiPlans.usedUnlimited', { used: number(used) })
              : t('aiPlans.usedOfLimit', { used: number(used), limit: number(limit) })}</dd>
            {limit !== null && <dd>
              <progress aria-labelledby={`ai-usage-${period}`} value={usageProgress(used, limit)} max={limit}
                className="block h-2 w-full appearance-none overflow-hidden rounded-full bg-[color:var(--accent)] [&::-moz-progress-bar]:bg-[color:var(--primary)] [&::-webkit-progress-bar]:bg-[color:var(--accent)] [&::-webkit-progress-value]:bg-[color:var(--primary)]" />
            </dd>}
            {alert && <dd className="text-sm font-medium">{t(quotaAlertLabels[period][alert.level])}</dd>}
            <dd className="text-sm text-[color:var(--text-muted)]">{t('aiPlans.resetsAt', {
              time: formatPlanReset(reset, i18n.language, plan.timezone),
            })}</dd>
          </div>
        })}
      </dl>
      {plan.allowed_features && <div>
        <h3 className="font-semibold">{t('aiPlans.allowedFeatures')}</h3>
        {features.length ? <ul className="mt-2 flex flex-wrap gap-2">
          {features.map(feature => <li key={feature} className="max-w-full break-words rounded-full bg-[color:var(--accent)] px-3 py-1 text-sm">
            {t(`aiPlans.features.${feature}`)}
          </li>)}
        </ul> : <p className="mt-1 text-sm">{t('aiPlans.noFeatures')}</p>}
      </div>}
      <p className="text-sm text-[color:var(--text-muted)]">{t('aiPlans.tokenHelp')}</p>
      {!!plan.external_ai_features?.length && <p className="text-sm text-[color:var(--text-muted)]">{t('aiPlans.externalPrivacy')}</p>}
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
  const active = pathname !== '/settings' && (isAiUsageSurface(pathname) || usagePath === pathname)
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
      <Link to="/settings#ai-usage" onClick={dismiss} className="inline-flex min-h-11 items-center font-medium underline">
        {t('aiPlans.viewUsage')}
      </Link>
      <button type="button" className="min-h-11" onClick={dismiss}>{t('aiPlans.dismiss')}</button>
    </div>
  </aside>
}
