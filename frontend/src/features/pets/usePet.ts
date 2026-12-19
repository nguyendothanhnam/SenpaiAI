import { useEffect, useRef } from 'react'
import { useMutation, useQuery, useQueryClient } from 'react-query'
import { useTranslation } from 'react-i18next'
import toast from 'react-hot-toast'
import { api } from '../../services/api'
import { rewardsMeKey } from '../../services/rewards'
import type { PetAction, PetState } from './types'
import { petShopKey } from './shop'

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

export function usePetActions(account: number) {
  const client = useQueryClient()
  const key = petKey(account)
  const busy = useRef(false)
  const mutation = useMutation((action: PetAction) =>
    api.post<PetState>(`/pets/${account}/actions`, action, { timeout: 15000 }).then(({ data }) => data), {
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
    onSettled: (_, error, action, entry) => {
      if (!entry || entry !== client.getQueryCache().find(key)) return
      if (action.action === 'feed') void client.invalidateQueries(rewardsMeKey(account))
      void client.invalidateQueries(petShopKey(account))
      if (error) void client.invalidateQueries(key)
    },
  })

  async function run(action: PetAction) {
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
