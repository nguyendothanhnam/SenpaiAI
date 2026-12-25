import axios, { type AxiosInstance } from 'axios'

export function installSessionTransport(api: AxiosInstance) {
  let pending: Promise<void> | undefined
  const authRequest = (url = '') => /\/auth\/(login|initial-password|register|refresh|logout)\/?(?:\?|$)/.test(url)
  const notify = (name: string) => window.dispatchEvent(new Event(name))
  const rejectedLearningSession = (error: unknown) =>
    axios.isAxiosError(error) && error.response?.data?.detail === 'admin_learning_disabled'
  function clearLearningSession(token: string | null) {
    if (!token || localStorage.getItem('access_token') !== token) return
    localStorage.removeItem('access_token')
    localStorage.removeItem('refresh_token')
    delete api.defaults.headers.common.Authorization
    sessionStorage.removeItem('senpai-return-to')
    sessionStorage.removeItem('senpai-session-expired')
    notify('senpai-learning-signed-out')
  }
  const renew = () => {
    if (pending) return pending
    const tokenBeforeLock = localStorage.getItem('access_token')
    const run = async () => {
      const refresh = localStorage.getItem('refresh_token')
      if (!refresh) throw new Error('No refresh credential')
      const { data } = await axios.post(`${api.defaults.baseURL}/auth/refresh`, { refresh_token: refresh }, { timeout: 15000, adapter: api.defaults.adapter })
        .catch(error => {
          if (rejectedLearningSession(error) && localStorage.getItem('refresh_token') === refresh) clearLearningSession(tokenBeforeLock)
          throw error
        })
      // Logout or another login may have completed during this request.
      if (localStorage.getItem('refresh_token') !== refresh) return
      localStorage.setItem('access_token', data.access_token)
      localStorage.setItem('refresh_token', data.refresh_token)
      delete api.defaults.headers.common.Authorization
      notify('senpai-session-renewed')
    }
    pending = (typeof navigator !== 'undefined' && navigator.locks
      ? navigator.locks.request('senpai-refresh', async () => {
        // Another tab may already have refreshed while this tab waited.
        const token = localStorage.getItem('access_token')
        if (token && token !== tokenBeforeLock) return
        await run()
      }).then(() => undefined) : run()).finally(() => { pending = undefined })
    return pending
  }
  function due(token: string) {
    try { return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp * 1000 - Date.now() < 60000 } catch { return false }
  }
  api.interceptors.request.use(async config => {
    const token = localStorage.getItem('access_token')
    if (!authRequest(config.url) && token && due(token) && localStorage.getItem('refresh_token')) {
      try { await renew() } catch (error) { if (!rejectedLearningSession(error)) notify('senpai-session-warning') }
    }
    const current = localStorage.getItem('access_token')
    if (current) config.headers.Authorization = `Bearer ${current}`
    else delete config.headers.Authorization
    return config
  })
  api.interceptors.response.use(response => response, async error => {
    const config = error.config
    const token = localStorage.getItem('access_token')
    if (!config || authRequest(config.url) || !token) throw error
    // Do not replay a request from a previous identity with newer credentials.
    if (config.headers?.Authorization !== `Bearer ${token}`) throw error
    if (rejectedLearningSession(error)) clearLearningSession(token)
    if (error.response?.status !== 401) throw error
    if (!config.__sessionRetried && localStorage.getItem('refresh_token')) {
      const sessionId = localStorage.getItem('refresh_token')!.split('.')[0]
      config.__sessionRetried = true
      try { await renew() } catch (failure) {
        if (rejectedLearningSession(failure)) throw failure
        if (!axios.isAxiosError(failure) || failure.response?.status !== 401) {
          notify('senpai-session-warning')
          throw error
        }
      }
      if (localStorage.getItem('access_token') !== token) {
        if (localStorage.getItem('refresh_token')?.split('.')[0] === sessionId) return api.request(config)
        throw error
      }
    }
    sessionStorage.setItem('senpai-return-to', window.location.pathname + window.location.search + window.location.hash)
    sessionStorage.setItem('senpai-session-expired', '1')
    notify('senpai-session-expired')
    throw error
  })
  return async () => {
    const token = localStorage.getItem('access_token')
    if (token && due(token)) {
      if (localStorage.getItem('refresh_token')) {
        try { await renew() } catch (error) { if (!rejectedLearningSession(error)) notify('senpai-session-warning') }
      } else notify('senpai-session-warning')
    }
  }
}
