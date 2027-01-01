import { planLabel } from '../aiPackageLabels'
import { MoMoCheckout } from './MoMoCheckout'
import { isWallet, walletSession, walletPolling } from './logic'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from 'react-query'
import { ArrowRight, CheckCircle, Clock, Printer, XCircle } from 'lucide-react'
import { RecordInfo } from './SalesInfo'
import { cancelOrder, goToGateway, keys, orderPath, pageSize, paymentsPath, readOrder, resumeOrder, useHistory, useRefreshBilling } from './api'
import { isOpen, isSettled, pollTimeout, resultKind, type Order, type OrderDetail } from './logic'
import { Membership } from './Membership'
import { EmptyStateCard, Heading, HistoryLink, Problem, Row, Sandbox, Status, useCopy, Wait } from './ui'

export function OrderList({ uid }: {uid: number}) {
  const { t, date, money } = useCopy()
  const [page, setPage] = useState(0)
  const query = useHistory(uid, page * pageSize)
  if (query.isLoading) return <Wait/>
  if (query.isError || !query.data) return <Problem retry={query.refetch}/>
  const {items, has_more} = query.data
  return <>
    {!items.length ? <EmptyStateCard history /> :
      <section className="plan-card overflow-hidden">
        <table className="plan-orders" aria-label={t('history')}>
          <thead><tr>
            {['orderCode', 'planName', 'amountLabel', 'timeLabel', 'orderState', 'actions'].map(key =>
              <th scope="col" key={key}>{t(key)}</th>)}
          </tr></thead>
          <tbody>{items.map(order => <tr key={order.code}>
            <td data-label={t('orderCode')}><code className="block break-all text-xs">{order.code}</code></td>
            <td data-label={t('planName')} className="font-semibold">{planLabel(t, order.package_code, order.display_name)}</td>
            <td data-label={t('amountLabel')} className="font-bold tabular-nums">{money(order.amount)}</td>
            <td data-label={t('timeLabel')}><time dateTime={order.created_at}>{date(order.created_at)}</time></td>
            <td data-label={t('orderState')}><Status order={order}/></td>
            <td><Link to={orderPath(order.code)} className="plan-order-action"
              aria-label={t('openOrder', {code:order.code})}>
              {t('detail')} <ArrowRight size={15} aria-hidden/>
            </Link></td>
          </tr>)}</tbody>
        </table>
      </section>}
      {(page > 0 || has_more) && <nav className="plan-card pay-heading p-3" aria-label={t('history')}>
        <button type="button" className="pay-btn" disabled={!page} onClick={() => setPage(page-1)}>{t('previous')}</button>
        <span>{t('page',{page:page+1})}</span>
        <button type="button" className="pay-btn" disabled={!has_more} onClick={() => setPage(page+1)}>{t('nextPage')}</button>
      </nav>}
  </>
}

function CancelForm({ order, done, close }: {order: Order; done: (value: OrderDetail) => void; close: () => void}) {
  const { t, money } = useCopy()
  const [reason,setReason] = useState('')
  const lock = useRef(false)
  const [busy,setBusy] = useState(false)
  const [failed,setFailed] = useState(false)
  async function submit() {
    if (lock.current || !reason.trim()) return
    lock.current = true
    setBusy(true)
    try {
      done(await cancelOrder(order.code, reason.trim()))
    } catch {
      setFailed(true)
      setBusy(false)
      lock.current = false
    }
  }
  return <form className="pay-note space-y-3" onSubmit={e => {e.preventDefault();void submit()}}>
    <h3 className="text-lg font-bold">{t('cancelTitle')}</h3>
    <p>{t('cancelOrder',{name:planLabel(t, order.package_code, order.display_name), amount:money(order.amount)})}</p>
    <code className="block break-all">{order.code}</code>
    <label className="block">{t('reason')}
      <textarea rows={2} value={reason} maxLength={500} required disabled={busy}
        className="mt-2 block w-full rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-elevated)] p-3"
        onChange={e=>setReason(e.target.value)}/>
    </label>
    {failed && <Problem message="cancelError"/>}
    <div className="flex flex-wrap gap-3">
      <button className="pay-btn" type="button" disabled={busy} onClick={close}>{t('keep')}</button>
      <button className="pay-btn pay-primary" type="submit" disabled={!reason.trim() || busy}>
        {busy ? t('updating') : t('cancelConfirm')}
      </button>
    </div>
  </form>
}

