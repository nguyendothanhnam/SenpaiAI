import AsyncStorage from '@react-native-async-storage/async-storage'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { api, queryClient } from '../../api/services'
import { CoinClient, coinStorageKey, type CoinTicket, type CoinResult } from '@games/reward-client'
import type { Session } from '@games/types'

const clients = new Map<number, CoinClient>()
function clientFor(account: number) {
  if (!clients.has(account)) clients.set(account, new CoinClient(account, {
    start: body => api.post('/minigames/rewards/rounds', body, { timeout: 4000 }).then(r => r.data),
    finish: (receipt, body) => api.post(`/minigames/rewards/rounds/${receipt}/finish`, body, { timeout: 10000 }).then(r => r.data),
  }, { get: () => AsyncStorage.getItem(coinStorageKey(account)), set: value => AsyncStorage.setItem(coinStorageKey(account), value) }))
  return clients.get(account)!
}
export function useRoundCoins(account: number) {
  const client = useMemo(() => clientFor(account), [account])
  const ticket = useRef<CoinTicket | null>(null), claimed = useRef(''), alive = useRef(true)
  const [state, setState] = useState<'idle' | 'starting' | 'offline' | 'saving' | 'pending' | 'claimed'>('idle')
  const [result, setResult] = useState<CoinResult>()
  const refresh = useCallback(() => { void queryClient.invalidateQueries(['rewards', account]); void queryClient.invalidateQueries(['minigame-coins', account]); void queryClient.invalidateQueries(['shop-profile', account]); }, [account])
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
    alive.current = true; void retry()
    const listener = AppState.addEventListener('change', value => { if (value === 'active') void retry() })
    return () => { alive.current = false; listener.remove() }
  }, [retry])
  const begin = async (session: Session) => {
    ticket.current = null; claimed.current = ''; setResult(undefined); setState('starting')
    try {
      const previous = await client.retry()
      if (previous.length) refresh()
      ticket.current = await client.start(session)
      if (alive.current) setState('idle')
    } catch { if (alive.current) setState('offline') }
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
