import { useEffect, useState } from 'react'
import { Clock3, ExternalLink, ScanLine } from 'lucide-react'
import { planLabel } from '../aiPackageLabels'
import { timeLeft, walletSession, type OrderDetail } from './logic'
import { useCopy } from './ui'

export function MoMoCheckout({order, recheck, checking}: {
  order: OrderDetail; recheck: () => void; checking: boolean
}) {
  const { t, money, date } = useCopy()
  const [now, setNow] = useState(Date.now)
  const [broken, setBroken] = useState(false)
  const left = timeLeft(order.expires_at, now)
  const active = !!left
  useEffect(() => {
    if (!active) return
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    const wake = () => setNow(Date.now())
    window.addEventListener('focus', wake)
    return () => {
      window.clearInterval(id)
      window.removeEventListener('focus', wake)
    }
  }, [active])
  const session = walletSession(order, now)
  if (!left) return <p role="status" className="pay-note">{t('wallet.ended')}</p>
  if (!session) return <p role="status" className="pay-note">{t('wallet.noSession')}</p>
  return <section className="theme-card pay-panel pay-no-print wallet-checkout" aria-label={t('wallet.title')}>
    <div className="wallet-code">
      {session.qr && !broken ? <img width={296} height={296} alt={t('wallet.image')}
        src={session.qr} onError={()=>setBroken(true)}/> :
        <p className="pay-note" role="status">{t('wallet.noQr')}</p>}
      <div className="pay-inline">
        <Clock3 size={17} aria-hidden />
        <span>{t('wallet.remaining')}</span>
        <strong role="timer" className="tabular-nums">{left}</strong>
      </div>
      <time className="pay-muted text-sm" dateTime={order.expires_at}>{date(order.expires_at)}</time>
    </div>
    <div className="min-w-0 space-y-3">
      <div className="pay-inline"><ScanLine aria-hidden size={21}/>
        <h2 className="text-xl font-semibold">{t('wallet.title')}</h2></div>
      <p className="font-medium">{planLabel(t, order.package_code, order.display_name)}</p>
      <strong className="pay-price">{money(order.amount)}</strong>
      <p className="pay-muted text-sm">{t('reference')}</p>
      <code className="block break-all text-sm">{order.code}</code>
      <ol className="wallet-steps">{['open','scan','verify'].map(key=>
        <li key={key}>{t('wallet.'+key)}</li>)}</ol>
      <button type="button" disabled={checking} onClick={recheck} className="pay-btn pay-primary w-full">
        {checking ? t('checking') : t('wallet.paid')}
      </button>
      <a className="pay-btn w-full" href={session.fallback} target="_blank" referrerPolicy="no-referrer"
        rel="noreferrer noopener" onClick={e=>{
          if (!walletSession(order)) { e.preventDefault(); recheck() }
        }}>{t('wallet.browser')} <ExternalLink aria-hidden size={16}/></a>
    </div>
  </section>
}
