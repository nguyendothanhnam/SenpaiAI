import { useRef, useState } from 'react'
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native'
import Ionicons from '@expo/vector-icons/Ionicons'
import { isAxiosError } from 'axios'
import { useQueryClient } from 'react-query'
import { useTranslation } from 'react-i18next'
import { achievementBadgeSize, getAchievementBadgeLabel } from '../../../frontend/src/services/achievementBadge'
import { badgeKey } from '../../../frontend/src/services/badgeTypes'
import { badgesAPI, session } from '../api/services'
import { useAuth } from '../auth/AuthProvider'
import BadgeGlyph from '../components/BadgeGlyph'
import { HorizontalFilterChips } from '../components/SelectionBar'
import { AppText, Button, Card, ErrorNotice, Muted, Progress, Screen, Title, styles } from '../components/ui'
import { badgeStatuses, badgeTones, getPinnedBadges, groupBadges, type BadgeStatus } from '../features/badges/logic'
import { badgeCollectionKey, unseenBadgesKey, useBadgeCollection } from '../features/badges/useBadges'
import { useTheme } from '../theme/ThemeProvider'
import { readableText } from '../theme/nativeStyle'
import { formatTimestamp } from '../utils/date'

export function BadgesScreen() {
  const { user } = useAuth()
  const { t, i18n } = useTranslation('profile')
  const { t: common } = useTranslation('common')
  const { colors, resolvedMode } = useTheme()
  const { width, fontScale } = useWindowDimensions()
  const client = useQueryClient()
  const collection = useBadgeCollection(user?.id)
  const [group, setGroup] = useState('all')
  const [status, setStatus] = useState<BadgeStatus>('all')
  const [expanded, setExpanded] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<'pinLimit' | 'saveError'>()
  const working = useRef(false)
  const { data } = collection
  const wide = width >= 600 && fontScale < 1.25

  async function save(action: (signal: AbortSignal) => Promise<unknown>) {
    const owner = user?.id
    if (owner === undefined || working.current || session.getSnapshot().user?.id !== owner) return
    working.current = true
    setBusy(true)
    setError(undefined)
    const controller = new AbortController()
    const unsubscribe = session.subscribe(() => {
      if (session.getSnapshot().user?.id !== owner) controller.abort()
    })
    try {
      await action(controller.signal)
      if (session.getSnapshot().user?.id !== owner) return
      await Promise.all([
        client.invalidateQueries(badgeCollectionKey(owner)),
        client.invalidateQueries(unseenBadgesKey(owner)),
      ])
    } catch (failure) {
      if (session.getSnapshot().user?.id !== owner) return
      const detail = isAxiosError<{ detail?: string }>(failure) ? failure.response?.data?.detail : undefined
      if (detail === 'badge_pin_limit') void client.invalidateQueries(badgeCollectionKey(owner))
      setError(detail === 'badge_pin_limit' ? 'pinLimit' : 'saveError')
    } finally {
      unsubscribe()
      working.current = false
      setBusy(false)
    }
  }

  if (!data) return <Screen>
    <Title>{t('badges.title')}</Title>
    {collection.isError
      ? <ErrorNotice message={t('badges.loadError')} retry={() => void collection.refetch()} />
      : <Muted>{t('badges.loading')}</Muted>}
  </Screen>

  const groups = [...new Set(data.items.map(item => item.group))]
  const activeGroup = groups.includes(group) ? group : 'all'
  const sections = groupBadges(data.items, activeGroup, status)
  const pinned = getPinnedBadges(data.items).length
  const earned = data.items.filter(item => item.earned_at)
  const unseen = earned.filter(item => !item.seen_at).length
  const full = pinned >= data.pin_limit

  return <Screen pullToRefresh refreshing={collection.isRefetching} onRefresh={() => { if (!working.current) void collection.refetch() }}>
    <Card>
      <Title>{t('badges.title')}</Title>
      <Muted>{t('badges.summary', { earned: earned.length, pinned, limit: data.pin_limit })}</Muted>
      {full && <Muted>{t('badges.pinLimit', { limit: data.pin_limit })}</Muted>}
      {unseen > 0 && <Button secondary title={t('badges.markSeen', { count: unseen })} disabled={busy} onPress={() => void save(badgesAPI.markSeen)} />}
    </Card>
    <View style={layout.section}>
      <AppText style={layout.strong}>{t('badges.groupFilter')}</AppText>
      <HorizontalFilterChips label={t('badges.groupFilter')} value={activeGroup} onSelect={setGroup}
        options={[{ value: 'all', label: t('badges.filters.all') }, ...groups.map(value => ({ value, label: t(getAchievementBadgeLabel(value)) }))]} />
      <AppText style={layout.strong}>{t('badges.statusFilter')}</AppText>
      <HorizontalFilterChips label={t('badges.statusFilter')} value={status} onSelect={setStatus}
        options={badgeStatuses.map(value => ({ value, label: t(`badges.filters.${value}`) }))} />
    </View>
    {error && <ErrorNotice message={t(`badges.${error}`, { limit: data.pin_limit })} />}
    {collection.isError && <ErrorNotice message={t('badges.loadError')} retry={() => void collection.refetch()} />}
    {!sections.length && <Muted>{t('badges.empty')}</Muted>}
    {sections.map(([section, items]) => <View key={section} style={layout.section}>
      <AppText accessibilityRole="header" style={layout.strong}>{t(getAchievementBadgeLabel(section))}</AppText>
      <View style={styles.row}>
        {items.map(item => {
          const key = badgeKey(item)
          const name = t(item.name_key)
          const tier = t(`badges.tiers.${item.tier}`)
          const isPinned = item.pin_slot !== null
          const open = expanded === key
          const tone = item.earned_at ? badgeTones[resolvedMode][item.tier] : undefined
          return <Card key={key} style={{
            flexBasis: wide ? '46%' : '100%', flexGrow: 1, minWidth: 0,
            ...(tone ? { borderColor: `${tone}88` } : {}),
          }}>
            {tone && <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants"
              style={[layout.check, { backgroundColor: colors.bgElevated, borderColor: tone }]}>
              <Ionicons name="checkmark" size={12} color={readableText(colors.bgElevated, tone, [colors.text])} accessible={false} />
            </View>}
            <View style={[layout.identity, tone ? layout.earnedIdentity : undefined]}>
              <BadgeGlyph badge={item} size={achievementBadgeSize} />
              <View style={layout.heading}>
                <AppText style={layout.strong}>{name}</AppText>
                <Muted>{tier} · {t(`badges.rarity.${item.rarity}`)}</Muted>
              </View>
            </View>
            <View style={layout.progressLabel}>
              <AppText>{t(item.earned_at ? 'badges.earned' : 'badges.locked')}</AppText>
              <Muted>{t('badges.progress', { current: item.progress, target: item.threshold })}</Muted>
            </View>
            <Progress current={item.progress} total={item.threshold} />
            <View style={styles.row}>
              <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} style={layout.detail}
                onPress={() => setExpanded(open ? undefined : key)}>
                <AppText style={{ color: colors.text, fontWeight: '600' }}>{t('badges.details')}</AppText>
              </Pressable>
              {item.earned_at && <Button title={t(isPinned ? 'badges.unpinAction' : 'badges.pinAction')}
                accessibilityLabel={t(isPinned ? 'badges.unpin' : 'badges.pin', { name, tier })}
                icon={isPinned ? 'bookmark' : 'bookmark-outline'} selected={isPinned} disabled={busy || (full && !isPinned)}
                onPress={() => void save(signal => badgesAPI.setPin(item, !isPinned, signal))} />}
            </View>
            {open && <View style={layout.section}>
              <AppText>{t(item.description_key, { count: item.threshold })}</AppText>
              {item.earned_at && <Muted>{t('badges.earnedOn', { date: formatTimestamp(item.earned_at, i18n.resolvedLanguage || 'vi') })}</Muted>}
              {item.reward_coins > 0 && <Muted>{t('badges.reward', {
                amount: common('currency.amount', { amount: item.earned_at ? item.coins_granted : item.reward_coins }),
                cap: common('currency.amount', { amount: data.lifetime_coin_cap }),
              })}</Muted>}
            </View>}
          </Card>
        })}
      </View>
    </View>)}
  </Screen>
}

const layout = StyleSheet.create({
  section: { gap: 8 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  earnedIdentity: { paddingRight: 20 },
  check: {
    position: 'absolute', right: 8, top: 8, borderWidth: 1, width: 18, height: 18,
    borderRadius: 9, alignItems: 'center', justifyContent: 'center',
  },
  heading: { flex: 1, minWidth: 0 },
  strong: { fontWeight: '700' },
  progressLabel: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 },
  detail: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 8 },
})
