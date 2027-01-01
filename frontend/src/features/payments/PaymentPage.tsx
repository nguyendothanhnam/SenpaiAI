import { useEffect, useRef } from 'react'
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { OrderList, OrderPage } from './Orders'
import { Catalog, Confirmation } from './Plans'
import { validCode } from './logic'
import { PlanHeaderTabs } from './ui'
import { LegalPage, SalesFooter } from './SalesInfo'
import { policies } from './logic'
import { paymentsPath } from './api'

function OwnedOrder({uid, result = false}: {uid: number; result?: boolean}) {
  const { code = '' } = useParams()
  // Router query parameters and browser payment messages never control status.
  return validCode(code) ? <OrderPage uid={uid} code={code} result={result} key={code + String(result)} />
    : <Navigate replace to="/payments/history" />
}

export default function PaymentPage({uid}: {uid: number}) {
  const {pathname} = useLocation()
  const main = useRef<HTMLElement>(null)
  useEffect(() => {
    window.scrollTo(0, 0)
    main.current?.focus({ preventScroll: true })
  }, [pathname])
  return <section className="pay-page mx-auto max-w-6xl space-y-4 outline-none" tabIndex={-1} ref={main}>
    <PlanHeaderTabs uid={uid} active={/^\/payments\/(history|orders|result)(\/|$)/.test(pathname) ? 'history' : 'catalog'} />
    <Routes>
      {policies.map(page => <Route key={page} path={page} element={<LegalPage page={page}/>}/>)}
      <Route path="support" element={<LegalPage page="support"/>}/>
      <Route index element={<Catalog uid={uid} />} />
      <Route path="confirm/:plan/:version" element={<Confirmation uid={uid} key={pathname} />} />
      <Route path="history" element={<OrderList uid={uid} />} />
      <Route path="orders/:code" element={<OwnedOrder uid={uid} />} />
      <Route path="result/:code" element={<OwnedOrder uid={uid} result />} />
      <Route path="*" element={<Navigate replace to={paymentsPath} />} />
    </Routes>
    <SalesFooter/>
  </section>
}
