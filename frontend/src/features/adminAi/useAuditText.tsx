import { planLabel } from '../aiPackageLabels'
import { shopCopy } from '../../services/api'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { dateTime } from './ui'
import { root, type Audit, type AuditPerson } from './api'

export function useAuditText() {
  const { t, i18n } = useTranslation('adminAi')
  const { t: common } = useTranslation('common')
  const number = new Intl.NumberFormat(i18n.language)
  return function describe(row: Audit, timezone?: string) {
    const data = { ...row.before, ...row.after }
    const link = 'font-semibold text-[color:var(--ink)] underline underline-offset-2'
    function personName(user: AuditPerson | null | undefined): string {
      if (!user) return t('history.system')
      if (user.deleted) return t('history.deleted', { id: user.id })
      return user.username || user.email || String(user.id)
    }
    function person(user: AuditPerson | null | undefined) {
      if (!user || user.deleted) return personName(user)
      return <Link className={link} to={root + '/users/' + user.id}>{personName(user)}{user.email && user.username && <> ({user.email})</>}</Link>
    }
    const code = row.package_code
    const packageLabel = code ? planLabel(t, code, row.package_name) : ''
    const product = row.kind === 'shop' && (
      data.operation === 'delete'
        ? shopCopy(row.before || {}, i18n.language)?.name || String(data.item_id)
        : shopCopy(row.after || row.before || {}, i18n.language)?.name
          || common(String(data.name_key), { defaultValue: String(data.item_id) })
    )
    function targetName(): string {
      if (row.kind === 'order') return t('history.order', {code:data.order || data.code})
      if (product) return product
      if (row.kind === 'settings') return [t('settings'), packageLabel].filter(Boolean).join(' · ')
      if (row.target) return [personName(row.target), packageLabel].filter(Boolean).join(' · ')
      if (packageLabel) return packageLabel
      if (row.kind === 'user') return t('history.deletedUnknown')
      return t('history.groups.' + (row.kind || 'system'))
    }
    function target() {
      const plan = code && <Link className={link} to={root + '/packages/' + encodeURIComponent(code)}>{packageLabel}</Link>
      if (row.kind === 'order') return <>{t('history.order', { code: data.order || data.code })}
        {row.target && <> ({person(row.target)})</>}</>
      if (row.kind === 'shop' && data.operation === 'delete') return product
      if (row.kind === 'shop') return <Link className={link} to={root + '/shop?item=' + encodeURIComponent(String(data.item_id))}>
        {product}</Link>
      if (row.kind === 'settings') return <><Link className={link} to={root + '/settings'}>{t('settings')}</Link> {plan}</>
      if (row.target) return <>{person(row.target)} {plan && <>({plan})</>}</>
      if (plan) return plan
      return targetName()
    }
    function label(key: string): string {
      if (key === 'translations') return ''
      if (key === 'status' && row.kind === 'shop') return t('catalog.status')
      if (key === 'configuration' || key === 'offer') return ''
      if (key === 'state' && row.action === 'ai_refund_timeout') return t('history.fields.refundStatus')
      if (key === 'state' && row.action.startsWith('ai_subscription_')) return t('history.fields.status')
      if (key === 'state' && row.kind === 'order') return t('history.fields.orderState')
      if (key === 'status' && row.action.startsWith('ai_refund')) return t('history.fields.refundStatus')
      if (key === 'code' && row.kind === 'order') return t('history.fields.order')
      return t('history.fields.' + key, { defaultValue: t('features.' + key, { defaultValue: t('history.other') }) })
    }
    function value(input: unknown, key: string): string {
      if (input == null || input === '') return t('history.none')
      if (typeof input === 'boolean') return t(input ? 'history.yes' : 'history.no')
      if (typeof input === 'number') return number.format(input)
      if (Array.isArray(input)) return input.map(entry => label(String(entry))).join(', ') || t('history.none')
      const text = String(input)
      if (text === '[redacted]') return t('history.hidden')
      if (/^\d{4}-\d\d-\d\dT/.test(text) && Number.isFinite(Date.parse(text))) return dateTime(text, i18n.language, timezone || 'UTC')
      if (key === 'package_code' && text === row.package_code) return planLabel(t, text, row.package_name)
      if (key === 'kind') return label(text)
      if (key === 'item_id') return common(String(data.name_key), { defaultValue: text })
      if (key === 'code' && row.kind === 'package') return planLabel(t, text, row.package_name)
      if (key === 'template') return t('pets:shop.items.' + text + '.name', { defaultValue: t('history.other') })
      if (key === 'operation') return t('catalog.' + text, { defaultValue: t('catalog.unknown') })
      if (key === 'status' && row.kind === 'shop') return t('catalog.' + text, { defaultValue: t('history.unknown') })
      if (['item_type', 'product_type'].includes(key) && ['food','outfit','buff'].includes(text)) return t('catalog.' + text)
      if (key === 'mode') return t('modes.' + text, { defaultValue: t('history.unknown') })
      if (['state','status','role','source','term_unit','on_quota_exhausted','on_request_too_large','item_type'].includes(key))
        return t('history.values.' + text, { defaultValue: t('history.unknown') })
      return text
    }
    const reason = typeof row.after?.reason === 'string' ? row.after.reason : ''
    const reasonText = /^[a-z_]+$/.test(reason)
      ? t('history.reasons.' + reason, { defaultValue: value(reason, 'reason') })
      : value(reason, 'reason')
    const verb = row.kind === 'shop' && data.operation
      ? t('catalog.past.' + data.operation)
      : row.action === 'account_ai_lock_changed'
      ? t(row.after?.ai_locked ? 'history.lockAI' : 'history.unlockAI')
      : t('history.verbs.' + row.action, { defaultValue: t('history.unknown') })
    return { data, person, personName, target, targetName, label, value, reason, reasonText, verb,
      operation: String(data.operation_id || row.id) }
  }
}
