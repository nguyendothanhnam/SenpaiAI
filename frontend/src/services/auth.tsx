import { Fragment, createContext, useContext, useEffect, useState, useCallback, useRef, ReactNode } from 'react'
import { api, authAPI, maintainSession, type AvatarSave, type UserAvatar } from './api'
import { useQueryClient } from 'react-query'

interface User extends UserAvatar {
  id: number
  email: string
  username: string
  is_active: boolean
  role?: 'user' | 'admin'
  current_jlpt_level: string
  learning_goals: string[]
  exercise_points: number
  created_at: string
  ui_language?: 'vi' | 'en' | null
  is_library_admin?: boolean
}

interface AuthContextType {
  user: User | null
  login: (email: string, password: string) => Promise<void>
  register: (email: string, username: string, password: string) => Promise<void>
  logout: () => void
  isLoading: boolean
  refreshUser: () => Promise<void>
  saveAvatar: (selection: AvatarSave) => Promise<void>
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [user, setUser] = useState<User | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  const generation = useRef(0)
  const avatarVersion = useRef(0)

  const fetchUser = useCallback(async () => {
    const requestGeneration = generation.current
    const requestAvatarVersion = avatarVersion.current
    try {
      const { data } = await api.get<User>('/auth/me')
      if (requestGeneration === generation.current) {
        setUser(current => {
          if (requestAvatarVersion === avatarVersion.current || !current || current.id !== data.id) return data
          const { avatar_type, avatar_code, avatar_color, avatar_updated_at, avatar_asset_path } = current
          return { ...data, avatar_type, avatar_code, avatar_color, avatar_updated_at, avatar_asset_path }
        })
      }
    } catch (error) {
      // A temporary API or network failure does not invalidate the saved token.
      console.warn('Could not load the current user profile.')
    } finally {
      if (requestGeneration === generation.current) setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    const token = localStorage.getItem('access_token')
    if (token) {
      api.defaults.headers.common['Authorization'] = `Bearer ${token}`
      fetchUser()
    } else {
      setIsLoading(false)
    }
  }, [fetchUser])

  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key !== 'refresh_token' || event.oldValue?.split('.')[0] === event.newValue?.split('.')[0]) return
      ++generation.current
      void queryClient.cancelQueries().then(() => {
        queryClient.clear()
        setUser(null)
        setIsLoading(true)
        if (localStorage.getItem('access_token')) void fetchUser()
        else setIsLoading(false)
      })
    }
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }, [queryClient, fetchUser])

  useEffect(() => {
    function learningSignedOut() {
      ++generation.current
      void queryClient.cancelQueries()
      queryClient.clear()
      setUser(null)
      setIsLoading(false)
    }
    window.addEventListener('senpai-learning-signed-out', learningSignedOut)
    return () => window.removeEventListener('senpai-learning-signed-out', learningSignedOut)
  }, [queryClient])

  useEffect(() => {
    const tick = () => { void maintainSession() }
    const timer = window.setInterval(tick, 30000)
    window.addEventListener('focus', tick)
    return () => { window.clearInterval(timer); window.removeEventListener('focus', tick) }
  }, [])


  const login = async (email: string, password: string) => {
    const requestGeneration = ++generation.current
    const response = await api.post('/auth/login', { email, password })
    if (requestGeneration !== generation.current) return
    const { access_token, refresh_token } = response.data
    if (refresh_token) localStorage.setItem('refresh_token', refresh_token)
    else localStorage.removeItem('refresh_token')
    await queryClient.cancelQueries()
    if (requestGeneration !== generation.current) return
    queryClient.clear()
    
    localStorage.setItem('access_token', access_token)
    api.defaults.headers.common['Authorization'] = `Bearer ${access_token}`
    
    const profile = await api.get<User>('/auth/me')
    if (requestGeneration === generation.current) setUser(profile.data)
  }

  const register = async (email: string, username: string, password: string) => {
    await api.post('/auth/register', { email, username, password })
    await login(email, password)
  }

  const saveAvatar = async (selection: AvatarSave) => {
    const requestGeneration = generation.current
    const response = selection.type === 'upload'
      ? await authAPI.uploadAvatar(selection.file, selection.crop)
      : selection.type === 'initials' && !selection.color
        ? await authAPI.resetAvatar()
        : await authAPI.setAvatar(selection)
    if (requestGeneration === generation.current) {
      ++avatarVersion.current
      setUser(current => current ? { ...current, ...response.data } : current)
    }
  }

  const logout = () => {
    ++generation.current
    if (user) sessionStorage.removeItem(`placement-skipped:${user.id}`)
    const refresh = localStorage.getItem('refresh_token')
    if (refresh) void api.post('/auth/logout', { refresh_token: refresh }).catch(() => undefined)
    localStorage.removeItem('refresh_token')
    localStorage.removeItem('access_token')
    queryClient.clear()
    delete api.defaults.headers.common['Authorization']
    setUser(null)
  }

  return (
    <AuthContext.Provider value={{ user, login, register, logout, isLoading, refreshUser: fetchUser, saveAvatar }}>
      <Fragment key={user?.id ?? "anonymous"}>{children}</Fragment>
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}

