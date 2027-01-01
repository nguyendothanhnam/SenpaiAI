import { useAuth } from '../src/auth/AuthProvider'
import { PetCard } from '../src/components/PetCard'
import { Screen } from '../src/components/ui'

export default function PetsScreen() {
  const { user } = useAuth()
  if (!user) return null
  return <Screen><PetCard key={user.id} account={user.id} /></Screen>
}
