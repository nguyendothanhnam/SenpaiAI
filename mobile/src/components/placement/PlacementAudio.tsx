import { useEffect, useRef, useState } from 'react'
import { AppState, StyleSheet, View } from 'react-native'
import { useAudioPlayer, useAudioPlayerStatus, setAudioModeAsync } from 'expo-audio'
import * as FileSystem from 'expo-file-system/legacy'
import { useTranslation } from 'react-i18next'
import { api, session } from '../../api/services'
import { secureToken } from '../../storage/secureToken'
import { apiConfiguration } from '../../config/env'
import { placementMediaPath, type PlacementQuestion } from '../../features/placement/model'
import { AppText, Button, ErrorNotice, IconButton, Progress } from '../ui'
import { useTheme } from '../../theme/ThemeProvider'
import { getErrorMessage } from '../../utils/getErrorMessage'

function AudioBar({ playing = false, progress = 0, disabled, onPlay, onReload }: {
  playing?: boolean; progress?: number; disabled: boolean; onPlay?: () => void; onReload?: () => void
}) {
  const { t } = useTranslation('mobile')
  const { colors } = useTheme()
  return <View style={[bar.row, { backgroundColor: colors.bgElevated, borderColor: colors.border }]}>
    <IconButton icon={playing ? 'pause' : 'play'} label={t(playing ? 'placement.pauseAudio' : 'placement.playAudio')}
      disabled={disabled || !onPlay} style={[bar.play, { backgroundColor: colors.accent }]} onPress={() => onPlay?.()} />
    <View style={bar.progress}><Progress current={progress} total={100} /></View>
    <IconButton icon="reload-outline" label={t('placement.reloadAudio')} disabled={!onReload} onPress={() => onReload?.()} />
  </View>
}

function Clip({ uri, question, disabled, onReady, reload }: {
  uri: string; question: PlacementQuestion; disabled: boolean; onReady?: (ready: boolean) => void; reload?: () => void
}) {
  const { t } = useTranslation('mobile')
  const player = useAudioPlayer(uri, { updateInterval: 100 }), status = useAudioPlayerStatus(player)
  const [error, setError] = useState(false), pending = useRef(false)
  useEffect(() => { onReady?.(Boolean(status.isLoaded && !status.error && !error)) }, [status.isLoaded,status.error,error,onReady])
  const start = (question.start_ms || 0) / 1000, end = (question.end_ms || 0) / 1000
  useEffect(() => {
    if (status.playing && end > start && status.currentTime >= end) player.pause()
  }, [status.currentTime, status.playing, end, start, player])
  useEffect(() => { if (disabled) player.pause() }, [disabled, player])
  useEffect(() => {
    const listener = AppState.addEventListener('change', state => { if (state !== 'active') player.pause() })
    return () => listener.remove()
  }, [player])
  async function play() {
    if (pending.current) return
    pending.current = true; setError(false)
    try {
      if (status.playing) player.pause()
      else {
        await setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: false, interruptionMode: 'doNotMix' })
        await player.seekTo(start)
        player.play()
      }
    } catch { setError(true) }
    finally { pending.current = false }
  }
  const clipEnd = end > start ? end : status.duration
  const progress = clipEnd > start ? Math.round(100 * Math.max(0, Math.min(1, (status.currentTime - start) / (clipEnd - start)))) : 0
  return <View style={{ gap: 8 }}>
    {reload
      ? <AudioBar playing={status.playing} progress={progress} disabled={disabled || !status.isLoaded} onPlay={() => void play()} onReload={disabled ? undefined : reload} />
      : <Button secondary title={t(status.playing ? 'placement.pauseAudio' : 'placement.playAudio')} disabled={disabled || !status.isLoaded} onPress={() => void play()} />}
    {(error || status.error) && <AppText accessibilityRole="alert">{t('placement.audioError')}</AppText>}
  </View>
}

export function PlacementAudio({ attemptId, question, disabled, audioPath, onReady, compact = false }: {
  attemptId: number; question: PlacementQuestion; disabled: boolean; audioPath?: string; onReady?: (ready: boolean) => void; compact?: boolean
}) {
  const { t, i18n } = useTranslation('placement'), { t: mobile } = useTranslation('mobile')
  const [uri, setUri] = useState(''), [error, setError] = useState<unknown>(), [retry, setRetry] = useState(0)
  const path = audioPath || placementMediaPath(attemptId, question)
  useEffect(() => {
    let alive = true, local = '', download: FileSystem.DownloadResumable | undefined
    let timeout: ReturnType<typeof setTimeout> | undefined
    setUri(''); setError(undefined)
    onReady?.(false)
    void (async () => {
      try {
        if (audioPath) await api.get('/auth/me')
        const token = await secureToken.get(), owner = session.getSnapshot().user?.id
        if (!alive) return
        if (!path || !token || !owner || !FileSystem.cacheDirectory) throw new Error('media unavailable')
        local = `${FileSystem.cacheDirectory}placement-${owner}-${attemptId}-${Math.random().toString(36).slice(2)}.wav`
        download = FileSystem.createDownloadResumable(`${apiConfiguration.url}${path}`, local, { headers: { Authorization: `Bearer ${token}` } })
        timeout = setTimeout(() => { void download?.cancelAsync().catch(() => undefined) }, 20000)
        const result = await download.downloadAsync()
        if (result?.status === 401) await session.expire(token)
        if (!result || result.status !== 200) throw { response: result ? { status: result.status, data: { detail: 'placement_media_unavailable' } } : undefined }
        if (alive && session.getSnapshot().user?.id === owner && await secureToken.get() === token) setUri(local)
      } catch (err) { if (alive) setError(err) }
      finally { clearTimeout(timeout); if (!alive && local) void FileSystem.deleteAsync(local, { idempotent: true }).catch(() => undefined) }
    })()
    return () => { alive = false; clearTimeout(timeout); void download?.cancelAsync().catch(() => undefined); if (local) void FileSystem.deleteAsync(local, { idempotent: true }).catch(() => undefined) }
  }, [path, attemptId, retry, audioPath, onReady])
  const reload = () => setRetry(value => value + 1)
  if (compact && !uri) return <View style={{ gap: 8 }}>
    <AudioBar disabled onReload={error && !disabled ? reload : undefined} />
    <AppText accessibilityRole={error ? 'alert' : undefined}>{error ? getErrorMessage(error, i18n) : t('loadingAudio')}</AppText>
  </View>
  if (error) return <ErrorNotice message={getErrorMessage(error, i18n)} retry={reload} />
  if (!uri) return <AppText>{t('loadingAudio')}</AppText>
  if (compact) return <Clip uri={uri} question={question} disabled={disabled} onReady={onReady} reload={reload} />
  return <View style={{ gap: 8 }}><Clip uri={uri} question={question} disabled={disabled} onReady={onReady} /><Button secondary title={mobile('placement.reloadAudio')} disabled={disabled} onPress={reload} /></View>
}

const bar = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 7, borderWidth: 1, borderRadius: 14, padding: 4 },
  play: { borderRadius: 22 },
  progress: { flex: 1 },
})
