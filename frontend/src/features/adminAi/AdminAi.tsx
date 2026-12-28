import PaymentMonitor from './PaymentMonitor'
import DashboardShell from './DashboardShell'
import { useQuery } from 'react-query'
import { Navigate, Route, Routes, useParams } from 'react-router-dom'
import { read, root, type Operations } from './api'
import Overview from './Overview'
import Packages, { PackageDetail } from './Packages'
import { AuditHistory, SystemSettings } from './SettingsAudit'
import GoldShop from './GoldShop'
import Users, { AccountDetail } from './Users'
import { State, queryOptions } from './ui'

export default function AdminAi({ userId }: { userId: number }) {
  const base = useQuery(['admin-ai', userId, 'operations'], () => read<Operations>('/operations'), queryOptions)
  const error = base.error as { response?: { status?: number } } | null
  if (error?.response?.status === 403 || error?.response?.status === 401) return <Navigate to="/admin/logout" replace />
  const operations = base.data
  return <DashboardShell>
      <State query={base} />
      {operations && <Routes>
        <Route path={root} element={<Overview userId={userId} operations={operations} />} />
        <Route path={`${root}/users`} element={<Users userId={userId} timezone={operations.timezone} />} />
        <Route path={`${root}/payments`} element={<PaymentMonitor uid={userId} />} />
        <Route path={`${root}/shop`} element={<GoldShop userId={userId} timezone={operations.timezone} />} />
        <Route path={`${root}/users/:id`} element={<AccountRoute userId={userId} operations={operations} />} />
        <Route path={`${root}/packages`} element={<Packages userId={userId} />} />
        <Route path={`${root}/packages/:code`} element={<PackageRoute userId={userId} operations={operations} />} />
        <Route path={`${root}/settings`} element={<SystemSettings userId={userId} operations={operations} />} />
        <Route path={`${root}/audit`} element={<AuditHistory userId={userId} operations={operations} />} />
        <Route path="*" element={<Navigate to={root} replace />} />
      </Routes>}
  </DashboardShell>
}

function AccountRoute({ userId, operations }: { userId: number; operations: Operations }) {
  const { id } = useParams()
  return <AccountDetail key={id} userId={userId} operations={operations} />
}

function PackageRoute({ userId, operations }: { userId: number; operations: Operations }) {
  const { code } = useParams()
  return <PackageDetail key={code} userId={userId} operations={operations} />
}
