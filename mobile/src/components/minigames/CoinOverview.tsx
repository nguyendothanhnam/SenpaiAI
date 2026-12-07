import { useQuery } from 'react-query'
import { useTranslation } from 'react-i18next'
import { api, rewardsAPI } from '../../api/services'
import { AppText, Card, Muted } from '../ui'
import type { CoinOverview as Overview } from '@games/reward-client'

export function CoinOverview({ account }: { account: number }) {
  const { t } = useTranslation('common')
  const wallet = useQuery(['rewards', account], rewardsAPI.me)
  const info = useQuery(['minigame-coins', account], () => api.get<Overview>('/minigames/rewards', { timeout: 5000 }).then(r => r.data), { staleTime: 0, retry: false })
  return <Card>
    <AppText style={{ fontWeight: '700' }}>{t('minigameCoins.title')}</AppText>
    <AppText>{wallet.data ? t('minigameCoins.balance', { count: wallet.data.points_balance }) : t('minigameCoins.walletLoading')}</AppText>
    {info.data ? <><AppText>{t('minigameCoins.today', { earned: info.data.earned_today, cap: info.data.policy.daily_cap })}</AppText><Muted>{t('minigameCoins.limit', { count: info.data.policy.maximum, remaining: info.data.remaining_today, timezone: info.data.timezone })}</Muted></> : <Muted>{t(info.isError?'minigameCoins.unavailable':'minigameCoins.loading')}</Muted>}
    <Muted>{t('minigameCoins.rules')}</Muted>
  </Card>
}
