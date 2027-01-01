import axios from 'axios'
import type { TokenStorage } from '../storage/types'
import { expiresSoon } from '../auth/tokenExpiry'

export function createApiClient({ baseURL, storage, onUnauthorized, onSessionWarning, onSessionRenewed }: {
  baseURL: string
  storage: TokenStorage
  onUnauthorized: (token: string) => Promise<void>
  onSessionWarning?: () => void
  onSessionRenewed?: () => void
}) {
  const client = axios.create({ baseURL, timeout: 15000, headers: { 'Content-Type': 'application/json' } })
  let pending: Promise<void> | undefined
  const isAuth = (url = '') => /\/auth\/(login|initial-password|register|refresh|logout)\/?(?:\?|$)/.test(url)
  const renew = () => {
    if (pending) return pending
    pending = (async () => {
      const refresh = await storage.getRefresh?.()
      const previousToken = await storage.get()
      if (!refresh) throw new Error('No refresh credential')
      const { data } = await axios.post(`${baseURL}/auth/refresh`, { refresh_token: refresh }, { timeout: 15000, adapter: client.defaults.adapter })
      if (await storage.get() !== previousToken || await storage.getRefresh?.() !== refresh) return
      await storage.setRefresh?.(data.refresh_token)
      await storage.set(data.access_token)
      onSessionRenewed?.()
    })().finally(() => { pending = undefined })
    return pending
  }
  const maintainSession = async () => {
    const token = await storage.get()
    if (token && expiresSoon(token)) {
      if (await storage.getRefresh?.()) {
        try { await renew() } catch { onSessionWarning?.() }
      } else onSessionWarning?.()
    }
  }
  client.interceptors.request.use(async (config) => {
    if (!isAuth(config.url)) await maintainSession()
    const token = await storage.get()
    if (token) config.headers.set('Authorization', `Bearer ${token}`)
    else config.headers.delete('Authorization')
    return config
  })
  client.interceptors.response.use((response) => response, async (error: unknown) => {
    if (axios.isAxiosError(error) && error.response?.status === 401 && error.config && !isAuth(error.config.url)) {
      const header = error.config?.headers?.get('Authorization')
      const token = typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7) : null
      if (token && await storage.get() === token) {
        const config = error.config as typeof error.config & { __sessionRetried?: boolean }
        if (!config.__sessionRetried && await storage.getRefresh?.()) {
          const sessionId = (await storage.getRefresh?.())?.split('.')[0]
          config.__sessionRetried = true
          try { await renew() } catch (failure) {
            if (!axios.isAxiosError(failure) || failure.response?.status !== 401) {
              onSessionWarning?.()
              throw error
            }
          }
          if (await storage.get() !== token) {
            if ((await storage.getRefresh?.())?.split('.')[0] === sessionId) return client.request(config)
            throw error
          }
        }
        await onUnauthorized(token)
      }
    }
    return Promise.reject(error)
  })
  return Object.assign(client, { maintainSession })
}
