import { useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { ProductPreview } from '../../components/ShopPreview'
import { shopCopy, shopImage, type ProductData } from '../../services/api'
import { previewImage, read, write } from './api'
import { shopRequestKey } from './logic'
import { button, field, primary, useAdminWrite } from './ui'

type Locale = 'vi' | 'en'
type Template = {
  code: string; kind: string; slot: string | null; effects: Record<string, number>
  min_level: number; min_study_days: number
}
export type CatalogEntry = ProductData & {
  item_id: string; item_type: string; version: number; status: string; owners: number
  builtin: boolean; blocked: 'builtin' | 'owned' | 'transactions' | null; effective_price: number
}
export type CatalogLimits = { min_price: number; max_price: number; templates: Template[] }
type Props = { userId: number; limits: CatalogLimits; done: () => void }
type Copy = NonNullable<ProductData['translations']>
export const productKinds = ['background', 'food', 'outfit', 'buff']
export const states = ['draft', 'selling', 'archived']

export function Details({ copy }: { copy?: Copy }) {
  const { t } = useTranslation('adminAi')
  return <div className="grid gap-3 md:grid-cols-2">
    {(['vi', 'en'] as const).map(lang => <fieldset key={lang} className="min-w-0 space-y-2">
      <legend className="font-semibold">{t('catalog.' + lang)}</legend>
      <label>{t('catalog.name')}<input className={field} required maxLength={80} name={lang} defaultValue={copy?.[lang].name} /></label>
      <label>{t('catalog.description')}<textarea className={field} required maxLength={500} rows={3}
        name={lang + 'Description'} defaultValue={copy?.[lang].description} /></label>
    </fieldset>)}
  </div>
}

export function translations(data: FormData): Copy {
  function copy(lang: string) {
    return { name: String(data.get(lang) || '').trim(), description: String(data.get(lang + 'Description') || '').trim() }
  }
  return { vi: copy('vi'), en: copy('en') }
}

function TemplateDetails({ template }: { template?: Template }) {
  const { t } = useTranslation('adminAi')
  if (!template) return null
  return <div className="space-y-1 text-sm">
    <p>{t('catalog.requirements', { level: template.min_level, days: template.min_study_days })}</p>
    {template.slot && template.kind === 'outfit' && <p>{t('catalog.slot')} {t('pets:shop.slots.' + template.slot)}</p>}
    {Object.entries(template.effects).map(([key, amount]) => amount > 0 &&
      <p key={key}>{t('pets:shop.effects.' + key, { amount })}</p>)}
  </div>
}

function Review({ copy, image, price, pet, template }: {
  copy: Copy; image?: string; price: number; pet: boolean; template?: Template
}) {
  const { t, i18n } = useTranslation('adminAi')
  const [locale, setLocale] = useState<Locale>(i18n.language.startsWith('vi') ? 'vi' : 'en')
  const [dark, setDark] = useState(false)
  return <section className="min-w-0 space-y-3">
    <h3 className="font-semibold">{t('catalog.preview')}</h3>
    <div className="flex flex-wrap gap-2">
      {(['vi','en'] as const).map(lang => <button key={lang} type="button" className={button}
        aria-pressed={locale === lang} onClick={() => setLocale(lang)}>{t('catalog.' + lang)}</button>)}
      {!pet && <button type="button" className={button} aria-pressed={dark} onClick={() => setDark(!dark)}>
        {t(dark ? 'themeShop.dark' : 'themeShop.light', { ns: 'common' })}</button>}
    </div>
    <article className="theme-card max-w-sm overflow-hidden rounded-xl border border-[color:var(--border)]" lang={locale}>
      <ProductPreview image={image} copy={copy[locale]} dark={dark} pet={pet} price={price} locale={locale} />
      <div className="px-4 pb-3"><TemplateDetails template={template} /></div>
    </article>
  </section>
}

function asBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

type Preview = { key: string; image: string; digest: string; file: File; fields: string }
export function ShopEditor({ userId, limits, done }: Props) {
  const { t } = useTranslation('adminAi')
  const { busy, run, feedback } = useAdminWrite(userId)
  const [kind, setKind] = useState('background')
  const [template, setTemplate] = useState('')
  const [preview, setPreview] = useState<Preview>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const blueprints = limits.templates.filter(entry => entry.kind === kind)
  const pet = kind !== 'background'
  const minimum = pet ? Math.max(limits.min_price, 1) : limits.min_price

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const file = data.get('image')
    const reason = String(data.get('reason')).trim()
    const body = {
      item_type: kind, item_id: String(data.get('code')), template: template || null,
      translations: translations(data), price: Number(data.get('price')), display_order: Number(data.get('position')),
      status: String(data.get('status')), reason, confirm: true,
    }
    setError('')
    if (!reason || !Object.values(body.translations).every(text => text.name && text.description))
      return setError('invalidForm')
    if (!(file instanceof File) || !file.size || file.size > 5 * 1024 * 1024) return setError('failures.shop_file_large')
    const fingerprint = JSON.stringify(body)
    if (preview?.fields !== fingerprint) {
      setLoading(true)
      try {
        const result = await previewImage(file)
        setPreview({ ...result, key: shopRequestKey(), file, fields: fingerprint })
      } catch (e) {
        const code = (e as { response?: { data?: { detail?: string } } }).response?.data?.detail
        setError('failures.' + (typeof code === 'string' ? code : 'shop_invalid_image'))
      } finally { setLoading(false) }
      return
    }
    const confirm = [t('catalog.create'), body.item_id, body.translations.vi.name, body.translations.en.name,
      body.template && t('pets:shop.items.' + body.template + '.name'),
      t('catalog.' + body.status), t('gold.amount', { price: body.price }), reason].filter(Boolean).join('\n')
    await run(async () => {
      const image = await asBase64(preview.file)
      await write('post', '/shop/items', { ...body, request_key: preview.key, digest: preview.digest, image })
    }, confirm, done)
  }
  const display = preview && JSON.parse(preview.fields)
  return <form className="space-y-4 rounded-xl border border-[color:var(--border)] p-4" onSubmit={submit}
    onChange={() => { setPreview(undefined); setError('') }}>
    <h3 className="font-semibold">{t('catalog.create')}</h3>
    <p>{t('catalog.draftNote')}</p>
    <fieldset disabled={busy || loading} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <label>{t('catalog.code')}<input className={field} required name="code" pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={40} />
          <span className="text-xs text-[color:var(--text-muted)]">{t('catalog.codeHelp')}</span></label>
        <label>{t('gold.type')}<select className={field} value={kind} onChange={event => {
          setKind(event.target.value); setTemplate('')
        }}>
          {productKinds.map(type => <option value={type} key={type}>{t('catalog.' + type)}</option>)}
        </select></label>
        {pet && <label>{t('catalog.template')}<select className={field} value={template} required onChange={event => setTemplate(event.target.value)}>
          <option value="">{t('catalog.select')}</option>
          {blueprints.map(entry => <option key={entry.code} value={entry.code}>{t('pets:shop.items.' + entry.code + '.name')}</option>)}
        </select></label>}
        {pet && <p className="self-end text-sm">{t('catalog.templateHelp')}</p>}
        {pet && <TemplateDetails template={blueprints.find(entry => entry.code === template)} />}
      </div>
      <Details />
      <div className="grid gap-3 sm:grid-cols-2">
        <label>{t('gold.price')}<input className={field} name="price" type="number" min={minimum} max={limits.max_price} required step="1" /></label>
        <label>{t('gold.order')}<input className={field} name="position" type="number" min={0} max={2147483647} required defaultValue={0} /></label>
        <label>{t('gold.state')}<select className={field} name="status" defaultValue="draft">
          {states.map(state => <option value={state} key={state}>{t('catalog.' + state)}</option>)}
        </select></label>
        <label>{t('catalog.upload')}<input type="file" className={field} name="image" accept="image/jpeg,image/png,image/webp" required/>
          <span className="text-xs">{t('catalog.fileHint')}</span></label>
      </div>
      <label>{t('reason')}<textarea name="reason" className={field} maxLength={500} required /></label>
      {preview && <Review copy={display.translations} image={'data:image/webp;base64,' + preview.image} price={display.price}
        pet={pet} template={blueprints.find(entry => entry.code === template)} />}
    </fieldset>
    {error && <p role="alert">{t(error, { defaultValue: t('invalidForm') })}</p>}
    <div className="flex flex-wrap gap-2">
      <button type="submit" className={primary} disabled={busy || loading}>{t(preview ? 'gold.review' : 'catalog.preview')}</button>
      <button type="button" className={button} disabled={busy || loading} onClick={done}>{t('cancel')}</button>
    </div>
    {feedback}
  </form>
}

