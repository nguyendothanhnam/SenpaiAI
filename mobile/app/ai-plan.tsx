import { useAuth } from '../src/auth/AuthProvider'
import { Current } from '../src/features/payments/PaymentsScreen'
import { router } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { Screen, Button } from '../src/components/ui'

export default function AiPlanScreen() {
  const { user } = useAuth()
  const { t } = useTranslation('payments')
  if (!user) return null
  return <Screen>
    <Button title={t('catalog')} variant="primary" onPress={() => router.push('/payments')} />
    <Button title={t('history')} onPress={() => router.push({ pathname: '/payments', params: { tab: 'history' } })} />
    <Current key={user.id} uid={user.id} />
  </Screen>
}
