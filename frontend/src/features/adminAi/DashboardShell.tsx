import { useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, NavLink, useLocation } from 'react-router-dom'
import {
  CreditCard, Boxes, LayoutDashboard, LogOut, Menu, Moon, PanelLeftClose, PanelLeftOpen,
  ScrollText, Settings2, Store, Sun, Users, X,
} from 'lucide-react'
import LanguageSwitcher from '../../components/LanguageSwitcher'
import { useTheme } from '../../themes/ThemeProvider'
import { root } from './api'
import './admin.css'

const tabs = {
  overview: LayoutDashboard, users: Users, packages: Boxes,
  shop: Store, payments: CreditCard, settings: Settings2, audit: ScrollText,
}

export default function DashboardShell({ children }: { children: ReactNode }) {
  const { t } = useTranslation('adminAi')
  const theme = useTheme()
  const { pathname } = useLocation()
  const [compact, setCompact] = useState(false)
  const drawer = useRef<HTMLDialogElement>(null)
  const section = pathname.slice(root.length).split('/')[1] || 'overview'
  const mode = t(theme.resolvedMode === 'dark' ? 'switchLight' : 'switchDark')
  const collapse = t(compact ? 'dashboard.expand' : 'dashboard.collapse')
  const close = () => drawer.current?.close()

  function menu(mobile: boolean) {
    const small = !mobile && compact
    return <>
      <div className="admin-brand">
        <img src="/cat-logo.webp" alt="" width="36" height="36" className="rounded-xl" />
        {!small && <div>
          <div className="text-lg font-extrabold tracking-tight">{t('dashboard.brand')}</div>
          <div className="text-xs text-[color:var(--text-muted)]">{t('title')}</div>
        </div>}
        {mobile && <button className="admin-icon ml-auto" aria-label={t('dashboard.close')} onClick={close}><X /></button>}
      </div>
      <nav aria-label={t('navigation')} className="space-y-1 px-3 py-5">
        {Object.entries(tabs).map(([key, Icon]) => <NavLink key={key} aria-label={t(key)} title={small ? t(key) : undefined}
          onClick={mobile ? close : undefined} to={key === 'overview' ? root : root + '/' + key}
          end={key === 'overview'} className="admin-nav-link">
          <Icon aria-hidden size={18} />{!small && t(key)}
        </NavLink>)}
      </nav>
      {!mobile && <button className="admin-nav-link mx-3 mb-4 mt-auto" title={collapse} aria-label={collapse}
        aria-expanded={!compact} onClick={() => setCompact(value => !value)}>
        {compact ? <PanelLeftOpen size={18}/> : <><PanelLeftClose size={18}/>{collapse}</>}
      </button>}
    </>
  }

  return <div className="ai-dashboard" data-compact={compact}>
    <aside className="admin-rail">{menu(false)}</aside>
    <dialog className="admin-drawer" aria-label={t('navigation')} ref={drawer}
      onClick={event => { if (event.clientX > event.currentTarget.getBoundingClientRect().right) close() }}>
      {menu(true)}
    </dialog>
    <header className="admin-top">
      <button className="admin-icon lg:hidden" onClick={() => drawer.current?.showModal()} aria-label={t('navigation')}>
        <Menu aria-hidden />
      </button>
      <h1 className="min-w-0 flex-1 text-base font-bold tracking-tight sm:text-xl">{t(section)}</h1>
      <LanguageSwitcher compact />
      <button type="button" className="admin-icon" title={mode} aria-label={mode}
        onClick={() => theme.setMode(theme.resolvedMode === 'dark' ? 'light' : 'dark')}>
        {theme.resolvedMode === 'dark' ? <Sun /> : <Moon />}
      </button>
      <span className="mx-1 hidden h-5 border-l border-[color:var(--border)] sm:block" />
      <Link to="/admin/logout" className="admin-icon admin-logout" title={t('dashboard.logout')} aria-label={t('dashboard.logout')}>
        <LogOut aria-hidden />
      </Link>
    </header>
    <main className="mx-auto w-full min-w-0 max-w-[1680px] space-y-4 p-3 sm:p-5 xl:p-6">{children}</main>
  </div>
}
