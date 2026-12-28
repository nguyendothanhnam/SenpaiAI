import { planLabel } from '../../../frontend/src/features/aiPackageLabels'
import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { usePathname, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useQuery, useQueryClient } from 'react-query'
import { useTranslation } from 'react-i18next'
import {
  activeQuotaAlerts, aiPlanQueryKey, aiPlansPath, aiPolicyNotice, allowedAiFeatures, firstQuotaAlert,
  formatPlanReset, isAiUsageSurface, modeLabels, planPeriods, requestLimitKeys, quotaAlertKey, quotaAlertLabels,
  shouldRefreshAiPlan, usageProgress, usedExternalAi, type AiEffectivePlan,
} from '../../../shared-games/ai-plans'
import { api } from '../api/services'
import { getErrorMessage } from '../utils/getErrorMessage'
import { AppText, Button, Card, ErrorNotice, Muted, Progress } from './ui'

function useAiPlan(userId: number, enabled = true) {
  return useQuery(aiPlanQueryKey(userId), ({ signal }) =>
    api.get<AiEffectivePlan>(aiPlansPath, { signal }).then(response => response.data),
  { enabled, staleTime: 30_000, refetchOnWindowFocus: true, refetchInterval: enabled ? 60_000 : false, retry: 1 })
}

export function AiPlansPanel({ userId, compact = false }: { userId: number; compact?: boolean }) {
  const { t, i18n } = useTranslation('settings')
  const query = useAiPlan(userId)
  const plan = query.data
  const number = (amount: number) => amount.toLocaleString(i18n.language)
  const alerts = activeQuotaAlerts(plan)
  const features = plan ? allowedAiFeatures(plan) : []
  return <Card>
    {query.isLoading && <AppText accessibilityLiveRegion="polite">{t('aiPlans.loading')}</AppText>}
    {query.isError && <ErrorNotice message={getErrorMessage(query.error, i18n)} retry={() => void query.refetch()} />}
    {plan && <>
      {!compact && <AppText accessibilityRole="header" style={{ fontWeight: '700' }}>{plan.version === null ? planLabel(t, plan.package.code, plan.package.name)
        : t('aiPlans.planVersion', { code: planLabel(t, plan.package.code, plan.package.name), version: plan.version })}</AppText>}
      {plan.enforcement_mode && <Muted>{t(modeLabels[plan.enforcement_mode])}</Muted>}
      {plan.ai_locked && plan.enforcement_mode === 'enforce' && <Muted>{t('details.ai_access_locked', { ns: 'errors' })}</Muted>}
      {plan.legacy_policy && <Muted>{t('aiPlans.legacy')}</Muted>}
      {planPeriods(plan).map(({ period, label, used, limit, reference, reset }) => {
        const alert = alerts.find(item => item.period === period)
        return <View key={period} style={{ gap: 4 }}>
          <AppText style={{ fontWeight: '600' }}>{t(label)}{reference && ' · ' + t('aiPlans.reference')}</AppText>
          <AppText>{limit === null ? t('aiPlans.usedUnlimited', { used: number(used) })
            : t('aiPlans.usedOfLimit', { used: number(used), limit: number(limit) })}</AppText>
          {limit !== null && <Progress current={usageProgress(used, limit)} total={limit} label={t(label)} />}
          {alert && <AppText>{t(quotaAlertLabels[period][alert.level])}</AppText>}
          <Muted>{t('aiPlans.resetsAt', { time: formatPlanReset(reset, i18n.language, plan.timezone) })}</Muted>
        </View>
      })}
      {!compact && requestLimitKeys.map(key => {
        const value = plan.limits[key] ?? plan.published_limits?.[key]
        return value == null ? null : <AppText key={key}>{t('compare.' + key,{ns:'payments'})} · {number(value)}</AppText>
      })}
      {!compact && plan.allowed_features && <View style={{ gap: 4 }}>
        <AppText accessibilityRole="header" style={{ fontWeight: '600' }}>{t('aiPlans.allowedFeatures')}</AppText>
        {features.length ? features.map(feature => <AppText key={feature}>{t(`aiPlans.features.${feature}`)}</AppText>)
          : <Muted>{t('aiPlans.noFeatures')}</Muted>}
      </View>}
      {!compact && <Muted>{t('aiPlans.tokenHelp')}</Muted>}
      {!!plan.external_ai_features?.length && <Muted>{t('aiPlans.externalPrivacy')}</Muted>}
    </>}
  </Card>
}

export function AiPolicyNotice({ userId }: { userId: number }) {
  const { t, i18n } = useTranslation('settings')
  const router = useRouter()
  const pathname = usePathname()
  const insets = useSafeAreaInsets()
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
  if (!notice && !external && !warning) return null
  const quotaDenied = notice?.code === 'ai_token_quota_exhausted'
  const reset = notice?.resetAt ?? (!notice ? warning?.reset_at : undefined)
  return <Card style={{ position: 'absolute', left: insets.left + 12, right: insets.right + 12,
    top: insets.top + 8, zIndex: 50, elevation: 8 }}>
    {notice ? <AppText accessibilityLiveRegion="polite">
      {quotaDenied ? t(notice.fallback ? 'aiPlans.quotaFallback' : 'aiPlans.quotaDenied')
        : notice.fallback ? t('aiPlans.fallbackNotice') : t(`details.${notice.code}`, { ns: 'errors' })}
    </AppText> : warning && <AppText accessibilityLiveRegion="polite">{t(quotaAlertLabels[warning.period][warning.level])}</AppText>}
    {reset && plan && <Muted>{t('aiPlans.resetsAt', { time: formatPlanReset(reset, i18n.language, plan.timezone) })}</Muted>}
    {external && <AppText accessibilityLiveRegion="polite">{t('aiPlans.externalPrivacy')}</AppText>}
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      <Button title={t('aiPlans.viewUsage')} onPress={() => {
        dismiss()
        router.navigate('/ai-plan')
      }} />
      <Button variant="text" title={t('aiPlans.dismiss')} onPress={dismiss} />
    </View>
  </Card>
}
