import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from 'react-query'
import { api } from '../../services/api'
import { CoinClient, coinStorageKey, type CoinTicket, type CoinResult, type CoinStartOptions } from '../../../../shared-games/reward-client'
import type { Session } from '../../../../shared-games'
import { petKey } from '../pets/usePet'
import { petShopKey } from '../pets/shop'

const clients = new Map<number, CoinClient>()
function clientFor(account: number) {
  if (!clients.has(account)) clients.set(account, new CoinClient(account, {
    start: body => api.post('/minigames/rewards/rounds', body, { timeout: 4000 }).then(r => r.data),
    finish: (receipt, body) => api.post(`/minigames/rewards/rounds/${receipt}/finish`, body, { timeout: 10000 }).then(r => r.data),
  }, { get: async () => localStorage.getItem(coinStorageKey(account)), set: async value => localStorage.setItem(coinStorageKey(account), value) }))
  return clients.get(account)!
}
export function useRoundCoins(account: number) {
  const query = useQueryClient(), client = useMemo(() => clientFor(account), [account])
  const ticket = useRef<CoinTicket | null>(null), claimed = useRef(''), alive = useRef(true)
  const [state, setState] = useState<'idle' | 'starting' | 'offline' | 'saving' | 'pending' | 'claimed'>('idle')
  const [result, setResult] = useState<CoinResult>()
  const refresh = useCallback(() => {
    void query.invalidateQueries(['rewards'])
    void query.invalidateQueries(['minigame-coins', account])
    void query.invalidateQueries(petKey(account))
    void query.invalidateQueries(petShopKey(account))
  }, [query, account])
  const retry = useCallback(async () => {
    try {
      const results = await client.retry()
      if (results.length) refresh()
      if (alive.current) {
        const current = results.find(value => value.receipt === ticket.current?.id)
        if (current) { setResult(current); setState('claimed') }
        else if (!ticket.current) { setState(previous => previous === 'pending' ? 'idle' : previous) }
      }
    } catch { if (alive.current) setState('pending') }
  }, [client, refresh])
  useEffect(() => {
    alive.current = true
    void retry()
    window.addEventListener('online', retry)
    return () => { alive.current = false; window.removeEventListener('online', retry) }
  }, [retry])
  const begin = async (session: Session, options?: CoinStartOptions) => {
    ticket.current = null; claimed.current = ''; setResult(undefined); setState('starting')
    try {
      const previous = await client.retry()
      if (previous.length) refresh()
      ticket.current = await client.start(session, options)
      if (alive.current) setState('idle')
      return ticket.current
    } catch { if (alive.current) setState('offline') }
    finally { if (options?.mode) void query.invalidateQueries(petShopKey(account)) }
  }
  const complete = useCallback(async (session: Session) => {
    if (!ticket.current || claimed.current === session.id) return
    claimed.current = session.id; setState('saving')
    try {
      const value = await client.complete(ticket.current, session)
      refresh()
      if (alive.current) { setResult(value); setState('claimed') }
    } catch { if (alive.current) setState('pending') }
  }, [client, refresh])
  return { state, result, begin, complete, retry, busy: state === 'starting' || state === 'saving' }
}
