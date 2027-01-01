import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Award, Bell, CheckCheck, Loader2 } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from 'react-query'
import { useNavigate } from 'react-router-dom'
import { notificationsAPI } from '../../services/api'
import { useAuth } from '../../services/auth'
import { badgeCollectionKey, badgeKey, badgesAPI, unseenBadgesKey } from '../../services/badges'
import { rewardsMeKey } from '../../services/rewards'
import { formatRelativeTime } from '../../utils/helpers'
import toast from 'react-hot-toast'

export default function NotificationBell() {
  const { t, i18n } = useTranslation('common')
  const { t: profile } = useTranslation('profile')
  const userId = useAuth().user?.id
  const announced = useRef(new Set<string>())
  const language = i18n.resolvedLanguage === 'en' ? 'en' : 'vi'
  const [open, setOpen] = useState(false)
  const badgeNoticeId = `badge-notice-${userId}`
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { data: countData } = useQuery(['notifications', 'unread-count'], () => notificationsAPI.unreadCount().then((response) => response.data), { refetchInterval: 60_000, retry: 1 })
  const { data: notifications = [], isLoading } = useQuery(['notifications', 'list'], () => notificationsAPI.list(20).then((response) => response.data), { refetchInterval: 60_000, enabled: open, retry: 1 })
  const { data: unseen } = useQuery(unseenBadgesKey(userId), badgesAPI.unseen, {
    enabled: Boolean(userId), refetchInterval: 45_000, retry: false,
  })
  useEffect(() => {
    if (!userId || !unseen?.length) return
    const fresh = unseen.filter(badge => !announced.current.has(`${userId}:${badgeKey(badge)}`))
    if (!fresh.length) return
    fresh.forEach(badge => announced.current.add(`${userId}:${badgeKey(badge)}`))
    toast.custom(<div role="status" aria-live="polite" className="pointer-events-none flex max-w-sm items-center gap-3 rounded-2xl border border-[color:var(--border)] bg-[color:var(--card)] p-3 text-sm font-semibold text-[color:var(--text)] shadow-lg motion-reduce:transition-none">
      <Award className="shrink-0 text-[color:var(--primary)]" size={22} aria-hidden="true" />
      {profile('badges.toast', { count: fresh.length })}
    </div>, { id: badgeNoticeId })
    void queryClient.invalidateQueries(['notifications'])
    void queryClient.invalidateQueries(rewardsMeKey(userId))
    void queryClient.invalidateQueries(badgeCollectionKey(userId))
  }, [unseen, userId, profile, queryClient, badgeNoticeId])
  const refresh = () => {
    void queryClient.invalidateQueries(['notifications'])
  }
  const markRead = useMutation((id: number) => notificationsAPI.markRead(id), { onSuccess: refresh })
  const markAll = useMutation(() => notificationsAPI.markAllRead(), { onSuccess: refresh, onError: () => { toast.error(t('notifications.markError')) } })

  const openNotification = (item: (typeof notifications)[number]) => {
    if (!item.read_at) markRead.mutate(item.id)
    setOpen(false)
    const target = item.url?.startsWith('/') && !item.url.startsWith('//') ? item.url : '/'
    navigate(target)
  }

  return <div className="relative">
    <button type="button" onClick={() => { if (!open) toast.remove(badgeNoticeId); setOpen(!open) }} className="relative rounded-full p-2 text-[color:var(--text-muted)] transition hover:bg-[color:var(--accent)] hover:text-[color:var(--primary)]" aria-label={t('notifications.unread', { count: countData?.unread_count ?? 0 })} aria-expanded={open}>
      <Bell className="h-5 w-5" />
      {!!countData?.unread_count && <span className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-[color:var(--primary)] px-1 text-center text-[10px] font-bold leading-4 text-[color:var(--primary-contrast)]">{countData.unread_count > 99 ? '99+' : countData.unread_count}</span>}
    </button>
    {open && <div className="theme-card fixed inset-x-2 top-16 z-[60] mt-2 overflow-hidden rounded-2xl shadow-xl sm:absolute sm:left-auto sm:right-0 sm:top-full sm:w-[min(22rem,calc(100vw-1.5rem))]">
      <div className="flex items-center justify-between border-b border-[color:var(--border)] px-4 py-3"><h2 className="font-semibold">{t('notifications.title')}</h2><button type="button" disabled={!countData?.unread_count || markAll.isLoading} onClick={() => markAll.mutate()} className="inline-flex items-center gap-1 text-xs font-semibold text-[color:var(--primary)] disabled:opacity-50"><CheckCheck className="h-4 w-4" />{t('notifications.markAll')}</button></div>
      <div className="max-h-[65vh] overflow-y-auto">
        {isLoading ? <div className="flex justify-center p-6"><Loader2 className="h-5 w-5 animate-spin" /></div> : notifications.length === 0 ? <p className="p-5 text-sm text-[color:var(--text-muted)]">{t('notifications.empty')}</p> : notifications.map((item) => {
          const kind = ['daily_task', 'streak_risk', 'review_due'].includes(item.type) ? item.type : 'unknown'
          const data = item.data as Record<string, string | number | undefined>
          const streak = Number(data.streak ?? 0)
          const reviewCount = Number(data.review_count ?? 0)
          const isBadge = item.type === 'badge_earned'
          const title = isBadge ? profile('badges.notificationTitle') : t(`notificationTypes.${kind}.title`, { streak, count: reviewCount })
          const body = isBadge ? profile('badges.notificationBody', {
            name: profile(`badges.catalog.${data.badge_code}.name`, { defaultValue: profile('badges.title') }),
            tier: profile(`badges.tiers.${data.tier}`, { defaultValue: '' }),
          }) : t(`notificationTypes.${kind}.body`, { streak, count: reviewCount })
          return <button type="button" key={item.id} onClick={() => openNotification(item)} className={`block w-full border-b border-[color:var(--border)] px-4 py-3 text-left transition hover:bg-[color:var(--accent)] ${item.read_at ? 'opacity-70' : ''}`}><span className="flex items-start gap-2"><span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${item.read_at ? 'bg-transparent' : 'bg-[color:var(--primary)]'}`} /><span className="min-w-0"><span className="block text-sm font-semibold">{title}</span><span className="mt-1 block text-xs text-[color:var(--text-muted)]">{body}</span><span className="mt-1 block text-[10px] text-[color:var(--text-muted)]">{formatRelativeTime(item.created_at, language)}</span></span></span></button>
        })}
      </div>
    </div>}
  </div>
}
