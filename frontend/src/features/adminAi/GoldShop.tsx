import { Fragment, useRef, useState, type FormEvent } from 'react'
import { useQuery } from 'react-query'
import { useTranslation } from 'react-i18next'
import { CheckCircle, ChevronRight, History, Image, Lock, Pencil, Power } from 'lucide-react'
import { read, write, type Page } from './api'
import { largePriceChange, localInput, parseLocalTime, shopNumber, shopRequestKey } from './logic'
import { button, dateTime, field, primary, Pager, Panel, queryOptions, State, Table, useAdminWrite } from './ui'
import { themes, themeBackgrounds } from '../../themes/themes'

type Terms = {
  price: number; for_sale: boolean; display_order: number; version: number; effective_price: number
  sale_price: number | null; sale_start: string | null; sale_end: string | null
}
type Item = Terms & {
  item_id: string; item_type: string; name_key: string; description_key: string
  owners: number; revenue: number; updated_by: number | null; updated_at: string | null
}
type Inventory = { items: Item[]; min_price: number; max_price: number; timezone: string; as_of: string }
type Change = {
  id: number; created_at: string; actor_id: number | null; reason: string
  before: Terms; after: Terms
}
type Context = { item: Item; userId: number; timezone: string }

function sku(item: Item) {
  return item.item_type + '/' + item.item_id
}

function useLabels() {
  const { t, i18n } = useTranslation('adminAi')
  const { t: common } = useTranslation('common')
  const num = (value: number) => value.toLocaleString(i18n.language)
  return {
    t, num,
    when: (value: string | null, timezone: string) => dateTime(value, i18n.language, timezone),
    title: (item: Item) => common(item.name_key, { defaultValue: item.item_id }),
    kind: (item: Item) => item.item_type === 'theme' ? common('themeShop.themes')
      : item.item_type === 'background' ? common('themeShop.backgrounds') : item.item_type,
  }
}

function Preview({ item }: {item: Item}) {
  const picture = item.item_type === 'theme' ? themes[item.item_id]?.background.light
    : themeBackgrounds.find(bg => bg.id === item.item_id)?.image
  const cls = 'h-14 w-20 shrink-0 rounded-lg border border-[color:var(--border)] object-cover'
  if (!picture) return <div className={cls + ' grid place-items-center'}><Image aria-hidden size={18}/></div>
  return <img loading="lazy" alt="" className={cls} src={picture} />
}

function HistoryList({ item, userId, timezone }: Context) {
  const [page, setPage] = useState(0)
  const { t, num, when } = useLabels()
  const query = useQuery(['admin-ai', userId, 'shop-history', sku(item), page],
    () => read<Page<Change>>('/shop/' + sku(item) + '/history', {limit: 10, offset: 10 * page}), queryOptions)
  const terms = (value: Terms) => <div className="space-y-1">
    <strong>{t('gold.amount', { price:num(value.price) })}</strong>
    <p>{t(value.for_sale ? 'gold.enabled' : 'gold.disabled')} · {t('gold.order')} {value.display_order}</p>
    {value.sale_price !== null && <p>{t('gold.offer')} · {num(value.sale_price)} ·
      {when(value.sale_start, timezone)} – {when(value.sale_end, timezone)}</p>}
  </div>
  return <div className="space-y-3">
    <h3 className="font-bold">{t('gold.history')} · {timezone}</h3>
    <State query={query} empty={query.data?.items.length === 0} />
    <ol className="space-y-3">
      {query.data?.items.map(change => <li className="rounded-xl border border-[color:var(--border)] p-3" key={change.id}>
        <div className="flex flex-wrap justify-between gap-2">
          <span>{when(change.created_at, timezone)} · {t('actor')} #{change.actor_id ?? '—'}</span>
          <span className="break-words">{change.reason}</span>
        </div>
        <div className="mt-2 grid grid-cols-[1fr_auto_1fr] items-center gap-3 text-sm">
          {terms(change.before)}<ChevronRight aria-hidden size={16}/>{terms(change.after)}
        </div>
      </li>)}
    </ol>
    <Pager page={page} next={query.data?.has_more} onPage={setPage}/>
  </div>
}

