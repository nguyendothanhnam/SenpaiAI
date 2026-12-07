import { useTranslation } from 'react-i18next'
import type { GenerationReport, PracticeSelectionReport } from '../../services/api'

export default function PracticeReport({ selection, generation, fallback }: { selection?: PracticeSelectionReport; generation?: GenerationReport | null; fallback?: boolean }) {
  const { t } = useTranslation('common')
  if (!selection?.shortfall && !generation?.rejections?.length && !fallback) return null
  return <aside className="theme-card space-y-2 rounded-xl p-4 text-sm" role="status">
    {!!selection?.shortfall && <><p>{t('practiceC.shortfall', { ...selection })}</p>{selection.reasons.map(reason => <p key={reason}>{t(`practiceC.${reason}`)}</p>)}</>}
    {fallback && <p>{t('practiceC.fallback')}</p>}
    {!!generation?.rejections?.length && <details><summary>{t('practiceC.rejections')} ({generation.rejections.length})</summary><ol className="mt-2 max-h-48 space-y-2 overflow-y-auto">{generation.rejections.map((item, index) => <li key={index}>{t('practiceC.rejection', { index: item.index, reason: t(`practiceC.reasons.${item.code}`) })}{item.prompt && <p lang="ja" className="text-[color:var(--text-muted)]">{item.prompt}</p>}</li>)}</ol></details>}
  </aside>
}
