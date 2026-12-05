import { View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { CoinResult } from '@games/reward-client'
import { AppText, Button, Card, Muted } from '../ui'
import { useTheme } from '../../theme/ThemeProvider'

export function CoinReward({ state, result, retry }: { state: string; result?: CoinResult; retry: () => void }) {
  const { t } = useTranslation('common'), { colors } = useTheme()
  return <Card accessibilityLiveRegion="polite">
    <AppText style={{ fontWeight: '700', color: colors.primary }}>{t('minigameCoins.title')}</AppText>
    {result ? <>
      <AppText style={{ fontSize: 30, fontWeight: '800', color: colors.primary }}>{t('minigameCoins.received', { count: result.coins })}</AppText>
      <Muted>{t(`minigameCoins.status.${result.status}`)}</Muted>
      {!!result.coins && (['base', 'correct', 'perfect', 'capped'] as const).filter(key => key !== 'capped' || result.breakdown.capped).map(key => <View key={key} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}><AppText style={{ flex: 1 }}>{t(`minigameCoins.${key}`)}</AppText><AppText>{key === 'capped' ? '−' : '+'}{result.breakdown[key] || 0}</AppText></View>)}
      <AppText>{t('minigameCoins.balance', { count: result.balance })}</AppText>
      <Muted>{t('minigameCoins.today', { earned: result.earned_today, cap: result.policy.daily_cap })}</Muted>
    </> : <Muted>{t(`minigameCoins.${state === 'pending' ? 'pending' : state === 'offline' ? 'offline' : 'saving'}`)}</Muted>}
    {state === 'pending' && <Button secondary title={t('minigameCoins.retry')} onPress={retry} />}
  </Card>
}
