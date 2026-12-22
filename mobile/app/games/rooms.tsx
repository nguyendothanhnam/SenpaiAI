import { Stack, useFocusEffect, useLocalSearchParams, usePreventRemove } from 'expo-router'
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { AccessibilityInfo, Alert, AppState, Clipboard, Keyboard, Share, StyleSheet, View } from 'react-native'
import * as Haptics from 'expo-haptics'
import { useTranslation } from 'react-i18next'
import type { RoomAnswer, RoomCommand } from '@games/room'
import { useAuth } from '../../src/auth/AuthProvider'
import { RoomInput, RoomRound } from '../../src/components/minigames/RoomBoards'
import { RoomCodeCard, RoomResults, RoomRoster, RoomSetup } from '../../src/components/minigames/RoomPresentation'
import { AppText, Button, Card, ErrorNotice, Muted, Screen, Title } from '../../src/components/ui'
import { arenaErrorKey } from '../../src/features/minigames/roomPhaseB'
import {
  activeRoom, canStartRoom, createExpoRoomClient, createRoomCommand, firstCorrectOnReveal, initialRoomSettings, normalizeInviteCode, validInviteCode,
} from '../../src/features/minigames/roomClient'

type Entry = 'choose' | 'create' | 'join'

export default function MinigameRoomRoute() {
  const { t } = useTranslation('common', { keyPrefix: 'roomBattle' })
  const { t: m } = useTranslation('mobile', { keyPrefix: 'battleRooms' })
  const { user, expired } = useAuth()
  const params = useLocalSearchParams<{ mode?: 'create' | 'join'; room?: string }>()
  const [client] = useState(createExpoRoomClient)
  const state = useSyncExternalStore(client.subscribe, client.getState)
  const [entry, setEntry] = useState<Entry>(params.mode === 'join' || params.mode === 'create' ? params.mode : 'choose')
  const [config, setConfig] = useState(initialRoomSettings)
  const [joinCode, setJoinCode] = useState('')
  const [resumeOffer, setResumeOffer] = useState<string | null>(null)
  const [firstCorrect, setFirstCorrect] = useState<number>()
  const [allowExit, setAllowExit] = useState(false)
  const [feedback, setFeedback] = useState<'copied' | 'copyFailed' | 'shareFailed' | null>(null)
  const [reduced, setReduced] = useState(true)
  const [foreground, setForeground] = useState(AppState.currentState !== 'background' && AppState.currentState !== 'inactive')
  const [scrollLocked, lockScroll] = useState(false)

  useEffect(() => client.disconnect, [client])
  useEffect(() => {
    let previous = client.getState().room
    return client.subscribe(() => {
      const room = client.getState().room
      if (room === previous) return
      if (room?.phase === 'reveal' && previous?.phase === 'question') setFirstCorrect(firstCorrectOnReveal(previous, room))
      else if (room?.phase !== 'reveal' || room.match !== previous?.match || room.question?.number !== previous?.question?.number) {
        setFirstCorrect(undefined)
      }
      previous = room
    })
  }, [client])
  useFocusEffect(useCallback(() => {
    const sync = (status: string) => {
      const active = status === 'active' && !expired
      setForeground(active)
      if (!active) lockScroll(false)
      client.setForeground(active)
    }
    sync(AppState.currentState ?? 'active')
    const listener = AppState.addEventListener('change', sync)
    return () => { listener.remove(); lockScroll(false); client.setForeground(false) }
  }, [client, expired]))
  useEffect(() => {
    let alive = true
    void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (alive) setReduced(value) }).catch(() => undefined)
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced)
    return () => { alive = false; listener.remove() }
  }, [])
  useEffect(() => {
    if (!foreground || expired || state.code || state.busy) return
    let alive = true
    void activeRoom().then(code => {
      if (!alive) return
      if (code && params.room === code && !client.getState().error) void client.resume(code)
      else setResumeOffer(code)
    }).catch(() => undefined)
    return () => { alive = false }
  }, [client, expired, foreground, params.room, state.busy, state.code])

  usePreventRemove(!!state.code && !expired && !allowExit, ({ repeat }) => {
    Alert.alert(m('exitTitle'), m('exitMessage'), [
      { text: m('stay'), style: 'cancel' },
      { text: m('exitScreen'), onPress: () => { setAllowExit(true); repeat() } },
    ])
  })

  const { code, room, busy, retry, error, connectionError, warning, connection } = state
  const blocked = busy || retry || !foreground || !!expired
  const connected = connection === 'live' || connection === 'polling'
  const roomBlocked = blocked || !connected
  const arena = room?.game === 'wordsearch' || room?.game === 'battle'
  const arenaError = arena && room.phase === 'question' ? arenaErrorKey(error) : undefined
  const self = room?.players.find(player => player.you)
  const isHost = self?.seat === room?.host
  const question = room?.question
  const selected = question?.selection ?? (state.accepted && state.accepted.round === question?.number ? state.accepted.option : null)

  const run = (command: RoomCommand) => {
    const sent = client.act(command)
    if (sent && command.kind === 'answer' && AppState.currentState === 'active') {
      void Haptics.selectionAsync().catch(() => undefined)
    }
    return sent
  }
  const answer = (value: RoomAnswer) => {
    const current = client.getState().room
    if (!code || !room || !question || current?.phase !== 'question' || current.match !== room.match
      || current.question?.number !== question.number || (current.deadline_ms != null
        && client.estimateServerNow() >= current.deadline_ms + (current.settings?.grace_ms ?? 0))) return false
    if ('pair' in value && (!current.question?.battle?.words.some(tile => tile.id === value.pair.word_id)
      || !current.question?.battle?.meanings.some(tile => tile.id === value.pair.meaning_id))) return false
    return !!run({ kind: 'answer', code, round: question.number, match: room.match, ...value })
  }
  const join = () => {
    if (blocked || !validInviteCode(joinCode)) return
    Keyboard.dismiss()
    setFeedback(null)
    void run({ kind: 'join', code: joinCode })
  }
  const leave = (kind: 'leave' | 'close') => {
    if (!code) return
    Alert.alert(kind === 'close' ? t('closeRoom') : t('leave'), m(kind === 'close' ? 'closeConfirm' : 'leaveConfirm'), [
      { text: m('stay'), style: 'cancel' },
      { text: kind === 'close' ? t('closeRoom') : t('leave'), style: 'destructive', onPress: () => {
        setFeedback(null)
        void run({ kind, code })
      } },
    ])
  }
  const kick = (seat: number, name: string) => {
    if (!code) return
    Alert.alert(m('kickPlayer', { name }), m('kickConfirm'), [
      { text: m('stay'), style: 'cancel' },
      { text: t('kick'), style: 'destructive', onPress: () => void run({ kind: 'kick', code, seat }) },
    ])
  }
  const copy = () => {
    if (!code) return
    try {
      Clipboard.setString(code)
      setFeedback('copied')
    } catch { setFeedback('copyFailed') }
  }
  const share = () => {
    if (!code) return
    void Share.share({ message: m('shareMessage', { code }) }).catch(() => setFeedback('shareFailed'))
  }

  return <>
    <Stack.Screen options={{ headerBackButtonDisplayMode: 'minimal' }} />
    <Screen scrollEnabled={!scrollLocked}>
      {!code && <Title>{m('title')}</Title>}
      {error && !arenaError && <ErrorNotice message={t(`errors.${error}`)} retry={retry && !busy && foreground ? () => void client.retry() : undefined} />}
      {!error && connectionError && connectionError !== 'network' && <ErrorNotice message={t(`errors.${connectionError}`)} />}
      {busy && <AppText accessibilityLiveRegion="polite">{m('sending')}</AppText>}
      {!code && resumeOffer && <Card style={layout.stack}>
        <AppText>{m('resumeMessage', { code: resumeOffer })}</AppText>
        <Button title={m('resume')} disabled={blocked} variant="primary" onPress={() => {
          void client.resume(resumeOffer)
          setResumeOffer(null)
        }} />
      </Card>}
      {!code && <>
        <View style={layout.row}>
          <Button title={t('create')} selected={entry === 'create'} disabled={blocked} onPress={() => setEntry('create')} />
          <Button title={m('enterCode')} selected={entry === 'join'} disabled={blocked} onPress={() => setEntry('join')} />
        </View>
        {entry === 'create' && <RoomSetup settings={config} ceiling={user?.current_jlpt_level}
          disabled={blocked} change={setConfig} create={() => {
            setFeedback(null)
            void run(createRoomCommand(config, user?.current_jlpt_level))
          }} />}
        {entry === 'join' && <Card style={layout.stack}>
          <AppText accessibilityRole="header" style={layout.heading}>{m('enterCode')}</AppText>
          <Muted>{m('codeHint')}</Muted>
          <RoomInput label={t('codeLabel')} value={joinCode} onChangeText={value => setJoinCode(normalizeInviteCode(value))}
            autoCapitalize="characters" autoComplete="off" autoCorrect={false} editable={!blocked}
            returnKeyType="go" onSubmitEditing={join} maxLength={30} />
          {joinCode.length >= 6 && !validInviteCode(joinCode) && <AppText accessibilityRole="alert">{m('invalidCode')}</AppText>}
          <Button title={t('join')} variant="primary" onPress={join} disabled={blocked || !validInviteCode(joinCode)} />
        </Card>}
      </>}
      {code && <>
        <AppText accessibilityLiveRegion="polite">{m(`connection.${connection}`)}</AppText>
        {!room || room.phase === 'lobby' || room.phase === 'finished'
          ? <RoomCodeCard code={code} copy={copy} share={share} />
          : <Muted>{t('roomCode', { code })}</Muted>}
        {feedback && <AppText accessibilityLiveRegion="polite">{m(feedback)}</AppText>}
        {warning && <AppText accessibilityLiveRegion="polite">{t('levelWarning')}</AppText>}
        {room?.phase === 'lobby' && <Card style={layout.stack}>
          <AppText accessibilityRole="header" style={layout.heading}>{t('phase.lobby')}</AppText>
          {room.game && <Muted>{t(`games.${room.game}`)} · {room.level}</Muted>}
          {room.settings && (room.game === 'memory' || room.game === 'missing' || room.game === 'workshop') && <>
            <Muted>{t('lobbyRounds', { count: room.settings.rounds, seconds: room.settings.seconds, max: room.settings.max_players })}</Muted>
            {room.settings.difficulty && <Muted>{t('difficultyLabel')} · {t(`difficulty.${room.settings.difficulty}`)}</Muted>}
          </>}
          <Muted>{t('lobbyHelp')}</Muted>
          {room.game && <Button title={t(self?.ready ? 'unready' : 'ready')} selected={self?.ready} disabled={roomBlocked}
            onPress={() => void run({ kind: 'ready', code, ready: !self?.ready })} />}
          {isHost && <Button title={t('start')} variant="primary" disabled={roomBlocked || !canStartRoom(room)}
            onPress={() => void run({ kind: 'start', code })} />}
        </Card>}
        {room && ['countdown', 'showing', 'question', 'reveal'].includes(room.phase) &&
          <RoomRound room={room} serverNow={state.serverNow} estimateServerNow={client.estimateServerNow}
            foreground={foreground} disabled={roomBlocked} motion={foreground && !reduced && (!arena || connected)}
            arenaError={arenaError} pending={busy || retry} lockScroll={lockScroll}
            selected={selected} firstCorrect={firstCorrect} choose={option => answer({ option })}
            submit={text => answer({ text })} submitTiles={answer} />}
        {room && <RoomRoster room={room} kick={kick} disabled={roomBlocked} motion={foreground && connected && !reduced} />}
        {room?.phase === 'finished' && <RoomResults room={room} disabled={roomBlocked} rematch={() => void run({ kind: 'rematch', code })} />}
        <View style={layout.row}>
          <Button title={t('leave')} disabled={blocked} onPress={() => leave('leave')} />
          {isHost && room?.game && (room.phase === 'lobby' || room.phase === 'finished') &&
            <Button title={t('closeRoom')} disabled={roomBlocked} onPress={() => leave('close')} />}
        </View>
      </>}
    </Screen>
  </>
}

const layout = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  stack: { gap: 12 },
  heading: { fontSize: 18, fontWeight: '700' },
})