function EditRow({ item, userId, timezone, limits, done }: Context & { limits: Inventory; done: () => void }) {
  const { t, title, num, when } = useLabels()
  const { busy, run, feedback } = useAdminWrite(userId)
  const fixed = item.item_type === 'theme' && item.item_id === 'classic'
  const [price, setPrice] = useState(String(item.price))
  const [enabled, setEnabled] = useState(item.for_sale)
  const [discount, setDiscount] = useState(String(item.sale_price ?? ''))
  const [offer, setOffer] = useState(!!item.sale_end && Date.parse(item.sale_end) > Date.parse(limits.as_of))
  const [error, setError] = useState('')
  // A background refresh must never apply an old draft to a newer catalog version.
  const [openedVersion] = useState(item.version)
  const [conflict, setConflict] = useState(false)
  const changed = conflict || openedVersion !== item.version
  const retry = useRef({ key:'', value:'' })
  const priceValue = shopNumber(price, fixed ? 0 : limits.min_price, limits.max_price)
  const promo = shopNumber(discount, limits.min_price, limits.max_price)
  const drastic = priceValue !== undefined && largePriceChange(item.price, priceValue)
    || offer && promo !== undefined && priceValue !== undefined && largePriceChange(priceValue, promo)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const pick = (key: string) => String(data.get(key) || '').trim()
    const position = shopNumber(pick('position'), 0, 2_147_483_647)
    const reason = pick('reason')
    const start = offer ? parseLocalTime(pick('start'), timezone) : null
    const end = offer ? parseLocalTime(pick('end'), timezone) : null
    if (priceValue === undefined || position === undefined || !reason) return setError('invalidForm')
    if (offer && (!start || !end || Date.parse(start) >= Date.parse(end)
        || promo === undefined || promo >= priceValue)) return setError('gold.invalidOffer')
    const body = { version:item.version, price:priceValue, display_order:position, for_sale:enabled,
      sale_price:offer ? promo : null, sale_start:start, sale_end:end, confirm:true, reason }
    const fingerprint = JSON.stringify(body)
    if (retry.current.value !== fingerprint) retry.current = {key:shopRequestKey(),value:fingerprint}
    const lines = [
      title(item) + ' · ' + sku(item),
      t('gold.confirmPrice', { from:num(item.price), to:num(priceValue) }),
      t(enabled ? 'gold.enabled' : 'gold.disabled') + ' · ' + t('gold.order') + ' ' + position,
      offer && t('gold.offerWindow',{ price:num(promo!), start:when(start!,timezone), end:when(end!,timezone) }),
      !offer && item.sale_price !== null && t('gold.removeSale'),
      drastic && t('gold.warning'), t('gold.effect'), t('reason') + ' · ' + reason,
    ]
    setError('')
    await run(() => write('put','/shop/' + sku(item),{...body,request_key:retry.current.key})
      .catch(e => {
        if (e.response?.data?.detail === 'shop_stale') setConflict(true)
        throw e
      }), lines.filter(Boolean).join('\n'), done)
  }
  return <form onSubmit={submit} className="space-y-4 whitespace-normal">
    <fieldset disabled={busy || changed} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <label>{t('gold.price')}<input className={field} type="number" step="1" required
        readOnly={fixed} min={fixed ? 0 : limits.min_price} max={limits.max_price}
        value={price} onChange={event=>setPrice(event.target.value)}/></label>
      <label>{t('gold.order')}<input className={field} type="number" name="position" min={0} step={1}
        defaultValue={item.display_order} max={2147483647} required /></label>
      <label className="flex min-h-11 items-center gap-2"><input className="h-5 w-5" type="checkbox" checked={enabled}
        disabled={fixed} onChange={e=>setEnabled(e.target.checked)} />{t('gold.enabled')}</label>
      {fixed ? <p>{t('gold.default')}</p> : <label className="flex min-h-11 items-center gap-2">
        <input type="checkbox" className="h-5 w-5" checked={offer} onChange={e=>setOffer(e.target.checked)} />{t('gold.offer')}
      </label>}
      {offer && <>
        <label>{t('gold.salePrice')}<input type="number" className={field} required step="1" min={limits.min_price}
          max={(priceValue ?? 0)-1} value={discount} onChange={e=>setDiscount(e.target.value)}/></label>
        <label>{t('gold.starts')}<input className={field} type="datetime-local" name="start" required
          defaultValue={item.sale_start ? localInput(item.sale_start, timezone) : ''}/></label>
        <label>{t('gold.ends')}<input className={field} type="datetime-local" name="end" required
          defaultValue={item.sale_end ? localInput(item.sale_end, timezone) : ''}/></label>
        <p>{t('gold.zone',{timezone})}</p>
      </>}
      <label className="sm:col-span-2">{t('reason')}<textarea name="reason" className={field} required maxLength={500} rows={2}/></label>
    </fieldset>
    {drastic && <p role="alert" className="font-bold text-[color:var(--primary)]">{t('gold.warning')}</p>}
    {openedVersion !== item.version && <p role="alert">{t('failures.shop_stale')}</p>}
    {error && <p role="alert">{t(error)}</p>}
    <div className="flex flex-wrap items-center gap-3">
      <button className={primary} disabled={busy || changed}>{t('gold.review')}</button>
      <button type="button" className={button} disabled={busy} onClick={done}>{t('cancel')}</button>
      {feedback}
    </div>
  </form>
}

