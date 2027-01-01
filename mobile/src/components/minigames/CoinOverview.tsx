import { useQuery } from 'react-query'
import { StyleSheet, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { api, rewardsAPI } from '../../api/services'
import { useTheme } from '../../theme/ThemeProvider'
import { AppText, Muted } from '../ui'
import { InfoBottomSheet } from '../InfoBottomSheet'
import type { CoinOverview as Overview } from '@games/reward-client'

export function CoinOverview({ account }: { account: number }) {
  const { t, i18n } = useTranslation('common')
  const { colors } = useTheme()
  const wallet = useQuery(['rewards', account], rewardsAPI.me)
  const info = useQuery(['minigame-coins', account], () => api.get<Overview>('/minigames/rewards', { timeout: 5000 }).then(r => r.data), { staleTime: 0, retry: false })
  const formatter = new Intl.NumberFormat(i18n.language)
  const amount = (value: number | undefined) => value === undefined ? '—' : formatter.format(value)
  return <View style={[banner.row, { backgroundColor: colors.bgElevated, borderColor: colors.border }]}>
    <AppText numberOfLines={1} style={banner.summary}>{t('mobile:minigames.catalog.coinSummary', {
      balance: amount(wallet.data?.points_balance),
      earned: amount(info.data?.earned_today),
      cap: amount(info.data?.policy.daily_cap),
    })}</AppText>
    <InfoBottomSheet title={t('minigameCoins.title')}>
      <AppText>{wallet.data ? t('minigameCoins.balance', { count: wallet.data.points_balance }) : t('minigameCoins.walletLoading')}</AppText>
      {info.data ? <>
        <AppText>{t('minigameCoins.today', { earned: info.data.earned_today, cap: info.data.policy.daily_cap })}</AppText>
        <Muted>{t('minigameCoins.limit', { count: info.data.policy.maximum, remaining: info.data.remaining_today, timezone: info.data.timezone })}</Muted>
      </> : <Muted>{t(info.isError ? 'minigameCoins.unavailable' : 'minigameCoins.loading')}</Muted>}
      <AppText>{t('minigameCoins.rules')}</AppText>
    </InfoBottomSheet>
  </View>
}

const banner = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingLeft: 12, borderWidth: 1, borderRadius: 12 },
  summary: { flex: 1, minWidth: 0, fontSize: 12, lineHeight: 18, fontWeight: '600', fontVariant: ['tabular-nums'] },
})
