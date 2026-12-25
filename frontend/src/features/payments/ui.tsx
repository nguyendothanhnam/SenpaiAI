import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { AlertTriangle, RotateCw, ShieldCheck } from 'lucide-react'
import { dateTime, money, resultKind, type Order, type Term } from './logic'

export function useCopy() {
  const { t, i18n } = useTranslation('payments')
  const lang = i18n.language || 'vi'
  return {
    t, lang,
    money: (amount: number) => money(amount, lang),
    number: (tokens: number | null) => tokens == null ? t('unlimited') : tokens.toLocaleString(lang),
    date: (at?: string | null) => at ? dateTime(at, lang) : t('noEnd'),
    term: (term: Term) => term.term_count && term.term_unit
      ? t('term.' + term.term_unit, { count: term.term_count }) : t('noEnd'),
  }
}

export function Sandbox() {
  const { t } = useCopy()
  return <div className="pay-sandbox"><ShieldCheck size={18} aria-hidden="true" />{t('sandbox')}</div>
}

export function Wait() {
  const { t } = useCopy()
  return <p role="status" className="pay-inline p-4"><RotateCw className="animate-spin motion-reduce:animate-none" size={16} />{t('loading')}</p>
}

export function Problem({ retry, message = 'unavailable' }: {retry?: () => unknown; message?: string}) {
  const { t } = useCopy()
  return <div role="alert" className="pay-inline pay-note">
    <AlertTriangle aria-hidden="true" size={18} /><span>{t(message)}</span>
    {retry && <button className="pay-link" type="button" onClick={() => void retry()}>{t('retry')}</button>}
  </div>
}

export function Heading({ title, children }: {title: string; children?: ReactNode}) {
  return <header className="pay-heading"><h1 className="font-heading text-2xl font-bold sm:text-3xl">{title}</h1>{children}</header>
}

export function Row({ label, children }: {label: string; children: ReactNode}) {
  return <div className="pay-row"><dt>{label}</dt><dd>{children}</dd></div>
}

export function Status({ order }: { order: Order }) {
  const { t } = useCopy()
  const kind = resultKind(order)
  return <span className="pay-state" data-state={kind}>{t('states.' + kind)}</span>
}

export function HistoryLink() {
  const { t } = useCopy()
  return <Link className="pay-link" to="/payments/history">{t('history')}</Link>
}
