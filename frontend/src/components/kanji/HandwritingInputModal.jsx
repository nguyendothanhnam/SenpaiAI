import { useCallback, useId, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { X } from 'lucide-react'
import { useDialogFocus } from '../../hooks/useDialogFocus'
import UnknownKanjiLookup from './UnknownKanjiLookup'

export default function HandwritingInputModal({ open, onClose, onSelect }) {
  const { t } = useTranslation('common')
  const ref = useRef(null), id = useId()
  const dismiss = useCallback(onClose, [onClose])
  useDialogFocus(ref, open, dismiss)
  if (!open) return null
  return <div className="fixed inset-0 z-[80] grid place-items-center bg-black/50 p-2 backdrop-blur-sm sm:p-4">
    <section ref={ref} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} className="max-h-[calc(100dvh-1rem)] w-full max-w-5xl overflow-y-auto rounded-3xl border border-[color:var(--border)] bg-[color:var(--card)] p-4 text-[color:var(--text)] shadow-2xl outline-none sm:p-6">
      <header className="mb-5 flex items-center justify-between gap-3 border-b border-[color:var(--border)] pb-4"><h2 id={id} className="font-bold">{t('kanjiCnn.chatTitle')}</h2><button type="button" onClick={onClose} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-[color:var(--border)] hover:bg-[color:var(--accent)]" aria-label={t('kanjiCnn.close')}><X size={20} /></button></header>
      <UnknownKanjiLookup onSelect={kanji => { onSelect(kanji); onClose() }} />
    </section>
  </div>
}
