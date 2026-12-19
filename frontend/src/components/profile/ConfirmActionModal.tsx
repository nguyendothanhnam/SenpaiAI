import { useId, useRef } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDialogFocus } from '../../hooks/useDialogFocus'

export type ProfileAction = 'reset' | 'delete'

export default function ConfirmActionModal({ action, busy, error, onCancel, onConfirm }: {
  action: ProfileAction | null; busy: boolean; error: string; onCancel: () => void; onConfirm: () => void
}) {
  const { t } = useTranslation('profile')
  const { t: common } = useTranslation('common')
  const ref = useRef<HTMLElement>(null)
  const id = useId()
  useDialogFocus(ref, Boolean(action), onCancel)
  if (!action) return null

  return createPortal(<div className="fixed inset-0 z-[150] grid place-items-center overflow-y-auto bg-black/50 p-4 backdrop-blur-sm">
    <section ref={ref} tabIndex={-1} role="alertdialog" aria-modal="true" aria-labelledby={`${id}-title`} aria-describedby={`${id}-body`}
      className="max-h-[calc(100dvh-2rem)] w-full max-w-md space-y-4 overflow-auto rounded-2xl border border-[color:var(--border)] bg-[color:var(--card)] p-5 text-[color:var(--text)] shadow-[var(--shadow-card)] outline-none sm:p-6">
      <header className="flex items-center gap-3">
        <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-red-500/10 text-red-700 dark:text-red-300"><AlertTriangle size={20} aria-hidden="true" /></div>
        <h2 id={`${id}-title`} className="text-lg font-bold">{t(action)}</h2>
      </header>
      <p id={`${id}-body`} className="text-sm text-[color:var(--text-muted)]">{t(`redesign.confirm.${action}`)}</p>
      {error && <p role="alert" className="text-sm font-medium text-red-700 dark:text-red-300">{error}</p>}
      {busy && <p role="status" className="text-sm">{t('redesign.processing')}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="btn btn-outline min-h-11 rounded-xl px-3" data-autofocus onClick={onCancel} disabled={busy}>{common('dialogs.cancel')}</button>
        <button type="button" className="btn min-h-11 rounded-xl bg-red-700 px-3 text-white hover:bg-red-800 focus-visible:ring-red-600" disabled={busy} onClick={onConfirm}>{t(action)}</button>
      </div>
    </section>
  </div>, document.body)
}
