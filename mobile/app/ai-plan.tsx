import { useAuth } from '../src/auth/AuthProvider'
import { AiPlansPanel } from '../src/components/AiPlansPanel'
import { Screen } from '../src/components/ui'

export default function AiPlanScreen() {
  const { user } = useAuth()
  if (!user) return null
  return <Screen><AiPlansPanel key={user.id} userId={user.id} /></Screen>
}
