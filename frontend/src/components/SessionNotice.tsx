import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import Login from '../pages/Login'

export default function SessionNotice() {
  const { t } = useTranslation('auth')
  const [state, setState] = useState<'ok' | 'warning' | 'expired'>('ok')
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (state === 'expired' && dialog.current && !dialog.current.open) dialog.current.showModal()
  }, [state])
  useEffect(() => {
    const warning = () => setState('warning')
    const expired = () => setState('expired')
    const renewed = () => setState('ok')
    window.addEventListener('senpai-session-warning', warning)
    window.addEventListener('senpai-session-expired', expired)
    window.addEventListener('senpai-session-renewed', renewed)
    return () => {
      window.removeEventListener('senpai-session-warning', warning)
      window.removeEventListener('senpai-session-expired', expired)
      window.removeEventListener('senpai-session-renewed', renewed)
    }
  }, [])
  if (state === 'ok') return null
  if (state === 'warning') return <div role="status" className="fixed bottom-4 left-4 right-4 z-[100] rounded-xl border border-[color:var(--border)] bg-[color:var(--card)] p-4 text-[color:var(--text)]">{t('sessionWarning')}</div>
  // Keep the underlying route mounted: unsent drafts and exercise state survive.
  return <dialog ref={dialog} onCancel={event => event.preventDefault()} aria-label={t('sessionReauthenticate')} className="fixed inset-0 z-[120] m-0 h-dvh max-h-none w-screen max-w-none overflow-auto border-0 bg-[color:var(--bg)] p-0 text-[color:var(--text)]"><Login reauth onAuthenticated={() => setState('ok')} /></dialog>
}
