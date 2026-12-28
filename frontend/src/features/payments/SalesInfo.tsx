import { useRef, useState } from 'react'
import { Link, Route, Routes } from 'react-router-dom'
import { useQuery } from 'react-query'
import { checkPurchase, getPublication, orderPath, paymentsPath } from './api'
import { languageOf, policies, requestKey, supportLabels, validCode,
  type OrderDetail, type Policy, type Publication, type Seller, type SupportResult } from './logic'
import { Problem, useCopy, Wait } from './ui'

function SellerInfo({seller}: {seller: Seller}) {
  const {t} = useCopy()
  return <address className="pay-muted text-sm not-italic space-y-1 break-words">
    <strong>{t('sales.seller')} · {seller.name || t('sales.missing')}</strong>
    {seller.tax_id && <p>{t('sales.taxId')} · {seller.tax_id}</p>}
    <p>{t('sales.address')} · {seller.address || t('sales.missing')}</p>
    <p>{t('sales.contact')} · {seller.email ? <a className="pay-link" href={'mailto:'+seller.email}>{seller.email}</a> : t('sales.missing')}</p>
    <p>{t(seller.included == null ? 'sales.unknown' : seller.included ? 'sales.included' : 'sales.excluded')}</p>
  </address>
}

function Version({data}: {data: Publication}) {
  const {t} = useCopy()
  return <div className="break-all text-sm">
    {data.draft && <strong>{t('sales.draft')} · </strong>}
    {t('sales.revision')} {data.version}
  </div>
}

function Sections({data, page}: {data: Publication; page: Policy}) {
  const {lang, t} = useCopy()
  return <div className="space-y-3 py-3">
    {data.documents[languageOf(lang)][page].map(([heading, paragraph]) =>
      <section key={heading}><h3 className="font-semibold">{heading}</h3><p>{paragraph}</p></section>)}
    {page === 'privacy' && <p>{t('sales.retain')} · {data.days ? data.days.toLocaleString(lang)+' '+t('sales.days') : t('sales.unset')}</p>}
  </div>
}

export function Documents({data}: {data: Publication}) {
  const {t} = useCopy()
  return <div className="space-y-2 text-sm">
    <Version data={data}/>
    {policies.map(page=><details key={page}>
      <summary className="pay-link cursor-pointer py-2">{t('sales.'+page)}</summary>
      <Sections page={page} data={data}/>
    </details>)}
    <SellerInfo seller={data.seller}/>
  </div>
}

function Support({initial = ''}: {initial?: string}) {
  const {t} = useCopy()
  const [code,setCode] = useState(initial)
  const [confirmed,setConfirmed] = useState(false)
  const [busy,setBusy] = useState(false)
  const [message,setMessage] = useState('')
  const [result,setResult] = useState<SupportResult>()
  const claim = useRef('')
  const lock = useRef(false)
  async function check() {
    if (!confirmed || lock.current) return
    if (!validCode(code)) return setMessage('notFound')
    lock.current = true
    setBusy(true)
    setMessage('')
    setResult(undefined)
    try {
      claim.current ||= requestKey()
      const response = await checkPurchase(code, claim.current)
      setResult(response)
      claim.current = ''
    } catch (error) {
      setMessage((error as {response?:{status:number}}).response?.status === 404 ? 'notFound' : 'hold')
    } finally {
      lock.current = false
      setBusy(false)
      setConfirmed(false)
    }
  }
  return <form className="space-y-3 pay-no-print" onSubmit={e=>{e.preventDefault(); void check()}}>
    <h3 className="font-semibold">{t('sales.supportQuestion')}</h3>
    <p className="pay-muted text-sm">{t('sales.supportHint')}</p>
    <label className="block">{t('sales.lookup')}
      <input value={code} maxLength={32} readOnly={!!initial} disabled={busy} autoComplete="off"
        className="block w-full rounded-xl bg-transparent border p-3" onChange={e=>{
          setCode(e.target.value.trim().toLowerCase())
          setResult(undefined)
          setMessage('')
          setConfirmed(false)
          claim.current = ''
        }}/>
    </label>
    <label className="flex gap-2 items-center">
      <input type="checkbox" disabled={busy} checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>
      {t('sales.writeConfirm')}
    </label>
    <button type="submit" className="pay-btn pay-primary" disabled={!confirmed || busy}>{t(busy?'sales.wait':'sales.check')}</button>
    {message && <Problem message={'sales.'+message}/>}
    {result && <div role="status" className="pay-note">
      <p>{t('sales.'+(supportLabels[result.status] || 'hold'))}</p>
      {result.gateway && <p>{t('sales.supportResult')} · {t('sales.remote_'+result.gateway,{defaultValue:t('sales.unknownGateway')})}</p>}
      <Link className="pay-link" to={orderPath(result.order)}>{t('sales.viewOrder')}</Link>
    </div>}
  </form>
}

