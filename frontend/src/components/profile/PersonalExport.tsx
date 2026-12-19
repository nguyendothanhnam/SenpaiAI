import { useCallback, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Download } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { authAPI } from '../../services/api'
import { useDialogFocus } from '../../hooks/useDialogFocus'

export default function PersonalExport() {
  const { t, i18n } = useTranslation('profile')
  const [open, setOpen] = useState(false)
  const [format, setFormat] = useState<'json' | 'zip' | 'html'>('json')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const lock = useRef(false)
  const dialog = useRef<HTMLDivElement>(null)
  const close = useCallback(() => { if (!lock.current) setOpen(false) }, [])
  useDialogFocus(dialog, open, close)
  async function download() {
    if (lock.current) return
    lock.current = true; setBusy(true); setNotice('')
    try {
      const response = await authAPI.exportFile(format, i18n.language.startsWith('en') ? 'en' : 'vi')
      const url = URL.createObjectURL(response.data)
      const anchor = document.createElement('a')
      anchor.href = url
      const serverName = response.headers['content-disposition']?.match(/filename="(senpaiai-\d{4}-\d{2}-\d{2}\.(?:json|zip|html))"/)?.[1]
      anchor.download = serverName || `senpaiai-${new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10)}.${format}`
      document.body.append(anchor); anchor.click(); anchor.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 60000)
      setNotice(t(response.headers['x-export-truncated'] === 'true' ? 'personalExport.truncated' : 'personalExport.done'))
    } catch { setNotice(t('personalExport.error')) }
    finally { lock.current = false; setBusy(false) }
  }
  return <>
    <button type="button" className="btn btn-outline min-h-11 justify-start gap-2.5 rounded-xl px-3 text-left" onClick={() => setOpen(true)}><Download size={17} className="shrink-0 text-[color:var(--primary)]" aria-hidden="true" />{t('export')}</button>
    {open && createPortal(<div className="fixed inset-0 z-[150] flex items-center justify-center bg-black/50 p-4">
      <div ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="personal-export-title" className="w-full max-w-lg max-h-[90dvh] overflow-auto rounded-2xl border border-[color:var(--border)] bg-[color:var(--card)] p-5 space-y-4 text-[color:var(--text)] shadow-[var(--shadow-card)]">
        <h2 id="personal-export-title" className="font-semibold">{t('export')}</h2><p>{t('personalExport.confirm')}</p>
        <label className="block">{t('personalExport.format')}<select data-autofocus disabled={busy} value={format} onChange={e => setFormat(e.target.value as typeof format)} className="block w-full mt-2 p-3 rounded-lg bg-[color:var(--card)] border border-[color:var(--border)]">{(['json', 'zip', 'html'] as const).map(kind => <option key={kind} value={kind}>{t(`personalExport.${kind}`)}</option>)}</select></label>
        <p>{t('personalExport.limits')}</p><p role="status" aria-live="polite">{busy ? t('personalExport.preparing') : notice}</p>
        <div className="flex flex-wrap gap-3"><button type="button" className="btn btn-primary" disabled={busy} onClick={() => void download()}>{t('personalExport.download')}</button><button type="button" className="btn btn-outline" disabled={busy} onClick={close}>{t('personalExport.close')}</button></div>
      </div>
    </div>, document.body)}
  </>
}