function PendingActions({ uid, order }: {uid: number; order: OrderDetail}) {
  const { t } = useCopy()
  const [ask, setAsk] = useState(false)
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const client = useQueryClient()
  const refresh = useRefreshBilling(uid)
  const navigate = useNavigate()
  const detail = keys.detail(uid,order.code)
  async function resume() {
    if (lock.current || (!order.sandbox && !window.confirm(t('liveConfirm')))) return
    lock.current = true
    setBusy(true)
    try {
      const next = await resumeOrder(order.code)
      if (next.sandbox !== order.sandbox) throw Error('environment_changed')
      if (next.amount !== order.amount) throw Error('order_mismatch')
      if (isWallet(order.provider) || isWallet(next.provider)) {
        await client.invalidateQueries(detail)
        return
      }
      goToGateway(next)
    } catch {
      setError(true)
      void client.invalidateQueries(detail)
    } finally {
      setBusy(false)
      lock.current = false
    }
  }
  function done(value: OrderDetail) {
    client.setQueryData(detail, value)
    void refresh()
    navigate(orderPath(order.code), {replace:true})
  }
  if (ask) return <CancelForm order={order} close={()=>setAsk(false)} done={done}/>
  return <div className="space-y-3">
    {error && <Problem message="resumeError"/>}
    {order.consent === null && <p>{t('sales.legacyPending')}</p>}
    <div className="flex flex-wrap gap-3">
      {!walletSession(order) && !order.payment_paused && order.payment_mode !== 'disabled' &&
      <button className="pay-btn pay-primary" type="button" disabled={busy || order.consent === null} onClick={() => void resume()}>
        {busy ? t('updating') : t('resume')}</button>}
      <button className="pay-btn" type="button" disabled={busy} onClick={()=>setAsk(true)}>{t('cancel')}</button>
    </div>
  </div>
}

export function Receipt({ order }: {order: OrderDetail}) {
  const { t, money, date, term } = useCopy()
  const period = order.subscription
  const printable = !!order.receipt || (isSettled(order.state) && !order.needs_review)
  return <article className="pay-receipt theme-card pay-panel space-y-4">
    <header className="pay-heading">
      <h2 className="text-xl font-semibold">{printable ? t('receipt') : t('detail')}</h2>
      {printable && <button type="button" className="pay-btn pay-no-print" onClick={() => window.print()}>
        <Printer size={16}/>{t('print')}</button>}
    </header>
    <div className="hidden print:block"><Sandbox mode={order.sandbox ? (order.provider === 'mock' ? 'mock' : 'sandbox') : 'live'}/></div>
    <dl>
      <Row label={t('reference')}><code className="break-all">{order.code}</code></Row>
      <Row label={t('plan')}>{planLabel(t, order.package_code, order.display_name)} · {t('version',{version:order.version})}</Row>
      <Row label={t('orderState')}><Status order={order}/></Row>
      <Row label={t('createdAt')}>{date(order.created_at)}</Row>
      {order.paid_at && <Row label={t('paidAt')}>{date(order.paid_at)}</Row>}
      {isOpen(order.state) && <Row label={t('payBefore')}>{date(order.expires_at)}</Row>}
      <Row label={t('termLabel')}>{term(order)}</Row>
      {period && <>
        <Row label={t('validFrom')}>{date(period.starts_at)}</Row>
        <Row label={t('validTo')}>{date(period.ends_at)}</Row>
      </>}
      <Row label={t('total')}>{money(order.amount)}</Row>
      {order.refunded > 0 && <>
        <Row label={t('refundTotal')}>{money(order.refunded)}</Row>
        <Row label={t('net')}>{money(order.amount-order.refunded)}</Row>
      </>}
    </dl>
    {order.refunds.map((row, i) => <p key={i} className="text-sm">{t('refundEntry',{
      amount:money(row.amount), date:date(row.settled_at || row.created_at),
      state:t('refund.' + row.state,{defaultValue:t('states.review')}),
    })}</p>)}
    <RecordInfo order={order}/>
    {printable && <p className="pay-muted text-sm">{t('printNote')}</p>}
  </article>
}

