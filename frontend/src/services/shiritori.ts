import axios from 'axios'
import { useState } from 'react'
import { useQuery } from 'react-query'
import type { Level } from '../../../shared-games'
import { api } from './api'

export const DIFFICULTIES = ['easy', 'normal', 'hard'] as const
export type Difficulty = typeof DIFFICULTIES[number]
export type Mode = 'rewarded' | 'practice'

export interface ShiritoriWord {
  id: string
  word: string
  reading: string
  meaning_vi: string | null
  meaning_en: string | null
  level: Level | null
  last: string
  verified: boolean
}

export interface ShiritoriAction {
  code: string
  input?: string
  accepted?: boolean
  choices?: ShiritoriWord[]
  suggestions?: ShiritoriWord[]
  has_more?: boolean
  word?: ShiritoriWord
}

export interface ShiritoriMatch {
  id: string
  level: Level
  difficulty: Difficulty
  mode: Mode
  phase: 'thinking' | 'player' | 'finished'
  server_time: string
  opens_at: string
  deadline_at: string
  turn: number
  required_kana: string | null
  moves: (ShiritoriWord & { actor: 'ai' | 'player' })[]
  longest_chain: number
  hints_remaining: number
  model_check_available: boolean
  last_issue: ShiritoriAction | null
  outcome: string | null
  reward: { coins: number; status: string } | null
}

interface Catalog {
  enabled: boolean
  practice_model_check_available: boolean
  turn_seconds: number
  levels: { level: Level; unlocked: boolean; available: boolean; exact_entries: number }[]
}

const base = '/shiritori'
const matchPath = (id: string) => `${base}/matches/${id}`
type Operation = 'turns' | 'hint' | 'check-word' | 'review' | 'quit'

function requestId() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

async function post<T>(path: string, body: object) {
  const payload = { ...body, request_id: requestId() }
  const originalToken = localStorage.getItem('access_token')
  try {
    return (await api.post<T>(path, payload, { timeout: 10_000 })).data
  } catch (error) {
    if (!axios.isAxiosError(error) || error.response || axios.isCancel(error)
      || localStorage.getItem('access_token') !== originalToken) throw error
    // A connection loss can happen after the server commits. Retry the same operation.
    return (await api.post<T>(path, payload, { timeout: 10_000 })).data
  }
}

export const shiritoriApi = {
  catalog: async () => (await api.get<Catalog>(`${base}/catalog`)).data,
  active: async () => (await api.get<{ match: ShiritoriMatch | null }>(`${base}/matches/active`)).data.match,
  read: async (id: string) => (await api.get<ShiritoriMatch>(matchPath(id))).data,
  start: (body: { level: Level; difficulty: Difficulty; mode: Mode }) => post<ShiritoriMatch>(`${base}/matches`, body),
  act: (id: string, operation: Operation, body: object) =>
    post<{ action: ShiritoriAction; match: ShiritoriMatch }>(`${matchPath(id)}/${operation}`, body),
  lookup: async (id: string, word: string) =>
    (await api.get<{ items: ShiritoriWord[]; restricted: boolean }>(`${matchPath(id)}/lookup`, { params: { word } })).data,
}

export function useShiritoriCatalog(account?: number) {
  return useQuery(['shiritoriCatalog', account], shiritoriApi.catalog, {
    enabled: !!account, retry: false, staleTime: 20_000,
  })
}

export function useShiritoriPreference(account?: number) {
  const key = `senpaiai:shiritori-free:${account}`
  const [override, setOverride] = useState<{ key: string; enabled: boolean }>()
  let enabled = true
  try {
    enabled = localStorage.getItem(key) !== 'off'
  } catch { /* A blocked store leaves the setting available for the current page. */ }
  const toggle = (value: boolean) => {
    setOverride({ key, enabled: value })
    try { localStorage.setItem(key, value ? 'on' : 'off') } catch { /* Storage is optional. */ }
  }
  return [override?.key === key ? override.enabled : enabled, toggle] as const
}

export function secondsRemaining(match: ShiritoriMatch, syncedMs: number, nowMs: number) {
  const elapsed = Math.max(0, nowMs - syncedMs)
  const duration = Date.parse(match.deadline_at) - Date.parse(match.server_time)
  return Math.max(0, Math.ceil((duration - elapsed) / 1000))
}

export function syncDelay(match: ShiritoriMatch) {
  const timestamp = match.phase === 'thinking' ? match.opens_at : match.deadline_at
  return Math.max(match.phase === 'thinking' ? 200 : 250, Date.parse(timestamp) - Date.parse(match.server_time) + 80)
}

export function errorCode(error: unknown) {
  const detail = axios.isAxiosError(error) ? error.response?.data?.detail : undefined
  return typeof detail === 'string' ? detail : typeof detail?.code === 'string' ? detail.code : 'network'
}
