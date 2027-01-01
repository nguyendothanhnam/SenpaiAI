import { useEffect, useState } from 'react'
import { router } from 'expo-router'
import Ionicons from '@expo/vector-icons/Ionicons'
import { StyleSheet, View } from 'react-native'
import { useQuery } from 'react-query'
import { useTranslation } from 'react-i18next'
import { dailyAPI, rewardsAPI } from '../api/services'
import { useAuth } from '../auth/AuthProvider'
import { useTheme } from '../theme/ThemeProvider'
import { getErrorMessage } from '../utils/getErrorMessage'
import { formatCountdown, formatServerDate, recentServerDates, remainingToServerMidnight } from '../utils/date'
import { AppText, Button, Card, EmptyBanner, ErrorNotice, Muted, Progress, Screen, Title, styles } from '../components/ui'
import { InfoBottomSheet } from '../components/InfoBottomSheet'
import { RewardSummary } from '../components/daily/RewardSummary'
import { SkeletonList } from '../components/SkeletonList'
import {PracticeReport} from '../components/grammar/PracticeSets'

export function DailyScreen() {
  const { user } = useAuth()
  const { colors } = useTheme()
  const { t, i18n } = useTranslation('common')
  const { t: mobile } = useTranslation('mobile')
  const task = useQuery(['daily-overview', user?.id], dailyAPI.today, { enabled: !!user, refetchInterval: 60000, staleTime: 0 })
  const rewards = useQuery(['rewards', user?.id], rewardsAPI.me, { enabled: !!user })
  const history = useQuery(['daily-history', user?.id, 7], () => dailyAPI.history(7), { enabled: !!user })
  const [now, setNow] = useState(() => performance.now())
  const current = task.data
  const remaining = current ? remainingToServerMidnight(current.date, current.server_now_ms, current.received_at_ms, now) : null
  useEffect(() => {
    if (current?.status !== 'completed') return
    const timer = setInterval(() => setNow(performance.now()), 1000)
    return () => clearInterval(timer)
  }, [current?.status])
  const refetchTask = task.refetch
  useEffect(() => { if (remaining === 0) void refetchTask() }, [remaining, refetchTask])
  const refresh = () => { void task.refetch(); void rewards.refetch(); void history.refetch(); setNow(performance.now()) }
  const streak = t('daily.streak', { count: rewards.data?.current_streak ?? current?.reward?.streak ?? 0 })
  const balance = rewards.data == null ? '—' : rewards.data.points_balance.toLocaleString(i18n.language)
  return <Screen pullToRefresh refreshing={task.isFetching || rewards.isFetching || history.isFetching} onRefresh={refresh}>
    <View style={layout.subheader}>
      <View style={layout.heading}>
        <View style={layout.headingCopy}>
          <Title>{t('daily.title')}</Title>
          {current && <Muted>{formatServerDate(current.date, i18n.language, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</Muted>}
        </View>
        <InfoBottomSheet title={t('daily.title')}>
          <AppText>{t('daily.practiceEveryDay')}</AppText><AppText>{t('daily.progressHint')}</AppText>
          {current?.selection_report && <PracticeReport selection={current.selection_report} />}
          {current?.status === 'completed' && <AppText>{remaining === null ? mobile('phase1.daily.noServerTime') : t('daily.midnightHint')}</AppText>}
        </InfoBottomSheet>
      </View>
      {current && <View style={styles.row}>
        <View accessible accessibilityLabel={streak} style={[layout.chip, { backgroundColor: colors.accent }]}>
          <Ionicons name="flame-outline" size={16} color={colors.text} accessible={false} />
          <AppText style={layout.chipLabel}>{streak}</AppText>
        </View>
        <View accessible accessibilityLabel={`${t('daily.balance')}: ${balance}`} style={[layout.chip, { backgroundColor: colors.accent }]}>
          <Ionicons name="disc-outline" size={16} color={colors.text} accessible={false} />
          <AppText style={layout.chipLabel}>{balance}</AppText>
        </View>
      </View>}
    </View>
    {task.isLoading && <SkeletonList />}
    {task.isError && <PracticeReport selection={(task.error as {response?:{data?:{detail?:{selection_report?:import('../api/phase2Types').SelectionReport}}}})?.response?.data?.detail?.selection_report}/>}
    {task.isError && <ErrorNotice message={getErrorMessage(task.error, i18n)} retry={refresh} />}
    {current && <>
      {rewards.isError && <ErrorNotice message={getErrorMessage(rewards.error, i18n)} retry={() => void rewards.refetch()} />}
      <Card>
        <View style={layout.heading}>
          <AppText accessibilityRole="header" style={[layout.sectionTitle, layout.headingCopy]}>{t(current.status === 'completed' ? 'daily.alreadyCompleted' : 'daily.todayProgress')}</AppText>
          <AppText accessibilityLabel={t('daily.answeredProgress', { progress: current.progress.answered_items, total: current.progress.total_items })}
            style={[layout.count, { color: colors.textMuted }]}>{current.progress.answered_items}/{current.progress.total_items}</AppText>
        </View>
        <Progress current={current.progress.answered_items} total={current.progress.total_items} />
        <Button variant="primary" title={t(current.status === 'completed' ? 'dailyReview.open' : current.progress.all_answered ? 'daily.viewSummary' : current.progress.answered_items ? 'daily.continue' : 'daily.start')} disabled={task.isFetching} onPress={() => router.push({ pathname: '/daily-exercise', params: current.status === 'completed' ? { review: '1' } : {} })} />
      </Card>
      {current.reward && <RewardSummary reward={current.reward} balance={rewards.data?.points_balance} />}
      {current.status === 'completed' && <EmptyBanner icon="time-outline" label={t('daily.nextTaskIn')} value={remaining === null ? '—' : formatCountdown(remaining)} />}
      <Card style={layout.history}>
        <AppText accessibilityRole="header" style={layout.sectionTitle}>{t('daily.lastSevenDays')}</AppText>
        {history.isError && <ErrorNotice message={getErrorMessage(history.error, i18n)} retry={() => void history.refetch()} />}
        <View style={layout.days}>{recentServerDates(current.date, 7).map((date) => {
          const record = history.data?.find((entry) => entry.date === date)
          const today = date === current.date
          return <View key={date} accessible accessibilityLabel={mobile(record ? 'phase1.daily.historyDone' : 'phase1.daily.historyPending', { date: formatServerDate(date, i18n.language), points: record?.points_awarded ?? 0 })} style={layout.day}>
            <AppText numberOfLines={1} style={[layout.weekday, { color: colors.textMuted }]}>{formatServerDate(date, i18n.language, { weekday: 'short' })}</AppText>
            <View style={[layout.dayMark, today && { borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.accent }]}>
              {record
                ? <Ionicons name="checkmark" size={17} color={colors.text} accessible={false} />
                : <Ionicons name="ellipse-outline" size={11} color={colors.textMuted} accessible={false} />}
            </View>
            <AppText style={layout.dayNumber}>{formatServerDate(date, i18n.language, { day: 'numeric' })}</AppText>
          </View>
        })}</View>
        {history.isSuccess && !history.data.length && <Muted>{mobile('phase1.daily.historyEmpty')}</Muted>}
      </Card>
    </>}
  </Screen>
}

const layout = StyleSheet.create({
  subheader: { gap: 10 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  headingCopy: { flexShrink: 1 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 20, paddingVertical: 4, paddingHorizontal: 10 },
  chipLabel: { fontSize: 13, lineHeight: 19, fontWeight: '600', fontVariant: ['tabular-nums'] },
  sectionTitle: { fontSize: 17, lineHeight: 23, fontWeight: '700' },
  count: { fontSize: 14, lineHeight: 20, fontWeight: '600', fontVariant: ['tabular-nums'] },
  history: { paddingHorizontal: 12, paddingVertical: 12, gap: 8 },
  days: { flexDirection: 'row', gap: 3 },
  day: { flex: 1, minWidth: 0, alignItems: 'center', gap: 2 },
  weekday: { fontSize: 11, lineHeight: 16, textAlign: 'center', width: '100%' },
  dayMark: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  dayNumber: { fontSize: 12, lineHeight: 17, fontVariant: ['tabular-nums'] },
})
