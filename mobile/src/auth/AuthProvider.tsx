import React, { createContext, useContext, useEffect, useSyncExternalStore, type PropsWithChildren } from 'react'
import { session, api } from '../api/services'
import { AppState } from 'react-native'
import type { SessionSnapshot } from './session'

const AuthContext = createContext<SessionSnapshot | null>(null)

export function AuthProvider({ children }: PropsWithChildren) {
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot)
  useEffect(() => {
    void session.restore()
    const tick = () => { if (AppState.currentState === 'active') void api.maintainSession() }
    const timer = setInterval(tick, 30000)
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') tick() })
    return () => { clearInterval(timer); subscription.remove() }
  }, [])
  return <AuthContext.Provider value={snapshot}><React.Fragment key={snapshot.user?.id ?? "anonymous"}>{children}</React.Fragment></AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('AuthProvider is missing')
  return { ...context, login: session.login, register: session.register, logout: session.logout, retry: session.restore }
}
