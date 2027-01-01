import { useLocalSearchParams } from 'expo-router'
import { useAuth } from '../src/auth/AuthProvider'
import { PaymentsScreen } from '../src/features/payments/PaymentsScreen'
import { returnCode } from '../src/features/payments/client'

export default function Payments() {
  const { user } = useAuth()
  const { order, tab } = useLocalSearchParams()
  if (!user) return null
  const code = returnCode(order)
  return <PaymentsScreen key={[user.id, code, tab].join('/')} uid={user.id}
    initialCode={code} history={tab === 'history' || (order != null && !code)} />
}
