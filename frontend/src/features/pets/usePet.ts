import { useEffect, useRef } from 'react'
import { useMutation, useQuery, useQueryClient } from 'react-query'
import { useTranslation } from 'react-i18next'
import toast from 'react-hot-toast'
import { api } from '../../services/api'
import { rewardsMeKey } from '../../services/rewards'
import type { PetAction, PetState } from './types'
import { petShopKey, createOrder, sendPetOrder, type PetItem } from './shop'

export const petKey = (account?: number) => ['pet', account] as const

export function usePet(account?: number) {
  return useQuery(petKey(account), ({ signal }) =>
    api.get<PetState>(`/pets/${account}`, { signal }).then(({ data }) => data), {
    enabled: account !== undefined,
    staleTime: 15000,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
  })
}

type CareAction = PetAction | { action: 'inventory_feed'; item: PetItem; day: string }

export function usePetActions(account: number) {
  const client = useQueryClient()
  const key = petKey(account)
  const busy = useRef(false)
  const mutation = useMutation((action: CareAction) => action.action === 'inventory_feed'
    ? sendPetOrder(account, createOrder(action.item, action.day, 'feed')).then(result => {
        if (!('pet' in result)) throw new Error('invalid_pet_state')
        return result
      })
    : api.post<PetState>(`/pets/${account}/actions`, action, { timeout: 15000 }).then(({ data }) => data), {
    retry: false,
    onMutate: async () => {
      const entry = client.getQueryCache().find(key)
      await client.cancelQueries(key)
      return entry
    },
    onSuccess: async (state, _, entry) => {
      await client.cancelQueries(key)
      if (entry && entry === client.getQueryCache().find(key)) client.setQueryData(key, state)
    },
    onSettled: async (_, error, action, entry) => {
      if (!entry || entry !== client.getQueryCache().find(key)) return
      if (action.action === 'feed') void client.invalidateQueries(rewardsMeKey(account))
      await Promise.all([
        client.invalidateQueries(petShopKey(account)),
        error && client.invalidateQueries(key),
      ])
    },
  })

  async function run(action: CareAction) {
    if (busy.current) return
    busy.current = true
    try {
      return await mutation.mutateAsync(action)
    } catch {
      return undefined
    } finally {
      busy.current = false
    }
  }

  return { run, isLoading: mutation.isLoading, error: mutation.error, reset: mutation.reset }
}

export function usePetLevelNotice(account?: number) {
  const { t } = useTranslation('pets')
  const { data } = usePet(account)
  const previouslySeen = useRef<{ account: number; level: number }>()
  const pet = data?.pet
  useEffect(() => {
    if (account === undefined || !pet) {
      previouslySeen.current = undefined
      return
    }
    const previous = previouslySeen.current
    previouslySeen.current = { account, level: pet.level }
    if (pet.enabled && previous?.account === account && pet.level > previous.level) {
      toast.success(t('levelUp', { name: pet.name || t(`species.${pet.species}`), level: pet.level }))
    }
  }, [account, pet, t])
}