export function RecordInfo({order}: {order: OrderDetail}) {
  const {t, lang, date} = useCopy()
  const {receipt,consent} = order
  return <>
    {receipt && <div className="space-y-2 break-words">
      <strong>{t('sales.number')} · {receipt.number}</strong>
      {order.sandbox && <p>{t('sales.sandbox')}</p>}
      {receipt.draft && <p>{t('sales.draft')}</p>}
      {receipt.legacy && <p>{t('sales.legacy')}</p>}
      <SellerInfo seller={receipt.seller}/>
      <p>{t('sales.identity')} · {receipt.buyer?.account ?? t('sales.private')} {receipt.buyer?.email}</p>
      <p>{t('sales.value')} · {receipt.words[languageOf(lang)]}</p>
      <strong>{t('sales.notInvoice')}</strong>
    </div>}
    {consent && <details className="pay-no-print">
      <summary className="pay-link cursor-pointer">{t('sales.accepted')} {date(consent.at)} · {t('sales.linkLabel')}</summary>
      <Documents data={consent.publication}/>
    </details>}
    {!receipt && consent && <SellerInfo seller={consent.publication.seller}/>}
    {!receipt && order.consent === null && order.state === 'pending' && <p>{t('sales.legacyPending')}</p>}
    {order.support_status && <p role="status">{t('sales.'+supportLabels[order.support_status])}</p>}
    {order.amount > 0 && <details className="pay-no-print">
      <summary className="pay-link cursor-pointer">{t('sales.support')}</summary>
      <Support initial={order.code}/>
    </details>}
  </>
}

function usePublication() {
  return useQuery(['payments','publication'], getPublication, {retry:1, staleTime:15000})
}

export function LegalPage({page, guest=false}: {guest?:boolean; page: Policy | 'support'}) {
  const {data,isError,refetch} = usePublication()
  const {t} = useCopy()
  if (isError) return <Problem retry={refetch}/>
  if (!data) return <Wait/>
  return <article className="theme-card pay-panel space-y-4">
    <h2 className="text-xl font-bold">{t('sales.'+page)}</h2>
    <Version data={data}/>
    {page === 'support' ? (guest ? <>
      <p>{t('sales.supportHint')}</p>
      <Link className="pay-link" to="/login">{t('sales.login')}</Link>
    </> : <Support/>) : <Sections page={page} data={data}/>}
  </article>
}

export function SalesFooter() {
  const {data} = usePublication()
  const {t} = useCopy()
  return <footer className="theme-card pay-panel pay-no-print space-y-3">
    <nav className="flex flex-wrap gap-4">{[...policies,'support'].map(page=>
      <Link className="pay-link" key={page} to={paymentsPath+'/'+page}>{t('sales.'+page)}</Link>)}</nav>
    {data && <SellerInfo seller={data.seller}/>}
  </footer>
}

export function PublicPolicies() {
  const {t} = useCopy()
  return <main className="pay-page mx-auto max-w-3xl space-y-4 px-3 py-6">
    <Link className="pay-link" to="/login">{t('sales.login')}</Link>
    <Routes>
      {policies.map(page=><Route key={page} path={'/payments/'+page} element={<LegalPage guest page={page}/>}/>)}
      <Route path="/payments/support" element={<LegalPage guest page="support"/>}/>
    </Routes>
    <SalesFooter/>
  </main>
}
