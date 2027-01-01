import { useState } from 'react'
import { Check, Pin, PinOff } from 'lucide-react'
import { isAxiosError } from 'axios'
import { useMutation, useQueryClient } from 'react-query'
import { useTranslation } from 'react-i18next'
import type { UseQueryResult } from 'react-query'
import { badgeCollectionKey, badgeKey, badgesAPI, unseenBadgesKey, type BadgeCollection } from '../../services/badges'
import { getAchievementBadgeLabel } from '../../services/achievementBadge'
import { AchievementBadgeSymbol } from './AchievementBadgeSymbol'

const statuses = ['all', 'earned', 'locked', 'pinned'] as const
type Status = typeof statuses[number]

export default function BadgesTab({ userId, collection, initialGroup }: {
  userId: number
  collection: UseQueryResult<BadgeCollection>
  initialGroup?: string | null
}) {
  const { t, i18n } = useTranslation('profile')
  const { t: common } = useTranslation('common')
  const queryClient = useQueryClient()
  const [group, setGroup] = useState(initialGroup || 'all')
  const [status, setStatus] = useState<Status>('all')
  const items = collection.data?.items || []
  const groups = [...new Set(items.map(item => item.group))]
  const activeGroup = groups.includes(group) ? group : 'all'
  const pinned = items.filter(item => item.pin_slot !== null).length
  const earned = items.filter(item => item.earned_at).length
  const unseen = items.filter(item => item.earned_at && !item.seen_at).length
  const filtered = items.filter(item =>
    (activeGroup === 'all' || item.group === activeGroup) && (
      status === 'all' || (status === 'earned' && item.earned_at) ||
      (status === 'locked' && !item.earned_at) || (status === 'pinned' && item.pin_slot !== null)
    ),
  )
  const refresh = () => Promise.all([
    queryClient.invalidateQueries(badgeCollectionKey(userId)),
    queryClient.invalidateQueries(unseenBadgesKey(userId)),
  ])
  const pin = useMutation(badgesAPI.pin, { onSuccess: refresh })
  const markSeen = useMutation(badgesAPI.markSeen, { onSuccess: refresh })
  const detail = isAxiosError<{ detail?: string }>(pin.error) ? pin.error.response?.data?.detail : undefined
  const pinLimit = collection.data?.pin_limit ?? 3

  if (!collection.data) {
    return collection.isError
      ? <div role="alert" className="space-y-2 rounded-2xl border border-[color:var(--border)] p-4">
        <p>{t('badges.loadError')}</p>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => void collection.refetch()}>{t('badges.retry')}</button>
      </div>
      : <p role="status" className="p-4">{t('badges.loading')}</p>
  }

  const filterClass = 'min-h-10 w-full rounded-lg border border-[color:var(--border)] bg-[color:var(--bg-elevated)] px-2 text-sm text-[color:var(--text)]'

  return <div className="space-y-4">
    <header className="grid gap-3 rounded-2xl border border-[color:var(--border)] bg-[color:var(--card-glass)] p-4 lg:grid-cols-[1fr_auto] lg:items-end">
      <div>
        <h2 className="font-heading text-xl font-bold">{t('badges.title')}</h2>
        <p className="mt-1 text-sm text-[color:var(--text-muted)]">{t('badges.summary', { earned, pinned, limit: pinLimit })}</p>
        {!!unseen && <button type="button" className="btn btn-outline btn-sm mt-2 motion-reduce:transition-none"
          disabled={markSeen.isLoading} onClick={() => markSeen.mutate()}>{t('badges.markSeen', { count: unseen })}</button>}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="min-w-0 text-xs font-semibold">{t('badges.groupFilter')}
          <select value={activeGroup} onChange={event => setGroup(event.target.value)} className={filterClass}>
            <option value="all">{t('badges.filters.all')}</option>
            {groups.map(value => <option key={value} value={value}>{t(getAchievementBadgeLabel(value))}</option>)}
          </select>
        </label>
        <label className="min-w-0 text-xs font-semibold">{t('badges.statusFilter')}
          <select value={status} onChange={event => setStatus(event.target.value as Status)} className={filterClass}>
            {statuses.map(value => <option key={value} value={value}>{t(`badges.filters.${value}`)}</option>)}
          </select>
        </label>
      </div>
    </header>
    {(pin.isError || markSeen.isError) && <p role="alert" className="rounded-xl bg-[color:var(--accent)] p-3 text-sm">
      {t(detail === 'badge_pin_limit' ? 'badges.pinLimit' : 'badges.saveError', { limit: pinLimit })}
    </p>}
    {!filtered.length && <p className="p-4 text-[color:var(--text-muted)]">{t('badges.empty')}</p>}
    {groups.map(value => {
      const groupItems = filtered.filter(item => item.group === value)
      if (!groupItems.length) return null
      return <section key={value} className="space-y-2">
        <h3 className="font-heading text-base font-bold">{t(getAchievementBadgeLabel(value))}</h3>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {groupItems.map(item => {
            const name = t(item.name_key)
            const tier = t(`badges.tiers.${item.tier}`)
            const isPinned = item.pin_slot !== null
            return <article key={badgeKey(item)} data-badge-tier={item.tier} data-earned={Boolean(item.earned_at)}
              className="achievement-card relative min-w-0 space-y-2 rounded-2xl border border-[color:var(--border)] bg-[color:var(--card-glass)] p-3">
              {item.earned_at && <span aria-hidden="true" className="achievement-card-check absolute right-2 top-2 grid size-4 place-items-center rounded-full border">
                <Check size={11} strokeWidth={2.5} />
              </span>}
              <div className={`flex items-center gap-2 ${item.earned_at ? 'pr-5' : ''}`}>
                <AchievementBadgeSymbol badge={item} />
                <div className="min-w-0 flex-1">
                  <h4 className="break-words text-sm font-bold">{name}</h4>
                  <p className="text-xs text-[color:var(--text-muted)]">{tier} · {t(`badges.rarity.${item.rarity}`)}</p>
                </div>
                {item.earned_at && <button
                  type="button" aria-pressed={isPinned}
                  aria-label={t(isPinned ? 'badges.unpin' : 'badges.pin', { name, tier })}
                  title={!isPinned && pinned >= pinLimit ? t('badges.pinLimit', { limit: pinLimit }) : undefined}
                  className="grid size-10 shrink-0 place-items-center rounded-xl border border-[color:var(--border)] text-[color:var(--primary)] disabled:opacity-50"
                  disabled={pin.isLoading || (!isPinned && pinned >= pinLimit)} onClick={() => pin.mutate(item)}>
                  {isPinned ? <PinOff size={17} aria-hidden="true" /> : <Pin size={17} aria-hidden="true" />}
                </button>}
              </div>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold">{t(item.earned_at ? 'badges.earned' : 'badges.locked')}</span>
                <span className="text-[color:var(--text-muted)]">{t('badges.progress', { current: item.progress, target: item.threshold })}</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-[color:var(--accent)]" role="progressbar"
                aria-label={t('badges.progressLabel', { name, tier })} aria-valuenow={item.progress} aria-valuemin={0} aria-valuemax={item.threshold}>
                <span className="badge-progress block h-full rounded-full" style={{ width: `${item.progress / item.threshold * 100}%` }} />
              </div>
              <details className="text-xs text-[color:var(--text-muted)]">
                <summary className="cursor-pointer py-1 font-semibold text-[color:var(--text)]">{t('badges.details')}</summary>
                <p className="py-1">{t(item.description_key, { count: item.threshold })}</p>
                {item.earned_at && <p>{t('badges.earnedOn', { date: new Date(item.earned_at).toLocaleDateString(i18n.resolvedLanguage) })}</p>}
                {item.reward_coins > 0 && <p>{t('badges.reward', {
                  amount: common('currency.amount', { amount: item.earned_at ? item.coins_granted : item.reward_coins }),
                  cap: common('currency.amount', { amount: collection.data?.lifetime_coin_cap }),
                })}</p>}
              </details>
            </article>
          })}
        </div>
      </section>
    })}
  </div>
}
