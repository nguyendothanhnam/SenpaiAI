import { PetSanctuaryView } from '../features/pets/PetSanctuaryView'
import { useAuth } from '../services/auth'

export default function Pets() {
  const { user } = useAuth()
  return user ? <PetSanctuaryView key={user.id} account={user.id} /> : null
}
