import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { isAxiosError } from 'axios'
import { Image, Lock, Type, Upload, X } from 'lucide-react'
import { useQuery } from 'react-query'
import { useTranslation } from 'react-i18next'
import Avatar from '../Avatar'
import { initialColors } from '../avatarColors'
import { authAPI, type AvatarSave, type UserAvatar } from '../../services/api'
import { avatarErrorKey } from '../../services/avatarTypes'
import AvatarUploadPanel from './AvatarUploadPanel'

type Tab = 'initials' | 'preset' | 'upload'
const tabLabels = { initials: 'avatar.initials', preset: 'avatar.presets', upload: 'avatar.upload' } as const
const tabIcons = { initials: Type, preset: Image, upload: Upload }
const groups = ['nature', 'scenery', 'objects'] as const

const focusStyle = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--primary)]'
const optionStyle = 'flex min-w-0 items-center gap-2 rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-elevated)] p-2 peer-checked:border-[color:var(--primary)] peer-checked:bg-[color:var(--accent)] peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-[color:var(--primary)] peer-disabled:border-dashed'

export default function AvatarPickerDialog({ user, onClose, onSave }: {
  user: UserAvatar & { id: number; username: string }
  onClose: () => void
  onSave: (selection: AvatarSave) => Promise<void>
}) {
  const { t, i18n } = useTranslation('profile')
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const tabRefs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({})
  const saving = useRef(false)
  const [selectedTab, setTab] = useState<Tab>(user.avatar_type ?? 'initials')
  const [color, setColor] = useState(user.avatar_color || 'theme')
  const [presetCode, setPresetCode] = useState(user.avatar_code || '')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string>()
  const [uploadSelection, setUploadSelection] = useState<Extract<AvatarSave, { type: 'upload' }>>()
  const { data, isError, refetch } = useQuery(
    ['auth', 'avatar-catalog', user.id],
    () => authAPI.getAvatarCatalog().then(response => response.data),
    { retry: false },
  )
  const preset = data?.presets.find(item => item.code === presetCode)
  const availableColor = data?.colors.includes(color) ? color : 'theme'
  const language = i18n.resolvedLanguage === 'vi' ? 'vi' : 'en'
  const upload = data?.upload?.enabled ? data.upload : undefined
  const tabs: Tab[] = upload ? ['initials', 'preset', 'upload'] : ['initials', 'preset']
  const tab = selectedTab === 'upload' && !upload ? 'initials' : selectedTab
  const selection: AvatarSave | undefined = tab === 'preset'
    ? preset?.unlocked ? { type: 'preset', code: presetCode } : undefined
    : tab === 'upload'
      ? uploadSelection
      : data ? { type: 'initials', color: availableColor === 'theme' ? undefined : availableColor } : undefined

  useEffect(() => {
    const element = dialog.current
    const trigger = document.activeElement
    element?.showModal()
    const selectedTab = element?.querySelector<HTMLButtonElement>('[aria-selected="true"]')
    selectedTab?.focus()
    return () => {
      element?.close()
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus()
    }
  }, [])

  function moveTab(event: KeyboardEvent<HTMLButtonElement>) {
    const index = tabs.indexOf(tab)
    const next = {
      Home: 0,
      End: tabs.length - 1,
      ArrowLeft: (index + tabs.length - 1) % tabs.length,
      ArrowRight: (index + 1) % tabs.length,
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    setTab(tabs[next])
    tabRefs.current[tabs[next]]?.focus()
  }

  function close() {
    if (!saving.current) onClose()
  }

  async function save() {
    if (saving.current || !selection) return
    saving.current = true
    setPending(true)
    setError(undefined)
    try {
      await onSave(selection)
      onClose()
    } catch (failure) {
      const detail = isAxiosError<{ detail?: string }>(failure) ? failure.response?.data?.detail : undefined
      setError(avatarErrorKey(detail))
      if (detail === 'avatar_locked' || detail === 'avatar_upload_disabled') void refetch()
    } finally {
      saving.current = false
      setPending(false)
    }
  }

  const preview: UserAvatar = tab === 'preset'
    ? { avatar_type: 'preset', avatar_asset_path: preset?.asset_path ?? (presetCode === user.avatar_code ? user.avatar_asset_path : undefined) }
    : tab === 'upload' && user.avatar_type === 'upload'
      ? user
      : { avatar_type: 'initials', avatar_color: data ? availableColor : color }

  return <dialog
    ref={dialog}
    aria-labelledby={`${id}-title`}
    onCancel={event => { event.preventDefault(); close() }}
    className="fixed bottom-auto left-1/2 right-auto top-2 m-0 max-h-[calc(100dvh-2.5rem)] w-[calc(100%-1rem)] max-w-lg -translate-x-1/2 overflow-hidden rounded-2xl border border-[color:var(--border)] bg-[color:var(--bg-elevated)] p-0 text-[color:var(--text)] shadow-[var(--shadow-card)] backdrop:bg-black/50 sm:top-1/2 sm:max-h-[calc(100dvh-2rem)] sm:-translate-y-1/2"
  >
    <form onSubmit={event => { event.preventDefault(); void save() }} className="flex max-h-[calc(100dvh-2.5rem-2px)] flex-col sm:max-h-[calc(100dvh-2rem-2px)]">
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-[color:var(--border)] px-3 py-2 sm:px-5 sm:py-3">
        <h2 id={`${id}-title`} className="font-heading text-lg font-bold">{t('avatar.title')}</h2>
        <button type="button" onClick={close} aria-label={t('avatar.close')} disabled={pending} className={`grid size-10 shrink-0 place-items-center rounded-xl hover:bg-[color:var(--accent)] ${focusStyle}`}>
          <X size={18} aria-hidden="true" />
        </button>
      </header>

      <div className="min-h-0 space-y-3 overflow-y-auto overscroll-contain px-3 py-3 sm:space-y-4 sm:px-5">
        <div className="flex items-center gap-3 rounded-xl border border-[color:var(--border)] bg-[color:var(--card-glass)] p-2 sm:p-3">
          <Avatar user={{ username: user.username, ...preview }} size="card" decorative />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[color:var(--text-muted)]">{t('avatar.preview')}</p>
            <p className="break-all text-sm font-bold">{user.username}</p>
          </div>
        </div>
        <div role="tablist" aria-label={t('avatar.type')} className={`grid ${upload ? 'grid-cols-3' : 'grid-cols-2'} gap-1 rounded-xl bg-[color:var(--card-glass)] p-1`}>
          {tabs.map(item => {
            const Icon = tabIcons[item]
            return <button key={item} type="button" role="tab" id={`${id}-tab-${item}`} aria-selected={tab === item}
              aria-controls={`${id}-panel-${item}`} tabIndex={tab === item ? 0 : -1}
              ref={element => { tabRefs.current[item] = element }} onClick={() => { setTab(item); setError(undefined) }} onKeyDown={moveTab}
              className={`flex min-h-10 min-w-0 items-center justify-center gap-1 rounded-lg px-1 text-center text-xs font-semibold sm:text-sm ${focusStyle} ${tab === item ? 'bg-[color:var(--accent)] text-[color:var(--text)]' : 'text-[color:var(--text-muted)]'}`}>
              <Icon size={16} className="hidden shrink-0 min-[380px]:block" aria-hidden="true" />
              {t(tabLabels[item])}
            </button>
          })}
        </div>

        {!data && (isError
          ? <div role="alert" className="space-y-2 text-sm">
            <p>{t('avatar.loadError')}</p>
            <button type="button" onClick={() => void refetch()} className="btn btn-outline btn-sm motion-reduce:transition-none">{t('avatar.retry')}</button>
          </div>
          : <p role="status" className="text-sm text-[color:var(--text-muted)]">{t('avatar.loading')}</p>)}

        <section role="tabpanel" id={`${id}-panel-initials`} aria-labelledby={`${id}-tab-initials`} hidden={tab !== 'initials'}>
          {data && <fieldset disabled={pending}>
            <legend className="mb-2 text-sm font-semibold">{t('avatar.color')}</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {data.colors.map(value => <label key={value} className="min-w-0 cursor-pointer">
                <input type="radio" className="peer sr-only" name={`${id}-color`} checked={availableColor === value} onChange={() => { setColor(value); setError(undefined) }} />
                <span className={`min-h-11 ${optionStyle}`}>
                  <span aria-hidden="true" className={`size-4 shrink-0 rounded-full border border-[color:var(--border)] ${initialColors[value] || 'bg-[color:var(--primary)]'}`} />
                  <span className="break-words text-xs font-medium sm:text-sm">{t(`avatar.colors.${value}`, { defaultValue: t('avatar.customColor') })}</span>
                </span>
              </label>)}
            </div>
          </fieldset>}
        </section>
        {upload && <section role="tabpanel" id={`${id}-panel-upload`} aria-labelledby={`${id}-tab-upload`} hidden={tab !== 'upload'}>
          <AvatarUploadPanel policy={upload} busy={pending} onSelection={setUploadSelection} />
        </section>}

        <section role="tabpanel" id={`${id}-panel-preset`} aria-labelledby={`${id}-tab-preset`} hidden={tab !== 'preset'}>
          {data && <fieldset disabled={pending} className="space-y-3">
            <legend className="sr-only">{t('avatar.presets')}</legend>
            {groups.map(group => {
              const options = data.presets.filter(item => item.group === group)
              if (!options.length) return null
              return <div key={group}>
                <h3 className="mb-2 text-sm font-semibold">{t(`avatar.groups.${group}`)}</h3>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {options.map(item => <label key={item.code} className={item.unlocked ? 'min-w-0 cursor-pointer' : 'min-w-0'}>
                    <input type="radio" className="peer sr-only" name={`${id}-preset`} disabled={!item.unlocked}
                      checked={presetCode === item.code} onChange={() => { setPresetCode(item.code); setError(undefined) }} />
                    <span className={`h-full flex-col items-start min-[380px]:flex-row min-[380px]:items-center sm:flex-col sm:items-start ${optionStyle}`}>
                      <Avatar user={{ username: user.username, avatar_type: 'preset', avatar_asset_path: item.asset_path }} size="tile" decorative />
                      <span className="min-w-0 break-words text-xs font-semibold">
                        {item.names[language]}
                        {!item.unlocked && <span className="mt-1 block font-normal text-[color:var(--text-muted)]">
                          <Lock size={12} className="me-1 inline-block" aria-hidden="true" />
                          {t(`avatar.unlock.${item.unlock.kind}`)}
                        </span>}
                      </span>
                    </span>
                  </label>)}
                </div>
              </div>
            })}
            {!data.presets.length && <p className="text-sm text-[color:var(--text-muted)]">{t('avatar.empty')}</p>}
          </fieldset>}
        </section>
      </div>
      <footer className="shrink-0 border-t border-[color:var(--border)] px-3 py-2 sm:px-5 sm:py-3">
        {error && <p role="alert" className="mb-2 text-sm font-semibold text-[color:var(--text)]">{t(`avatar.${error}`)}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={close} disabled={pending} className="btn btn-outline btn-md motion-reduce:transition-none">{t('avatar.cancel')}</button>
          <button type="submit" disabled={pending || !selection} className="btn btn-primary btn-md motion-reduce:transition-none">{t(pending ? 'avatar.saving' : 'avatar.save')}</button>
        </div>
        {pending && <span role="status" className="sr-only">{t('avatar.saving')}</span>}
      </footer>
    </form>
  </dialog>
}
