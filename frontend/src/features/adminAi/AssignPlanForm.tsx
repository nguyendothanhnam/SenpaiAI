import { planLabel } from '../aiPackageLabels'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Clock3, ListChecks, SlidersHorizontal } from 'lucide-react'
import { limits, write, type Account, type Override, type Plan } from './api'
import { localInput, parseLocalTime, positiveInteger } from './logic'
import { Table, dateTime, field, primary, useAdminWrite } from './ui'

type Action = 'assign' | 'override' | 'remove' | 'lock'
export function AssignPlanForm({ account, overrides, options, timezone, userId }: {
  account: Account; overrides: Override[]; options: Plan[]; timezone: string; userId: number
}) {
  const { t, i18n } = useTranslation('adminAi')
  const { busy, run, feedback } = useAdminWrite(userId)
  const [action, setAction] = useState<Action>('assign')
  const [invalid, setInvalid] = useState(false)
  const path = `/users/${account.id}`
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const string = (name: string) => String(fields.get(name) ?? '').trim()
    const reason = string('reason')
    const starts = parseLocalTime(string('starts'), timezone)
    const ends = parseLocalTime(string('ends'), timezone)
    const expiry = parseLocalTime(string('expiry'), timezone)
    const pinned = positiveInteger(string('pinned'))
    const amount = positiveInteger(string('value'))
    const kind = string('limit')
    const invalid = !reason || [starts, ends, expiry, pinned, amount].includes(undefined)
      || (starts && ends && starts >= ends) || (action === 'override' && amount === null)
    setInvalid(Boolean(invalid))
    if (invalid) return
    const body = { confirm: true, reason }
    const request = () => {
      if (action === 'assign') return write('post', '/package-assignments', {
        ...body, user_ids: [account.id], package_code: string('package'), pinned_version: pinned, starts_at: starts, ends_at: ends,
      })
      if (action === 'override') return write('put', `${path}/ai-overrides/${kind}`, { ...body, value: amount, expires_at: expiry })
      if (action === 'remove') return write('post', `${path}/ai-overrides/${kind}/remove`, body)
      return write('put', `${path}/ai-lock`, { ...body, locked: !account.ai_locked })
    }
    const warning = action === 'lock' ? (account.ai_locked ? 'confirmUnlock' : 'confirmLock') : `confirmAction.${action}`
    const review: string[] = [t(warning, { user: account.username })]
    const option = (name: string) => {
      const select = event.currentTarget.elements.namedItem(name) as HTMLSelectElement
      return select.selectedOptions[0]?.text ?? ''
    }
    if (action === 'assign') {
      review.push(t('package') + ' · ' + option('package'))
      if (pinned !== null) review.push(t('userDetail.pin') + ' · ' + pinned)
      if (starts) review.push(t('starts') + ' · ' + dateTime(starts, i18n.language, timezone))
      if (ends) review.push(t('ends') + ' · ' + dateTime(ends, i18n.language, timezone))
    }
    if (action === 'override' || action === 'remove') review.push(t('limitType') + ' · ' + option('limit'))
    if (action === 'override') {
      review.push(t('value') + ' · ' + amount?.toLocaleString(i18n.language))
      if (expiry) review.push(t('expires') + ' · ' + dateTime(expiry, i18n.language, timezone))
    }
    review.push(t('reason') + ' · ' + reason)
    void run(request, review.join('\n'))
  }
  return <section className="admin-card user-assignment">
    <div className="user-form-heading">
      <h2 className="user-heading"><SlidersHorizontal size={18} aria-hidden/>{t('userDetail.edit')}</h2>
      {(action === 'assign' || action === 'override') && <span className="user-timezone">
        <Clock3 size={14} aria-hidden/>{t('appTimezone', { zone: timezone })}
      </span>}
    </div>
    <form onSubmit={submit} className="space-y-3">
      <fieldset disabled={busy} className="admin-filter user-form-grid">
        <label>{t('action')}<select className={field} value={action} onChange={event => { setAction(event.target.value as Action); setInvalid(false) }}>
          {(['assign','override','remove','lock'] as const).map(value => <option key={value} value={value}>{t(`actions.${value}`)}</option>)}
        </select></label>
        {action === 'assign' && <>
          <label>{t('package')}<select className={field} name="package" required defaultValue="">
            <option value="">{t('selectPackage')}</option>{options.filter(plan => plan.enabled && plan.active_version !== null).map(plan => <option key={plan.code} value={plan.code}>{planLabel(t, plan.code, plan.name)}</option>)}
          </select></label>
          <label className="user-pinned">{t('userDetail.pin')}<input className={field} name="pinned" placeholder={t('userDetail.auto')} title={t('pinnedVersion')} type="number" min={1} max={2147483647} /></label>
          <label>{t('starts')}<input className={field} name="starts" type="datetime-local" /></label>
          <label>{t('ends')}<input className={field} name="ends" type="datetime-local" /></label>
        </>}
        {(action === 'override' || action === 'remove') && <label>{t('limitType')}<select className={field} name="limit" key={action} required defaultValue="">
          <option value="">{t('selectLimit')}</option>
          {(action === 'remove' ? overrides.map(row => row.kind) : limits).map(kind => <option key={kind} value={kind}>{t(`limits.${kind}`)}</option>)}
        </select></label>}
        {action === 'override' && <><label>{t('value')}<input className={field} name="value" type="number" min={1} max={2147483647} required /></label>
          <label>{t('expires')}<input className={field} name="expiry" type="datetime-local" min={localInput(new Date().toISOString(), timezone)} /></label>
        </>}
        <label className="user-reason">{t('reason')}<textarea className={field} name="reason" required maxLength={500} rows={2} /></label>
      </fieldset>
      {invalid && <p role="alert">{t('invalidForm')}</p>}
      <button type="submit" disabled={busy} className={primary + ' user-review'} aria-haspopup="dialog">
        <ListChecks size={17} aria-hidden/>{t('userDetail.review')}
      </button>
      {feedback}
    </form>
    {!!overrides.length && <details className="user-overrides">
      <summary>{t('overrides')} · {overrides.length}</summary>
      <Table label={t('overrides')} columns={[t('limitType'), t('value'), t('expires'), t('reason')]}>
        {overrides.map(row => <tr key={row.kind}><td>{t(`limits.${row.kind}`)}</td><td>{row.value}</td>
        <td>{dateTime(row.expires_at, i18n.language, timezone)}</td><td className="max-w-xs break-words">{row.reason}</td></tr>)}
      </Table>
    </details>}
  </section>
}
