import { PetShopView } from '../features/pets/PetShopView'
import { useAuth } from '../services/auth'

export default function PetShop() {
  const { user } = useAuth()
  return user ? <PetShopView key={user.id} account={user.id} /> : null
}
