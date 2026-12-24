import { LogOut, Moon, ShieldCheck, Sun } from 'lucide-react'
import { useQuery } from 'react-query'
import { useTranslation } from 'react-i18next'
import { Link, Navigate, NavLink, Route, Routes, useParams } from 'react-router-dom'
import LanguageSwitcher from '../../components/LanguageSwitcher'
import { useTheme } from '../../themes/ThemeProvider'
import { read, root, type Operations } from './api'
import Overview from './Overview'
import Packages, { PackageDetail } from './Packages'
import { AuditHistory, SystemSettings } from './SettingsAudit'
import Users, { AccountDetail } from './Users'
import { State, button, queryOptions } from './ui'

export default function AdminAi({ userId }: { userId: number }) {
  const { t } = useTranslation('adminAi')
  const theme = useTheme()
  const base = useQuery(['admin-ai', userId, 'operations'], () => read<Operations>('/operations'), queryOptions)
  const error = base.error as { response?: { status?: number } } | null
  if (error?.response?.status === 403 || error?.response?.status === 401) return <Navigate to="/admin/logout" replace />
  const operations = base.data
  return <div className="min-h-screen bg-[color:var(--bg)] text-[color:var(--text)]">
    <header className="border-b border-[color:var(--border)] bg-[color:var(--card)]">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
        <div className="flex items-center gap-2"><ShieldCheck aria-hidden="true" className="h-6 w-6 text-[color:var(--primary)]" />
          <h1 className="text-xl font-bold">{t('title')}</h1></div>
        <div className="flex flex-wrap items-center gap-2">
          <LanguageSwitcher compact />
          <button type="button" className={button} aria-label={t(theme.resolvedMode === 'dark' ? 'switchLight' : 'switchDark')}
            onClick={() => theme.setMode(theme.resolvedMode === 'dark' ? 'light' : 'dark')}>
            {theme.resolvedMode === 'dark' ? <Sun aria-hidden="true" className="h-4 w-4" /> : <Moon aria-hidden="true" className="h-4 w-4" />}
          </button>
          <Link to="/admin/logout" className={button + ' gap-2'}><LogOut aria-hidden="true" className="h-4 w-4" />{t('adminSignOut')}</Link>
        </div>
      </div>
      <nav aria-label={t('navigation')} className="mx-auto flex max-w-7xl flex-wrap gap-2 px-4 pb-3 sm:px-6">
        {(['overview','users','packages','settings','audit'] as const).map(key => <NavLink key={key}
          to={key === 'overview' ? root : `${root}/${key}`} end={key === 'overview'}
          className={({ isActive }) => button + (isActive ? ' bg-[color:var(--accent)] font-semibold text-[color:var(--primary)]' : '')}>{t(key)}</NavLink>)}
      </nav>
    </header>
    <main className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6">
      <State query={base} />
      {operations && <Routes>
        <Route path={root} element={<Overview userId={userId} operations={operations} />} />
        <Route path={`${root}/users`} element={<Users userId={userId} />} />
        <Route path={`${root}/users/:id`} element={<AccountRoute userId={userId} operations={operations} />} />
        <Route path={`${root}/packages`} element={<Packages userId={userId} />} />
        <Route path={`${root}/packages/:code`} element={<PackageRoute userId={userId} operations={operations} />} />
        <Route path={`${root}/settings`} element={<SystemSettings userId={userId} operations={operations} />} />
        <Route path={`${root}/audit`} element={<AuditHistory userId={userId} operations={operations} />} />
        <Route path="*" element={<Navigate to={root} replace />} />
      </Routes>}
    </main>
  </div>
}

function AccountRoute({ userId, operations }: { userId: number; operations: Operations }) {
  const { id } = useParams()
  return <AccountDetail key={id} userId={userId} operations={operations} />
}

function PackageRoute({ userId, operations }: { userId: number; operations: Operations }) {
  const { code } = useParams()
  return <PackageDetail key={code} userId={userId} operations={operations} />
}
