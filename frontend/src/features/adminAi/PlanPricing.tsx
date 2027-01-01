import { useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from 'react-query'
import { read, write } from './api'
import { Panel, field, primary, queryOptions, useAdminWrite } from './ui'

type Snapshot = {
  source:number; trial:boolean; price_vnd:number; days:number|null; users:number
  pending:number; minimum:number; maximum:number
}

export function PlanPricing({userId, code}:{userId:number;code:string}) {
  const {t} = useTranslation('adminAi')
  const path = '/packages/' + code + '/pricing'
  const query = useQuery(['admin-ai',userId,'pricing',code],()=>read<Snapshot|null>(path),queryOptions)
  if (query.isError) return <button type="button" className={primary} onClick={()=>void query.refetch()}>{t('rollout.reload')}</button>
  if (!query.data) return null
  return <Publish key={code + ':' + query.data.source} path={path} current={query.data} userId={userId}/>
}

function Publish({current,path,userId}:{current:Snapshot; path:string; userId:number}) {
  const {t,i18n} = useTranslation('adminAi')
  const {busy,run,feedback} = useAdminWrite(userId)
  const [kind,setKind] = useState(current.trial ? 'official' : 'trial')
  const [days,setDays] = useState(30)
  const [amount,setAmount] = useState('')
  const [reason,setReason] = useState('')
  const attempt = useRef({body:'',key:''})
  const money = new Intl.NumberFormat(i18n.language,{style:'currency',currency:'VND'})
  const pending = current.trial && current.pending > 0
  function submit(event:FormEvent) {
    event.preventDefault()
    if (busy || pending || !reason.trim()) return
    const body = {source:current.source, users:current.users, confirm:true, reason:reason.trim(),
      kind, price_vnd:Number(amount), days}
    const encoded = JSON.stringify(body)
    if (attempt.current.body !== encoded) attempt.current = {body:encoded,key:crypto.randomUUID()}
    const message = [t('pricing.' + kind), t('pricing.confirm',{version:current.source, count:current.users,
      old:money.format(current.price_vnd), price:money.format(body.price_vnd), days}),
      t('rollout.reason') + ' · ' + body.reason].join('\n')
    void run(()=>write('post',path,{...body,request_id:attempt.current.key}),message)
  }
  return <Panel title={t('pricing.title')}>
    <p className="flex flex-wrap items-center gap-2">
      {current.trial && <strong className="rounded-lg border border-[color:var(--border)] px-2 py-1">{t('pricing.trial')}</strong>}
      {current.trial && current.days != null && current.days < 30 && <strong>{t('pricing.short',{count:current.days})}</strong>}
      {money.format(current.price_vnd)} · {t('version',{number:current.source})} · {t('pricing.impact',{count:current.users})}
    </p>
    {pending && <p role="alert">{t('pricing.blocked',{count:current.pending})}</p>}
    <form onSubmit={submit} className="space-y-3">
      <fieldset disabled={busy || pending} className="grid min-w-0 gap-3 sm:grid-cols-3">
        <label className="grid gap-1">{t('pricing.kind')}
          <select className={field} value={kind} onChange={e=>{setKind(e.target.value);setDays(30);setAmount('')}}>
            <option value="trial">{t('pricing.trial')}</option>
            {current.trial && <option value="official">{t('pricing.official')}</option>}
          </select>
        </label>
        <label className="grid gap-1">{t('pricing.amount')}
          <input className={field} required type="number" inputMode="numeric" step="1" min={current.minimum}
            max={current.maximum} value={amount} onChange={e=>setAmount(e.target.value)}/>
        </label>
        <label className="grid gap-1">{t('pricing.days')}
          <input className={field} type="number" required min={kind==='trial'?1:30} max={365} step="1"
            value={days || ''} onChange={e=>setDays(Number(e.target.value))}/>
        </label>
        <p className="text-sm sm:col-span-3">{t('pricing.minimum',{min:money.format(current.minimum),max:money.format(current.maximum)})}</p>
        {days > 0 && days < 30 && <strong className="sm:col-span-3">{t('pricing.short',{count:days})}</strong>}
        <label className="grid gap-1 sm:col-span-3">{t('rollout.reason')}
          <textarea className={field} required rows={2} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/>
        </label>
        <button disabled={!reason.trim()} className={primary+' sm:col-span-3'}>{t('pricing.review')}</button>
      </fieldset>
    </form>
    {feedback}
  </Panel>
}
