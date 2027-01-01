import { useQuery, useQueryClient } from 'react-query'
import { useCallback } from 'react'
import { aiPlanQueryKey, aiPlansPath, type AiEffectivePlan } from '../../../../shared-games/ai-plans'
import { api, API_BASE_URL } from '../../services/api'
import { validEnvironment, type Catalog, type Checkout, type HistoryPage, type Membership as Subscription, type OrderDetail, safeDestination, validCode } from './logic'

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
  if (!validEnvironment(data)) throw Error('invalid_environment')
  return data
}

export function usePurchaseMode(uid: number, provider?: string) {
  return useQuery([...key(uid), 'eligibility', provider], ({ signal }) =>
    load<import('./logic').PaymentInfo>('/mode', signal),
  {enabled: provider === 'momo', retry:false, cacheTime:0, refetchInterval:30000})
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

export async function confirmReturn(key: string) {
  return (await api.post<import('./logic').FreeReturn>(root + '/subscription/return-to-free',
    { confirm: true, key }, { timeout: 75000 })).data
}

export async function getPublication() {
  return (await api.get<import('./logic').Publication>(root + '/publication')).data
}

export async function checkPurchase(code: string, key: string) {
  if (!validCode(code)) throw Error('invalid_order')
  return (await api.post<import('./logic').SupportResult>(root + '/orders/' + code + '/support',
    {confirm:true, request_key:key}, {timeout:75000})).data
}

export async function startOrder(packageCode: string, version: number, requestKey: string, agreement: import('./logic').Agreement) {
  const response = await api.post<Checkout>(root + '/orders', {
    package_code: packageCode, version, request_key: requestKey, agreement,
  }, { timeout: 75000 })
  return response.data
}

export async function resumeOrder(code: string) {
  const {data} = await api.post<Checkout>(root + '/orders/' + code + '/resume', {}, { timeout: 75000 })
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