function Result({ order, timedOut, recheck, result, checking }: {
    order: OrderDetail; timedOut: boolean; recheck: () => void; result: boolean; checking: boolean
}) {
  const { t, date } = useCopy()
  const kind = resultKind(order)
  const pending = kind === 'pending'
  const ok = kind === 'paid'
  const Icon = ok ? CheckCircle : pending || kind === 'review' ? Clock : XCircle
  return <section className="theme-card pay-panel pay-no-print space-y-3" role="status">
    <div className="pay-inline">
      <Icon className="shrink-0" size={22} aria-hidden="true"/>
      <h2 data-outcome={kind} className="text-lg font-semibold">{t('states.' + kind)}</h2>
    </div>
    <p>{t('outcome.' + kind)}</p>
    {ok && order.subscription && <p>{t('effective',{date:date(order.subscription.starts_at)})}</p>}
    {pending && result && <p>{isWallet(order.provider)
      ? t('wallet.autoCheck') : timedOut ? t('waitEnded') : t('polling')}</p>}
    <div className="flex flex-wrap items-center gap-3">
      {((pending && !walletSession(order)) || kind === 'review') && <button type="button" className="pay-btn" disabled={checking}
        onClick={recheck}>{checking ? t('checking') : t('checkAgain')}</button>}
      {!pending && kind !== 'review' && <Link className="pay-btn pay-primary" to={paymentsPath}>
        {ok ? t('viewUpdated') : t('chooseAgain')}
      </Link>}
      <HistoryLink />
    </div>
  </section>
}

export function OrderPage({uid,code,result}: {uid: number; code: string; result: boolean}) {
  const { t } = useCopy()
  const refresh = useRefreshBilling(uid)
  const started = useRef(Date.now())
  const [timedOut,setTimedOut] = useState(false)
  const [attempt,setAttempt] = useState(0)
  const last = useRef('')
  const query = useQuery(keys.detail(uid,code), ({ signal }) => readOrder(code,signal), {
    retry: false, cacheTime: 0, refetchOnWindowFocus: true, refetchOnMount:'always',
    refetchInterval: row => row && isWallet(row.provider) ? walletPolling(row, started.current)
      : !timedOut && row && result && resultKind(row) === 'pending' ? 2000 : false,
  })
  const row = query.data
  const waiting = row && resultKind(row) === 'pending'
  const wallet = !!row && isWallet(row.provider)
  const polling = result || wallet
  useEffect(() => {
    if (!polling || !waiting) return
    const timer = window.setTimeout(() => setTimedOut(true), pollTimeout)
    return () => clearTimeout(timer)
  }, [polling,waiting,attempt])
  useEffect(() => {
    if (!row || last.current === row.state) return
    last.current = row.state
    if (!isOpen(row.state)) void refresh()
  }, [row,refresh])
  const retry = () => {
    started.current = Date.now()
    setTimedOut(false)
    setAttempt(n=>n+1)
    void query.refetch()
  }
  if (query.isError) return <Problem message="statusError" retry={retry}/>
  if (!row) return <Wait/>
  return <div className="mx-auto max-w-3xl space-y-4">
    <Heading title={result ? t('result') : t('detail')} />
    {waiting && wallet && <MoMoCheckout key={row.code} order={row} recheck={retry} checking={query.isFetching}/>}
    <Result order={row} timedOut={timedOut} recheck={retry} result={polling} checking={query.isFetching}/>
    {waiting && (wallet || !result || timedOut) && <PendingActions uid={uid} order={row}/>}
    <Receipt order={row} />
    {isSettled(row.state) && <div className="pay-no-print"><Membership uid={uid}/></div>}
  </div>
}
