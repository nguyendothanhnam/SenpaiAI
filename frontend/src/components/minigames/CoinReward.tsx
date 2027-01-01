import { Coins, RefreshCw, CheckCircle2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CoinResult } from '../../../../shared-games/reward-client'

export default function CoinReward({ state, result, retry, timed = false }: { state: string; result?: CoinResult; retry: () => void; timed?: boolean }) {
  const { t } = useTranslation('common')
  const { t: pet } = useTranslation('pets')
  if (timed || result?.mode === 'timed_practice') return <section className="mg-coin-reward" aria-live="polite">
    <p>{pet(result?.status === 'expired' ? 'minigameBuff.practiceExpired' : 'minigameBuff.practice')}</p>
    {state === 'pending' && <button type="button" className="mg-btn" onClick={retry}><RefreshCw size={16} aria-hidden="true" />{t('minigameCoins.retry')}</button>}
  </section>
  return <section className="mg-coin-reward" aria-live="polite" aria-label={t('minigameCoins.title')}>
    <div className="mg-coin-heading"><Coins size={24} aria-hidden="true" /><h3>{t('minigameCoins.title')}</h3>{result && <CheckCircle2 size={20} aria-hidden="true" />}</div>
    {result ? <>
      <strong className="mg-coin-total">{t('minigameCoins.received', { count: result.coins })}</strong>
      <p>{t(`minigameCoins.status.${result.status}`)}</p>
      {result.pet_gold_bonus !== undefined && <p>{pet(result.pet_gold_bonus ? 'minigameBuff.goldAward' : 'minigameBuff.noGoldBonus', { amount: result.pet_gold_bonus })}</p>}
      {!!result.coins && <dl className="mg-coin-breakdown">{(['base', 'correct', 'perfect', 'capped'] as const).filter(key => key !== 'capped' || result.breakdown.capped).map(key => <div key={key}><dt>{t(`minigameCoins.${key}`)}</dt><dd>{key === 'capped' ? '−' : '+'}{result.breakdown[key] || 0}</dd></div>)}</dl>}
      <p>{t('minigameCoins.balance', { count: result.balance })}</p>
      <p className="mg-muted">{t('minigameCoins.today', { earned: result.earned_today, cap: result.policy.daily_cap })}</p>
    </> : <p>{t(`minigameCoins.${state === 'pending' ? 'pending' : state === 'offline' ? 'offline' : 'saving'}`)}</p>}
    {state === 'pending' && <button type="button" className="mg-btn" onClick={retry}><RefreshCw size={16} aria-hidden="true" />{t('minigameCoins.retry')}</button>}
  </section>
}
