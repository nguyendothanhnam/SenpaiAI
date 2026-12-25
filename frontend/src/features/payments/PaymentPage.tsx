import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, Navigate, NavLink, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { OrderList, OrderPage } from './Orders'
import { Catalog, Confirmation } from './Plans'
import { validCode } from './logic'
import { Sandbox } from './ui'
import { paymentsPath } from './api'

function OwnedOrder({uid, result = false}: {uid: number; result?: boolean}) {
  const { code = '' } = useParams()
  // Router query parameters and browser payment messages never control status.
  return validCode(code) ? <OrderPage uid={uid} code={code} result={result} key={code + String(result)} />
    : <Navigate replace to="/payments/history" />
}

export default function PaymentPage({uid}: {uid: number}) {
  const { t } = useTranslation('payments')
  const {pathname} = useLocation()
  const main = useRef<HTMLElement>(null)
  useEffect(() => {
    window.scrollTo(0, 0)
    main.current?.focus({ preventScroll: true })
  }, [pathname])
  return <section className="pay-page mx-auto max-w-6xl space-y-5 outline-none" tabIndex={-1} ref={main}>
    <nav className="pay-heading pay-no-print" aria-label={t('title')}>
      <Link to="/ai-plan" className="pay-inline pay-muted"><ArrowLeft size={16}/>{t('title')}</Link>
      <div className="pay-tabs">
        <NavLink to={paymentsPath} end>{t('catalog')}</NavLink>
        <NavLink to="/payments/history">{t('history')}</NavLink>
      </div>
    </nav>
    <Sandbox />
    <Routes>
      <Route index element={<Catalog uid={uid} />} />
      <Route path="confirm/:plan/:version" element={<Confirmation uid={uid} key={pathname} />} />
      <Route path="history" element={<OrderList uid={uid} />} />
      <Route path="orders/:code" element={<OwnedOrder uid={uid} />} />
      <Route path="result/:code" element={<OwnedOrder uid={uid} result />} />
      <Route path="*" element={<Navigate replace to={paymentsPath} />} />
    </Routes>
  </section>
}
