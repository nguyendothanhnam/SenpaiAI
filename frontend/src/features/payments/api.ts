import { useQuery, useQueryClient } from 'react-query'
import { useCallback } from 'react'
import { aiPlanQueryKey, aiPlansPath, type AiEffectivePlan } from '../../../../shared-games/ai-plans'
import { api, API_BASE_URL } from '../../services/api'
import { type Catalog, type Checkout, type HistoryPage, type Membership as Subscription, type OrderDetail, safeDestination, validCode } from './logic'

const root = '/payments'
const key = (uid: number) => ['payments', uid] as const
export const keys = {
  membership: (uid: number) => [...key(uid), 'subscription'],
  offers: (uid: number) => [...key(uid), 'packages'],
  history: (uid: number) => [...key(uid), 'history'],
  detail: (uid: number, code: string) => [...key(uid), 'order', code],
}
export const paymentsPath = '/payments'
export const orderPath = (code: string) => paymentsPath + '/orders/' + code

async function load<T extends {sandbox: boolean}>(path: string, signal?: AbortSignal) {
  const { data } = await api.get<T>(root + path, { signal, timeout: 10000 })
  if (data.sandbox !== true) throw Error('sandbox_required')
  return data
}

export function useMembership(uid: number) {
  return useQuery(keys.membership(uid), ({ signal }) => load<Subscription>('/subscription', signal),
    { retry: 1, staleTime: 20000, refetchOnWindowFocus: true, refetchInterval: 60000 })
}

export function useUsage(uid: number) {
  return useQuery(aiPlanQueryKey(uid), ({ signal }) =>
    api.get<AiEffectivePlan>(aiPlansPath, { signal }).then(r => r.data),
  { retry: 1, staleTime: 20000, refetchOnWindowFocus: true, refetchInterval: 60000 })
}

export function useOffers(uid: number) {
  return useQuery(keys.offers(uid), ({ signal }) => load<Catalog>('/packages', signal),
    { retry: 1, refetchOnWindowFocus: true })
}

export const pageSize = 10
export function useHistory(uid: number, offset: number) {
  return useQuery([...keys.history(uid), offset], ({ signal }) =>
    load<HistoryPage>('/orders?limit=' + pageSize + '&offset=' + offset, signal),
  { retry: 1, refetchOnWindowFocus: true })
}

export async function readOrder(code: string, signal?: AbortSignal) {
  if (!validCode(code)) throw Error('invalid_order')
  const row = await load<OrderDetail>('/orders/' + code, signal)
  if (row.code !== code) throw Error('order_mismatch')
  return row
}

export function useRefreshBilling(uid: number) {
  const client = useQueryClient()
  return useCallback(async () => {
    const keysToRefresh = [keys.membership(uid), keys.offers(uid), keys.history(uid), aiPlanQueryKey(uid)]
    await Promise.all(keysToRefresh.map(async k => {
      await client.cancelQueries(k)
      await client.invalidateQueries(k)
    }))
  }, [client, uid])
}

export async function startOrder(packageCode: string, version: number, requestKey: string) {
  const response = await api.post<Checkout>(root + '/orders', {
    package_code: packageCode, version, request_key: requestKey,
  }, { timeout: 15000 })
  return response.data
}

export async function resumeOrder(code: string) {
  const {data} = await api.post<Checkout>(root + '/orders/' + code + '/resume', {}, { timeout: 15000 })
  if (data.code !== code) throw Error('order_mismatch')
  return data
}

export async function cancelOrder(code: string, reason: string) {
  return (await api.post<OrderDetail>(root + '/orders/' + code + '/cancel', { confirm: true, reason },
    { timeout: 12000 })).data
}

export function goToGateway(order: Checkout) {
  window.location.assign(safeDestination(order, API_BASE_URL, window.location.href))
}