export function Lifecycle({ item, userId, limits, done }: Props & { item: CatalogEntry }) {
  const { t, i18n } = useTranslation('adminAi')
  const { busy, run, feedback } = useAdminWrite(userId)
  const [operationKey] = useState(shopRequestKey)
  const [typed, setTyped] = useState('')
  const [why, setWhy] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [draft, setDraft] = useState('')
  const [failed, setFailed] = useState(false)
  const path = '/shop/' + item.item_type + '/' + item.item_id
  useEffect(() => {
    if (item.status !== 'draft') return
    let live = true
    void read<{ image: string }>(path + '/preview').then(data => {
      if (live) setDraft('data:image/webp;base64,' + data.image)
    }, () => { if (live) setFailed(true) })
    return () => { live = false }
  }, [item.status, path])
  const action = item.status === 'draft' ? 'publish' : item.status === 'archived' ? 'restore' : 'archive'
  const name = shopCopy(item, i18n.language)?.name || item.item_id
  const reason = why.trim()
  const source = item.status === 'draft' ? draft : shopImage(item.image_key)
  async function act(operation: string) {
    const body = { confirm: true, request_key: operationKey, version: item.version,
      reason, owners: item.owners, operation, typed_code: operation === 'delete' ? typed : undefined }
    const prompt = [t('catalog.' + operation), name, item.item_id, t('catalog.impact', { count: item.owners }),
      t('catalog.' + operation + 'Impact'), reason].join('\n')
    await run(() => write('post', path + '/transition', body), prompt, done)
  }
  return <section className="grid gap-4 whitespace-normal lg:grid-cols-2">
    <div className="min-w-0">
      {item.translations && <Review copy={item.translations} price={item.effective_price} image={source}
        pet={item.item_type !== 'background'} template={limits.templates.find(row => row.code === item.template)} />}
      {source && <img hidden src={source} alt="" onLoad={() => setLoaded(true)} onError={() => setFailed(true)} />}
      {failed && <p role="alert">{t('failures.shop_image_missing')}</p>}
    </div>
    <div className="min-w-0 space-y-3">
      <p>{t('catalog.impact', { count: item.owners })}</p>
      <label>{t('reason')}<textarea required className={field} value={why} maxLength={500} onChange={event => setWhy(event.target.value)} /></label>
      {item.item_id !== 'classic' && <button className={primary}
        disabled={busy || !reason || (!item.builtin && action !== 'archive' && !loaded)} onClick={() => void act(action)}>
        {t('catalog.' + action)}</button>}
      <div className="space-y-2 border-t border-[color:var(--border)] pt-3">
        {item.blocked ? <p>{t('catalog.' + item.blocked)}</p>
          : <label>{t('catalog.typeCode', { code: item.item_id })}<input value={typed} className={field}
              autoComplete="off" onChange={event => setTyped(event.target.value)} /></label>}
        {!item.blocked && <p className="text-sm">{t('catalog.historyNote')}</p>}
        <button type="button" className={button + ' text-[color:var(--danger)]'} onClick={() => void act('delete')}
          disabled={busy || !!item.blocked || !reason || typed !== item.item_id}>{t('catalog.delete')}</button>
      </div>
      {feedback}
    </div>
  </section>
}
