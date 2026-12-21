import { useEffect, useRef } from 'react'
import { Alert, AppState } from 'react-native'
import { router, usePathname, useRootNavigationState } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { activeRoom } from '../../features/minigames/roomClient'

export function RoomResumePrompt() {
  const pathname = usePathname()
  const ready = !!useRootNavigationState()?.key
  const { t } = useTranslation('mobile', { keyPrefix: 'battleRooms' })
  const offered = useRef<string | null>(null)
  const checked = useRef(false)
  useEffect(() => {
    if (!ready || pathname === '/' || pathname === '/games/rooms' || pathname === '/placement') return
    let alive = true
    let checking = false
    const check = async (refresh = false) => {
      if (checking || (!refresh && checked.current) || AppState.currentState !== 'active') return
      checking = true
      try {
        const code = await activeRoom()
        if (!alive || AppState.currentState !== 'active') return
        checked.current = true
        if (code === offered.current) return
        offered.current = code
        if (!code) return
        Alert.alert(t('resumeTitle'), t('resumeMessage', { code }), [
          { text: t('later'), style: 'cancel' },
          { text: t('resume'), onPress: () => {
            if (alive) router.push({ pathname: '/games/rooms', params: { room: code } })
          } },
        ])
      } catch { /* The room page can check again after the network returns. */ }
      finally { checking = false }
    }
    void check()
    const state = AppState.addEventListener('change', status => { if (status === 'active') void check(true) })
    return () => { alive = false; state.remove() }
  }, [pathname, ready, t])
  return null
}
