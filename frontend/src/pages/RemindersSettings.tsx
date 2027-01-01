import { useEffect, useState } from 'react'
import { BellRing, Clock3, Lightbulb, Loader2, Send, Smartphone } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from 'react-query'
import toast from 'react-hot-toast'
import { pushAPI, remindersAPI, type ReminderSettings } from '../services/api'
import { getErrorMessage } from '../utils/getErrorMessage'

const DEFAULTS: ReminderSettings = {
  enabled: true, timezone: 'Asia/Ho_Chi_Minh', reminder_time: '20:00', days_of_week: [0, 1, 2, 3, 4, 5, 6],
  types: ['daily_task', 'streak_risk', 'review_due'], quiet_start: '22:00', quiet_end: '07:00', push_enabled: false, max_per_day: 3, snooze_until: null,
}
const WEEK = [1, 2, 3, 4, 5, 6, 0] as const
const REMINDER_TYPES = ['daily_task', 'streak_risk', 'review_due'] as const

function base64ToBytes(value: string) {
  const padding = '='.repeat((4 - value.length % 4) % 4)
  const normalized = (value + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = window.atob(normalized)
  return Uint8Array.from(raw, (char) => char.charCodeAt(0))
}

function isLocalhost() { return ['localhost', '127.0.0.1'].includes(window.location.hostname) }

export default function RemindersSettings() {
  const { t } = useTranslation('settings', { keyPrefix: 'notifications' })
  const queryClient = useQueryClient()
  const settingsQuery = useQuery(['reminders', 'settings'], () => remindersAPI.getSettings().then((response) => response.data), { retry: 1 })
  const suggestedQuery = useQuery(['reminders', 'suggested-time'], () => remindersAPI.getSuggestedTime().then((response) => response.data), { retry: 1 })
  const publicKeyQuery = useQuery(['push', 'public-key'], () => pushAPI.getPublicKey().then((response) => response.data), { retry: 1 })
  const [values, setValues] = useState<ReminderSettings>(DEFAULTS)
  const [pushState, setPushState] = useState<'unknown' | 'unsupported' | 'disabled' | 'enabled'>('unknown')
  const [pushBusy, setPushBusy] = useState(false)
  const secure = window.isSecureContext || isLocalhost()
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent)

  useEffect(() => { if (settingsQuery.data) setValues(settingsQuery.data) }, [settingsQuery.data])
  useEffect(() => {
    if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) setPushState('unsupported')
    else setPushState(Notification.permission === 'granted' ? 'enabled' : Notification.permission === 'denied' ? 'disabled' : 'unknown')
  }, [])

  const saveMutation = useMutation((payload: Partial<ReminderSettings>) => remindersAPI.updateSettings(payload).then((response) => response.data), {
    onSuccess: (updated) => { setValues(updated); queryClient.setQueryData(['reminders', 'settings'], updated); toast.success(t('saved')) },
    onError: (error) => { toast.error(getErrorMessage(error)) },
  })

  const setPatch = (patch: Partial<ReminderSettings>) => setValues((current) => ({ ...current, ...patch }))
  const toggleType = (id: ReminderSettings['types'][number]) => setPatch({ types: values.types.includes(id) ? values.types.filter((type) => type !== id) : [...values.types, id] })
  const toggleDay = (day: number) => setPatch({ days_of_week: values.days_of_week.includes(day) ? values.days_of_week.filter((value) => value !== day) : [...values.days_of_week, day].sort() })

  const enablePush = async () => {
    if (!secure) { toast.error(t('secureHelp')); return }
    if (!publicKeyQuery.data?.enabled || !publicKeyQuery.data.public_key) { toast.error(t('keyMissing')); return }
    setPushBusy(true)
    try {
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') { setPushState('disabled'); toast.error(t('permissionNeeded')); return }
      const registration = await navigator.serviceWorker.register('/sw.js')
      let subscription = await registration.pushManager.getSubscription()
      if (!subscription) subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64ToBytes(publicKeyQuery.data.public_key) })
      const json = subscription.toJSON()
      await pushAPI.subscribe(json)
      await remindersAPI.updateSettings({ push_enabled: true })
      setPatch({ push_enabled: true })
      setPushState('enabled')
      queryClient.invalidateQueries(['reminders'])
      toast.success(t('pushActivated'))
    } catch (error) { toast.error(getErrorMessage(error)) }
    finally { setPushBusy(false) }
  }

  const disablePush = async () => {
    setPushBusy(true)
    try {
      const registration = await navigator.serviceWorker.getRegistration()
      const subscription = await registration?.pushManager.getSubscription()
      if (subscription) { await pushAPI.unsubscribe(subscription.endpoint); await subscription.unsubscribe() }
      await remindersAPI.updateSettings({ push_enabled: false })
      setPatch({ push_enabled: false })
      setPushState(Notification.permission === 'denied' ? 'disabled' : 'unknown')
      toast.success(t('pushDeactivated'))
    } catch (error) { toast.error(getErrorMessage(error)) }
    finally { setPushBusy(false) }
  }

  const sendTest = async () => {
    try { await pushAPI.test(); toast.success(t('testSent')) }
    catch (error) { toast.error(getErrorMessage(error)) }
  }

  if (settingsQuery.isLoading) return <div role="status" className="settings-card flex items-center justify-center gap-2">
    <Loader2 className="animate-spin" aria-hidden size={18} />{t('loading')}
  </div>

  return <section className="settings-card settings-reminders space-y-5">
    <div className="settings-row">
      <h2 className="settings-heading"><BellRing aria-hidden />{t('formTitle')}</h2>
      <label className="settings-enable">
        {t('title')}<input type="checkbox" checked={values.enabled} onChange={(event) => setPatch({ enabled: event.target.checked })} />
      </label>
    </div>
    <p className="settings-help">{t('help')}</p>
    <div className="settings-fields sm:grid-cols-2">
        <label>{t('time')}
          <input type="time" value={values.reminder_time} onChange={(event) => setPatch({ reminder_time: event.target.value })} className="input" />
        </label>
        <label>{t('zone')}
          <input value={values.timezone} onChange={(event) => setPatch({ timezone: event.target.value })} placeholder="Asia/Ho_Chi_Minh" className="input" />
        </label>
    </div>

    <div className="settings-row settings-suggestion">
      <div className="flex min-w-0 items-start gap-3">
        <Lightbulb className="mt-0.5 shrink-0" size={18} aria-hidden />
        <div>
          <h3 className="text-sm font-semibold">{t('suggestion')}</h3>
          <p className="settings-help">{suggestedQuery.data?.suggested_time ? t('suggestionHelp', {
            time: suggestedQuery.data.suggested_time, total: suggestedQuery.data.sample_count,
          }) : t('needMore')}</p>
        </div>
      </div>
      {suggestedQuery.data?.suggested_time && <button type="button" className="settings-action"
        onClick={() => setPatch({ reminder_time: suggestedQuery.data!.suggested_time! })}>
        {t('useTime')}
      </button>}
    </div>

    <fieldset>
      <legend>{t('daysTitle')}</legend>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        {WEEK.map(day => <label key={day} className="settings-check-option">
          <input type="checkbox" checked={values.days_of_week.includes(day)} onChange={() => toggleDay(day)} />
          {t(`days.${day}`)}
        </label>)}
      </div>
    </fieldset>
    <fieldset>
      <legend>{t('typesTitle')}</legend>
      <div className="grid gap-3 md:grid-cols-3">
        {REMINDER_TYPES.map(id => <label key={id} className="settings-check-option">
          <input type="checkbox" checked={values.types.includes(id)} onChange={() => toggleType(id)} />
          <span><strong className="block">{t(`types.${id}.title`)}</strong>
            <span className="settings-help mt-1 block">{t(`types.${id}.help`)}</span>
          </span>
        </label>)}
      </div>
    </fieldset>
    <div className="settings-fields sm:grid-cols-3">
        <label>{t('quietStart')}
          <input type="time" value={values.quiet_start} onChange={(event) => setPatch({ quiet_start: event.target.value })} className="input" />
        </label>
        <label>{t('quietEnd')}
          <input type="time" value={values.quiet_end} onChange={(event) => setPatch({ quiet_end: event.target.value })} className="input" />
        </label>
        <label>{t('max')}
          <input type="number" min={1} max={20} value={values.max_per_day} onChange={(event) => setPatch({ max_per_day: Number(event.target.value) })} className="input" />
        </label>
    </div>

    <div className="flex justify-end">
      <button type="button" onClick={() => saveMutation.mutate(values)} disabled={saveMutation.isLoading}
        className="settings-action settings-primary w-full sm:w-auto">
        {saveMutation.isLoading && <Loader2 size={16} aria-hidden className="animate-spin"/>}{t('save')}
      </button>
    </div>
    <section className="space-y-3 border-t border-[color:var(--border)] pt-5">
      <div className="settings-row">
        <h3 className="settings-heading"><Smartphone aria-hidden />{t('browser')}</h3>
        <span className="settings-status" role="status">{t(`state.${pushState}`)}</span>
      </div>
      {!secure && <p className="settings-help">{t('requiresHttps')}</p>}
      {ios && !standalone && <p className="settings-help">{t('ios')}</p>}
      {publicKeyQuery.data && !publicKeyQuery.data.enabled && <p className="settings-help">{t('unavailable')}</p>}
      <div className="flex flex-wrap gap-2">
        {pushState === 'enabled' && values.push_enabled
          ? <button type="button" onClick={disablePush} disabled={pushBusy} className="settings-action">{t('turnOff')}</button>
          : <button type="button" onClick={enablePush} disabled={pushBusy || pushState === 'unsupported'} className="settings-action">
              {pushBusy ? <Loader2 size={16} aria-hidden className="animate-spin" /> : <BellRing size={16} aria-hidden />}{t('turnOn')}
            </button>}
        {values.push_enabled && <button type="button" onClick={sendTest} className="settings-action">
          <Send size={16} aria-hidden />{t('sendTest')}
        </button>}
      </div>
      <p className="settings-help flex items-start gap-2"><Clock3 size={15} aria-hidden className="mt-0.5 shrink-0"/>{t('bell')}</p>
    </section>
  </section>
}
