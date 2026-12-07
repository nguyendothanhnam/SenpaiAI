import { useQuery } from 'react-query'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Coins, ArrowUpRight } from 'lucide-react'
import { api } from '../../services/api'
import { useRewardsMe } from '../../services/rewards'
import type { CoinOverview as Overview } from '../../../../shared-games/reward-client'

export default function CoinOverview({ account }: { account: number }) {
  const { t } = useTranslation('common'), wallet = useRewardsMe(account)
  const info = useQuery(['minigame-coins', account], () => api.get<Overview>('/minigames/rewards', { timeout: 5000 }).then(r => r.data), { staleTime: 0, retry: false })
  return <section className="gh-glass mt-5 rounded-3xl border border-[color:var(--border)] p-5" aria-label={t('minigameCoins.title')}>
    <div className="flex flex-wrap items-center justify-between gap-4"><div className="flex items-center gap-3"><Coins size={26} className="text-[color:var(--primary)]" aria-hidden="true" /><div><h2 className="font-bold">{t('minigameCoins.title')}</h2><p className="mt-1 text-sm text-[color:var(--text-muted)]">{wallet.data ? t('minigameCoins.balance', { count: wallet.data.points_balance }) : t('minigameCoins.walletLoading')}</p></div></div><Link to="/shop" className="mg-btn">{t('minigameCoins.wallet')}<ArrowUpRight size={16} aria-hidden="true" /></Link></div>
    {info.data ? <><p className="mb-2 mt-4 text-sm font-semibold">{t('minigameCoins.today', { earned: info.data.earned_today, cap: info.data.policy.daily_cap })}</p><progress className="h-2 w-full accent-[color:var(--primary)]" max={Math.max(1, info.data.policy.daily_cap)} value={info.data.earned_today} aria-label={t('minigameCoins.dailyProgress')} /><p className="mt-2 text-xs text-[color:var(--text-muted)]">{t('minigameCoins.limit', { count: info.data.policy.maximum, remaining: info.data.remaining_today, timezone: info.data.timezone })}</p></> : <p role="status" className="mt-3 text-sm">{t(info.isError?'minigameCoins.unavailable':'minigameCoins.loading')}</p>}
    <p className="mt-3 text-xs leading-5 text-[color:var(--text-muted)]">{t('minigameCoins.rules')}</p>
  </section>
}
