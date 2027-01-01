import { Boxes, Clock3, Coins, ShieldCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { planLabel } from '../aiPackageLabels'
import { AccountStatusBadge } from './AccountLifecycle'
import type { Account } from './api'
import { localInput, progress } from './logic'
import { dateTime } from './ui'

export function UsageProgress({ account, compact = false }: { account: Account; compact?: boolean }) {
  const { t, i18n } = useTranslation('adminAi')
  const { quota_month_tokens: used, monthly_limit: limit } = account
  const percentage = progress(used, limit)
  const format = (value: number) => value.toLocaleString(i18n.language)
  return <div className={compact ? 'user-quota' : 'min-w-28 space-y-1'}>
    <span>{compact && limit === null ? <>{format(used)}<small>{t('userDetail.unlimited')}</small></>
      : limit === null ? t('usedUnlimited', { used: format(used) }) : t('usedLimit', { used: format(used), limit: format(limit) })}</span>
    {percentage !== null && <progress aria-label={t('monthProgress')} className="block h-2 w-full accent-[color:var(--primary)]" max={100} value={percentage} />}
  </div>
}

export function UserProfileHeader({ account, timezone }: { account: Account; timezone: string }) {
  const { t, i18n } = useTranslation('adminAi')
  const name = account.username || t('deletedUser', { id: account.id })
  const last = account.last_login_at
  const login = last && Number.isFinite(Date.parse(last)) ? localInput(last, timezone) : null
  const role = t('roles.' + account.role)
  return <section className="admin-card user-profile" aria-label={t('account')}>
    <div className="user-identity">
      <div className="user-initial" aria-hidden>{Array.from(name)[0]?.toLocaleUpperCase(i18n.language)}</div>
      <div className="min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-bold tracking-tight sm:text-xl">{name}</h2>
          <AccountStatusBadge account={account}/>
        </div>
        <p className="user-email">{account.email}</p>
        <div className="user-metadata">
          <span><ShieldCheck size={14} aria-hidden/>{role}</span>
          {account.status !== 'deleted' && <span data-locked={account.ai_locked}>
            {t('aiStatus')} · {t(account.ai_locked ? 'locked' : 'unlocked')}
          </span>}
        </div>
        {account.must_change && <p className="text-xs text-[color:var(--ink)]">{t('temporaryPending')}</p>}
      </div>
    </div>
    <dl className="user-metrics">
      <div>
        <dt><Boxes size={16} aria-hidden/>{t('userDetail.currentPlan')}</dt>
        <dd><span>{account.package.code ? planLabel(t, account.package.code, account.package.name) : '—'}</span>
          {account.version !== null && <small>{t('version', { number: account.version })}</small>}
        </dd>
      </div>
      <div>
        <dt title={t('tokensMonth')}><Coins size={16} aria-hidden/>{t('userDetail.tokens')}</dt>
        <dd><UsageProgress account={account} compact/></dd>
      </div>
      <div>
        <dt><Clock3 size={16} aria-hidden/>{t('userDetail.login')}</dt>
        <dd>{login && last ? <time dateTime={last} title={timezone}>
          <span>{login.slice(11,16)}</span>
          <small>{new Intl.DateTimeFormat(i18n.language, {
            day: '2-digit', month: '2-digit', year: 'numeric', timeZone: timezone,
          }).format(new Date(last))}</small>
        </time> : t('userDetail.never')}</dd>
      </div>
    </dl>
    {account.status === 'locked' && <div className="user-lock-details">
      <div>
        <p>{t('lockOwner')} · {account.locked_by}</p>
        <p>{t('lockDate')} · {dateTime(account.locked_at, i18n.language, timezone)}</p>
        <p>{t('lockUntil')} · {dateTime(account.locked_until, i18n.language, timezone)} · {timezone}</p>
      </div>
      <div>
        <p><strong>{t('reason')}</strong> · {account.lock_reason || '—'}</p>
        <p className="text-xs">{t(account.lock_public ? 'accountPublic' : 'accountHidden')}</p>
      </div>
    </div>}
  </section>
}
