import {
  safeDestination, validCode, resultKind,
  type Checkout, type Offer, type Catalog, type Membership, type OrderDetail, type HistoryPage,
} from '../../../../frontend/src/features/payments/logic'

type Transport = {
  get<T>(path: string, config: {signal?: AbortSignal}): Promise<{data: T}>
  post<T>(path: string, body: object): Promise<{data: T}>
}

export const pageSize = 10
export const billingKey = (uid: number) => ['payments', uid] as const

export function paymentClient(api: Transport) {
  async function read<T extends {sandbox: boolean}>(path: string, signal?: AbortSignal) {
    const { data } = await api.get<T>('/payments/' + path, {signal})
    if (data.sandbox !== true) throw Error('sandbox_required')
    return data
  }
  return {
    membership: (signal?: AbortSignal) => read<Membership>('subscription', signal),
    offers: (signal?: AbortSignal) => read<Catalog>('packages', signal),
    history: (offset: number, signal?: AbortSignal) =>
      read<HistoryPage>('orders?limit=' + pageSize + '&offset=' + offset, signal),
    async detail(code: string, signal?: AbortSignal) {
      if (!validCode(code)) throw Error('invalid_order')
      const row = await read<OrderDetail>('orders/' + code, signal)
      if (row.code !== code) throw Error('invalid_order')
      return row
    },
    async create(offer: Offer, requestKey: string) {
      const {data} = await api.post<Checkout>('/payments/orders', {
        package_code: offer.package_code, version: offer.version, request_key: requestKey,
      })
      return data
    },
    async resume(code: string) {
      if (!validCode(code)) throw Error('invalid_order')
      const {data} = await api.post<Checkout>('/payments/orders/' + code + '/resume', {})
      if (data.code !== code) throw Error('invalid_order')
      return data
    },
  }
}

// A return URL identifies an order only. Its status comes from the authenticated endpoint.
export function returnCode(value: unknown) {
  return typeof value === 'string' && validCode(value) ? value : null
}

export function pollInterval(row: OrderDetail | undefined, stopped: boolean) {
  return !stopped && row && resultKind(row) === 'pending' ? 2000 : false
}

export function browserUrl(order: Checkout, amount: number, apiUrl: string) {
  if (order.amount !== amount) throw Error('price_changed')
  const destination = safeDestination(order, apiUrl, apiUrl)
  return destination.startsWith('/') ? null : destination
}

// Keep the same idempotency key if the server received the request but the reply was lost.
export function purchaseAttempt(send: (key: string) => Promise<Checkout>, key: string) {
  let running: Promise<Checkout> | undefined
  return () => {
    if (!running) running = send(key).catch(error => {
      running = undefined
      throw error
    })
    return running
  }
}
