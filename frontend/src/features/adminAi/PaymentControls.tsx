import { useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery, useQueryClient } from 'react-query'
import { AlertTriangle, ShieldCheck, Trash2 } from 'lucide-react'
import { read, write } from './api'
import { Panel, State, button, field, primary, useAdminWrite } from './ui'

type Member = {id:number;username:string|null;active:boolean}
type Policy = {
  members?:Member[]
  provider: string; paused: boolean; allowed: number[]; version: number; trial: boolean
  order_limit: number; user_daily_limit: number; global_daily_limit: number
}

export function PaymentControls({uid}: {uid:number}) {
  const {t,i18n} = useTranslation('adminAi')
  const key = ['admin-ai',uid,'payment-controls']
  const query = useQuery(key, () => read<Policy>('/payments/controls'), {
    refetchOnWindowFocus:true, refetchInterval:30000, cacheTime:0, retry:1,
  })
  const client = useQueryClient()
  const policy = query.data
  const money = new Intl.NumberFormat(i18n.language,{style:'currency',currency:'VND'})
  async function reload() {
    await Promise.all([
      query.refetch(), client.invalidateQueries(['gateway',uid]),
      client.invalidateQueries(['reconciliation',uid]), client.invalidateQueries(['payments']),
    ])
  }
  return <Panel title={t('rollout.title')}>
    <State query={query}/>
    {policy && !query.isError && <>
      <div className="flex flex-wrap gap-2" role="status">
        <strong className="rounded-lg bg-[color:var(--accent)] px-3 py-2">
          {t('rollout.'+(policy.paused ? 'paused' : policy.trial ? 'trial' : 'open'))}
        </strong>
        <span className="self-center text-sm">{t('rollout.scope',{provider:policy.provider,version:policy.version})}</span>
      </div>
      <dl className="grid gap-3 sm:grid-cols-3">
        {(['order_limit','user_daily_limit','global_daily_limit'] as const).map(key=>
          <div key={key} className="rounded-xl border border-[color:var(--border)] p-3">
            <dt className="text-sm text-[color:var(--text-muted)]">{t('rollout.'+key)}</dt>
            <dd className="font-bold tabular-nums">{money.format(policy[key])}</dd>
          </div>)}
      </dl>
      <p className="text-sm text-[color:var(--text-muted)]">{t('rollout.limits')}</p>
      <Editor key={policy.provider + ':' + policy.version} policy={policy} uid={uid} reload={reload}/>
    </>}
  </Panel>
}