function ItemRow({ item, userId, timezone, limits }: Context & { limits: Inventory }) {
  const [mode, setMode] = useState<'edit' | 'history'>()
  const {t,num,when,title,kind} = useLabels()
  const close = () => setMode(undefined)
  const active = item.price !== item.effective_price
  return <Fragment>
    <tr>
      <td><div className="flex items-center gap-3">
        <Preview item={item}/>
        <div className="max-w-52 whitespace-normal break-words">
          <strong>{title(item)}</strong>
          <p className="text-sm">{kind(item)} · {item.item_id}</p>
          {item.item_type === 'theme' && item.item_id === 'classic' && <span className="inline-flex items-center gap-1">
            <Lock aria-hidden size={13}/>{t('gold.default')}</span>}
        </div>
      </div></td>
      <td>{active && <s className="block text-[color:var(--text-muted)]">{num(item.price)}</s>}
        <strong className="tabular-nums">{num(item.effective_price)}</strong>
        {item.sale_end && <p className="max-w-44 whitespace-normal text-xs">
          {t(active ? 'gold.ends' : Date.parse(item.sale_end) <= Date.parse(limits.as_of) ? 'gold.ended' : 'gold.starts')}
          {' '}{when(active || Date.parse(item.sale_end) <= Date.parse(limits.as_of) ? item.sale_end : item.sale_start,timezone)}
        </p>}
      </td>
      <td><span className="inline-flex items-center gap-1">{item.for_sale ? <CheckCircle size={16} aria-hidden/> :
        <Power size={16} aria-hidden/>}{t(item.for_sale ? 'gold.enabled':'gold.disabled')}</span></td>
      <td>{item.display_order}</td><td>{num(item.owners)}</td><td>{num(item.revenue)}</td>
      <td><div className="flex flex-wrap gap-2">
        <button type="button" className={button} aria-expanded={mode==='edit'} onClick={()=>setMode(mode==='edit' ? undefined:'edit')}>
          <Pencil size={15} aria-hidden className="mr-2"/>{t('gold.edit')}</button>
        <button type="button" className={button} aria-expanded={mode==='history'} onClick={()=>setMode(mode==='history' ? undefined:'history')}>
          <History size={15} aria-hidden className="mr-2"/>{t('gold.history')}</button>
      </div></td>
    </tr>
    {mode && <tr><td colSpan={7}>
      <div className="sticky left-0 w-[min(76vw,62rem)] max-w-[calc(100vw-5rem)] space-y-3 rounded-xl bg-[color:var(--bg)] p-4 text-[color:var(--text)]">
        <strong>{title(item)}</strong>
        {mode === 'edit' ? <EditRow userId={userId} timezone={timezone} item={item} limits={limits} done={close}/> :
          <HistoryList userId={userId} timezone={timezone} item={item}/>}
      </div>
    </td></tr>}
  </Fragment>
}

export default function GoldShop({userId,timezone}: {userId:number;timezone:string}) {
  const {t, num, title} = useLabels()
  const [search,setSearch] = useState('')
  const [type,setType] = useState('')
  const query = useQuery(['admin-ai',userId,'shop'],()=>read<Inventory>('/shop'),
    {...queryOptions, refetchInterval:30_000,refetchOnMount:'always'})
  const data = query.data
  const filtered = data?.items.filter(row=>(!type || row.item_type===type)
    && (title(row)+' '+row.item_id).toLowerCase().includes(search.trim().toLowerCase())) ?? []
  return <Panel title={t('shop')}>
    <p>{t('gold.help')}</p>
    <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_15rem_auto]">
      <label>{t('gold.search')}<input className={field} type="search" value={search} onChange={e=>setSearch(e.target.value)}/></label>
      <label>{t('gold.type')}<select value={type} className={field} onChange={e=>setType(e.target.value)}>
        <option value="">{t('all')}</option><option value="theme">{t('themeShop.themes',{ns:'common'})}</option>
        <option value="background">{t('themeShop.backgrounds',{ns:'common'})}</option>
      </select></label>
      <button type="button" className={button} disabled={query.isFetching} onClick={()=>void query.refetch()}>{t('gold.refresh')}</button>
    </div>
    {data && <p className="text-sm">{t('gold.limits', { min:num(data.min_price), max:num(data.max_price) })}</p>}
    <State query={query} empty={!filtered.length}/>
    {data && !query.isError && filtered.length>0 && <Table label={t('shop')} columns={['item','price','state','order','owners','revenue','actions'].map(key=>t('gold.'+key))}>
      {filtered.map(item=><ItemRow key={sku(item)} userId={userId} timezone={timezone} item={item} limits={data}/>)}
    </Table>}
  </Panel>
}
