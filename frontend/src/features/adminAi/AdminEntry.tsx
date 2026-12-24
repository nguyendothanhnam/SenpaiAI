import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { LogIn, LogOut, ShieldCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from 'react-query'
import { Link, Navigate, useLocation } from 'react-router-dom'
import LanguageSwitcher from '../../components/LanguageSwitcher'
import { getErrorMessage } from '../../utils/getErrorMessage'
import AdminAi from './AdminAi'
import { adminLogin, adminLogout, adminSessionEvent, adminToken, clearAdminToken, read, root } from './api'
import { adminDestination, adminEmail } from './logic'
import { button, field, primary } from './ui'

function AdminCard({ title, children }: { title: string; children: ReactNode }) {
  return <main className="grid min-h-screen place-items-center bg-[color:var(--bg)] p-4 text-[color:var(--text)]">
    <section className="theme-card w-full max-w-md space-y-5 p-5 sm:p-7">
      <div className="flex items-center justify-between gap-3">
        <ShieldCheck aria-hidden="true" className="h-7 w-7 text-[color:var(--primary)]" />
        <LanguageSwitcher compact />
      </div>
      <h1 className="text-xl font-bold">{title}</h1>
      {children}
    </section>
  </main>
}

function status(error: unknown) {
  return (error as { response?: { status?: number } })?.response?.status
}

function LoginForm() {
  const { t } = useTranslation('adminAi')
  const guard = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (guard.current) return
    guard.current = true
    setBusy(true)
    setError(undefined)
    try {
      const password = new FormData(event.currentTarget).get('password')
      await adminLogin(String(password ?? ''))
    } catch (failure) {
      setError(status(failure) === 401 ? t('adminLoginInvalid') : getErrorMessage(failure))
    } finally {
      guard.current = false
      setBusy(false)
    }
  }
  return <AdminCard title={t('adminSignIn')}>
    <p>{t('adminSignInHelp')}</p>
    <form className="space-y-4" onSubmit={submit}>
      <label className="block">{t('adminEmail')}<input className={field} type="email" value={adminEmail} readOnly autoComplete="username" /></label>
      <label className="block">{t('adminPassword')}<input className={field} name="password" type="password" required autoComplete="current-password" /></label>
      {error && <p role="alert">{error}</p>}
      <button type="submit" disabled={busy} className={primary + ' w-full gap-2'}>
        <LogIn className="h-4 w-4" aria-hidden="true" />{t(busy ? 'loading' : 'adminSignIn')}
      </button>
    </form>
  </AdminCard>
}

function LogoutForm() {
  const { t } = useTranslation('adminAi')
  const guard = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (guard.current) return
    guard.current = true
    setBusy(true)
    setError(undefined)
    try {
      await adminLogout()
    } catch (failure) {
      setError(getErrorMessage(failure))
    } finally {
      guard.current = false
      setBusy(false)
    }
  }
  return <AdminCard title={t('adminSignOut')}>
    <p>{t('adminSignOutHelp')}</p>
    <form onSubmit={submit} className="flex flex-wrap gap-2">
      <button disabled={busy} className={primary + ' gap-2'}><LogOut aria-hidden="true" className="h-4 w-4" />{t('adminSignOut')}</button>
      <Link className={button} to={root}>{t('cancel')}</Link>
    </form>
    {error && <p role="alert">{error}</p>}
  </AdminCard>
}

export default function AdminEntry() {
  const { t } = useTranslation('adminAi')
  const location = useLocation()
  const client = useQueryClient()
  const [token, setToken] = useState(adminToken)
  const [checked, setChecked] = useState<{ token: string; id?: number; error?: unknown }>()
  const [attempt, setAttempt] = useState(0)
  const signedIn = checked?.token === token ? checked?.id : undefined

  useEffect(() => {
    function update() {
      void client.cancelQueries(['admin-ai'])
      client.removeQueries(['admin-ai'])
      setToken(adminToken())
    }
    window.addEventListener(adminSessionEvent, update)
    return () => window.removeEventListener(adminSessionEvent, update)
  }, [client])

  useEffect(() => {
    if (!token) return
    let active = true
    void read<{ id: number }>('/auth/me').then(({ id }) => {
      if (active) setChecked({ token, id })
    }, error => {
      if (!active) return
      if (status(error) === 401 || status(error) === 403) clearAdminToken(token)
      else setChecked({ token, error })
    })
    return () => { active = false }
  }, [token, attempt])

  const landing = adminDestination((location.state as { from?: string } | null)?.from ?? root)
  if (!token) {
    if (location.pathname === '/admin/login') return <LoginForm />
    return <Navigate replace to="/admin/login" state={{ from: adminDestination(location.pathname) }} />
  }
  if (!signedIn) {
    return <AdminCard title={t('adminSignIn')}>
      {checked?.token === token && checked.error
        ? <><p role="alert">{getErrorMessage(checked.error)}</p><button className={button} onClick={() => {
          setChecked(undefined)
          setAttempt(value => value + 1)
        }}>{t('retry')}</button></>
        : <p role="status">{t('loading')}</p>}
    </AdminCard>
  }
  if (location.pathname === '/admin/login') return <Navigate replace to={landing} />
  if (location.pathname === '/admin/logout') return <LogoutForm />
  return <AdminAi key={signedIn} userId={signedIn} />
}