function Editor({policy,uid,reload}: {policy:Policy;uid:number;reload:()=>Promise<void>}) {
  const {t} = useTranslation('adminAi')
  const {busy,run,feedback} = useAdminWrite(uid)
  const [ids,setIds] = useState(policy.allowed)
  const [draft,setDraft] = useState('')
  const [reason,setReason] = useState('')
  const [error,setError] = useState('')
  const [saved,setSaved] = useState(false)
  const attempt = useRef({request:'', body:''})
  const dirty = ids.join(',') !== policy.allowed.join(',')
  const ready = !!reason.trim() && !busy && !saved
  const [members,setMembers] = useState(policy.members ?? [])
  const [looking,setLooking] = useState(false)
  const name = (id:number) => members.find(row=>row.id===id)?.username || '#' + id
  async function add(event: FormEvent) {
    event.preventDefault()
    const account = draft.trim()
    if (looking || !account || busy || saved) return
    setLooking(true)
    setError('')
    try {
      const row = await write<Member>('post','/payments/controls/lookup',{account})
      if (ids.includes(row.id)) {
        setIds(ids.filter(value=>value!==row.id))
      } else if (row.active && ids.length < 500) {
        setMembers([...members.filter(value=>value.id!==row.id),row])
        setIds([...ids,row.id].sort((a,b)=>a-b))
      } else {
        setError('rollout.badId')
        return
      }
      setDraft('')
    } catch {
      setError('rollout.badId')
    } finally {
      setLooking(false)
    }
  }
  function apply(toggle: boolean) {
    if (!toggle && looking) return
    if (!ready || (!toggle && (!dirty || !!draft.trim()))) return
    // Emergency actions only change the switch. Uncommitted list edits are not silently submitted.
    const allowed = toggle ? policy.allowed : ids
    const paused = toggle ? !policy.paused : policy.paused
    const key = toggle ? (paused ? 'pause' : 'resume') : 'save'
    const body = {provider:policy.provider, version:policy.version, allowed, paused, confirm:true, reason:reason.trim()}
    const encoded = JSON.stringify(body)
    if (attempt.current.body !== encoded) attempt.current = {request:crypto.randomUUID(),body:encoded}
    const message = [t('rollout.'+key), t('rollout.impact',{provider:policy.provider}),
      t('rollout.members',{count:allowed.length}),
      !toggle && t('rollout.changes',{added:ids.filter(id=>!policy.allowed.includes(id)).map(id=>name(id)+' (#'+id+')').join(', ') || '—',
        removed:policy.allowed.filter(id=>!ids.includes(id)).map(id=>name(id)+' (#'+id+')').join(', ') || '—'}),
      t('rollout.reason') + ' · ' + body.reason].filter(Boolean).join('\n')
    setError('')
    void run(async()=>{
      await write('put','/payments/controls',{...body,request_id:attempt.current.request})
      setSaved(true)
      await reload()
    },message)
  }
  return <div className="space-y-4" data-rollout={policy.paused ? 'paused' : 'ready'}>
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="min-w-0 space-y-3">
        <h3 className="flex items-center gap-2 font-semibold"><ShieldCheck size={18} aria-hidden/>
          {t('rollout.members',{count:ids.length})}</h3>
        <p className="text-sm">{t(policy.trial ? 'rollout.restricted' : 'rollout.inactive')}</p>
        <p className="text-sm">{t('rollout.lookupHint')}</p>
        <form className="flex flex-wrap items-end gap-2" onSubmit={add}>
          <label className="grid min-w-0 grow basis-36 gap-1">{t('rollout.account')}
            <input type="text" autoComplete="off" maxLength={254} value={draft}
              disabled={busy || saved || looking} className={field} onChange={e=>{setDraft(e.target.value);setError('')}}/>
          </label>
          <button className={button} disabled={busy || saved || looking || !draft.trim()}>{t('rollout.add')}</button>
        </form>
        <ul className="flex max-h-40 flex-wrap gap-2 overflow-auto">
          {ids.map(id=><li key={id}>
            <button type="button" disabled={busy || saved || looking} className={button}
              aria-label={t('rollout.remove',{id})} onClick={()=>setIds(ids.filter(x=>x!==id))}>
              <span className="max-w-44 truncate">{name(id)}</span>
              <span className="text-xs">{t(members.find(row=>row.id===id)?.active ? 'rollout.enabled' : 'rollout.unavailable')}</span>
              <Trash2 size={15} aria-hidden/>
            </button>
          </li>)}
        </ul>
        {dirty && <p className="text-sm" role="status">{t('rollout.draft')}</p>}
      </section>
      <section className="order-first min-w-0 space-y-3 rounded-xl border border-red-200 lg:order-last bg-red-50/40 p-4 dark:border-red-900 dark:bg-red-950/20">
        <h3 className="flex items-center gap-2 font-bold text-red-700 dark:text-red-300">
          <AlertTriangle size={19} aria-hidden/>{t('rollout.stop')}</h3>
        <p className="text-sm">{t('rollout.impact',{provider:policy.provider})}</p>
        <label className="grid gap-1">{t('rollout.reason')}
          <textarea required rows={2} maxLength={500} className={field} disabled={busy || saved || looking}
            value={reason} onChange={e=>setReason(e.target.value)}/>
        </label>
        <button type="button" data-control="emergency" disabled={!ready} className={button+' w-full admin-danger'}
          onClick={()=>apply(true)}>{t(policy.paused ? 'rollout.resume' : 'rollout.pause')}</button>
      </section>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <button data-control="members" className={primary} type="button" disabled={looking || !ready || !dirty || !!draft.trim()}
        onClick={()=>apply(false)}>{t('rollout.save')}</button>
      <button type="button" className={button} disabled={busy} onClick={()=>{
        setIds(policy.allowed); setDraft(''); setReason(''); setError(''); void reload()
      }}>{t('rollout.reload')}</button>
    </div>
    {error && <p role="alert">{t(error)}</p>}
    {feedback}
  </div>
}
