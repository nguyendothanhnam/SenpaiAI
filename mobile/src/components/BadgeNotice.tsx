import { useEffect, useRef, useState } from 'react'
import Ionicons from '@expo/vector-icons/Ionicons'
import { AccessibilityInfo, Platform, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useQuery, useQueryClient } from 'react-query'
import { useTranslation } from 'react-i18next'
import { badgesAPI } from '../api/services'
import { countNewBadgeNotices } from '../features/badges/logic'
import { badgeCollectionKey, unseenBadgesKey } from '../features/badges/useBadges'
import { notificationKey, useNotifications } from '../features/reminders/NotificationProvider'
import { useTheme } from '../theme/ThemeProvider'
import { AppText, Card } from './ui'

export default function BadgeNotice({ userId }: { userId: number }) {
  const { active } = useNotifications()
  const { t } = useTranslation('profile')
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const client = useQueryClient()
  const announced = useRef(new Set<string>())
  const [notice, setNotice] = useState<{ copy: string } | null>(null)
  const { data: unseen } = useQuery(unseenBadgesKey(userId), ({ signal }) => badgesAPI.unseen(signal), {
    enabled: active, staleTime: 0, refetchInterval: active ? 45_000 : false,
    refetchIntervalInBackground: false, retry: false,
  })

  useEffect(() => {
    if (!active) {
      setNotice(null)
      void client.cancelQueries(unseenBadgesKey(userId))
      return
    }
    const count = countNewBadgeNotices(unseen ?? [], announced.current)
    if (!count) return
    const copy = t('badges.toast', { count })
    setNotice({ copy })
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(copy)
    void client.invalidateQueries([...notificationKey, userId])
    void client.invalidateQueries(['rewards', userId])
    void client.invalidateQueries(badgeCollectionKey(userId))
  }, [active, client, t, unseen, userId])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), 5500)
    return () => clearTimeout(timer)
  }, [notice])

  if (!active || !notice) return null
  return <View pointerEvents="none" style={{
    position: 'absolute', left: insets.left + 12, right: insets.right + 12, bottom: insets.bottom + 76,
    zIndex: 100, alignItems: 'center',
  }}>
    <Card accessibilityLiveRegion="polite" style={{
      flexDirection: 'row', gap: 10, alignItems: 'center', width: '100%', maxWidth: 480,
      borderColor: colors.primary, backgroundColor: colors.bgElevated, padding: 12,
    }}>
      <Ionicons name="ribbon-outline" size={22} color={colors.primary} accessible={false} />
      <AppText style={{ flex: 1, fontWeight: '700' }}>{notice.copy}</AppText>
    </Card>
  </View>
}
