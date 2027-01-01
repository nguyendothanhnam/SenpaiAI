import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ArrowLeft, Copy, DoorOpen, Share2, Users } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { validRoomCode, type RoomAnswer } from '../../../shared-games/room'
import {
  arenaErrorKey, availableRoomLevel, canStartRoom, createRoomCommand, firstCorrectOnReveal, initialRoomSettings, normalizeInviteCode,
} from '../../../shared-games/room-play'
import { RoomResults, RoomRoster, RoomRound, RoomSetup } from '../components/minigames/RoomPanels'
import { activeBrowserRoom, createBrowserRoomClient, roomInviteUrl } from '../features/minigames/roomWeb'
import { useAuth } from '../services/auth'
import '../components/minigames/room.css'

type Entry = 'create' | 'join'
type ShareStatus = 'copied' | 'inviteCopied' | 'copyManually' | 'shareFailed'

export default function MinigameRoom() {
  const { t } = useTranslation('common', { keyPrefix: 'roomBattle' })
  const { user } = useAuth()
  const [search] = useSearchParams()
  const entry: Entry = search.get('mode') === 'join' || search.has('code') ? 'join' : 'create'
  const [client] = useState(createBrowserRoomClient)
  const state = useSyncExternalStore(client.subscribe, client.getState, client.getState)
  const { code, room, busy, retry, error, connectionError, accepted, serverNow, warning, connection } = state
  const [resumeOffer, setResumeOffer] = useState<string | null>(null)
  const [joinEdit, setJoinEdit] = useState<{ link: string; value: string }>()
  const [settings, setSettings] = useState(initialRoomSettings)
  const [firstCorrect, setFirstCorrect] = useState<number>()
  const [feedback, setFeedback] = useState<{ code: string; status: ShareStatus; link?: string }>()
  const codeElement = useRef<HTMLSpanElement>(null)
  const inviteFromUrl = normalizeInviteCode((search.get('code') ?? '').slice(0, 30))
  const invite = joinEdit?.link === inviteFromUrl ? joinEdit.value : inviteFromUrl
  const self = room?.players.find(player => player.you)
  const isHost = !!room && self?.seat === room.host
  const question = room?.question
  const selected = question?.selection ?? (accepted?.round === question?.number ? accepted?.option ?? null : null)
  const disabled = busy || retry
  const roomDisabled = disabled || (connection !== 'live' && connection !== 'polling')
  const arena = room?.game === 'wordsearch' || room?.game === 'battle'
  const arenaError = arena && room.phase === 'question' ? arenaErrorKey(error) : undefined

  useEffect(() => {
    let previous = client.getState().room
    const unsubscribe = client.subscribe(() => {
      const current = client.getState().room
      if (current === previous) return
      if (current?.phase === 'reveal' && previous?.phase === 'question') setFirstCorrect(firstCorrectOnReveal(previous, current))
      else if (current?.phase !== 'reveal' || current.match !== previous?.match || current.question?.number !== previous?.question?.number) {
        setFirstCorrect(undefined)
      }
      previous = current
    })
    const foreground = () => client.setForeground(document.visibilityState !== 'hidden')
    foreground()
    document.addEventListener('visibilitychange', foreground)
    return () => {
      unsubscribe()
      document.removeEventListener('visibilitychange', foreground)
      client.disconnect()
    }
  }, [client])

  useEffect(() => {
    if (code || busy) return
    let alive = true
    void activeBrowserRoom().then(active => { if (alive) setResumeOffer(active) }).catch(() => undefined)
    return () => { alive = false }
  }, [code, busy])

  const answer = useCallback((value: RoomAnswer) => {
    const current = client.getState()
    const active = current.room
    if (!code || current.code !== code || !question || active?.phase !== 'question' || active.match !== room?.match
        || active.question?.number !== question.number || (current.connection !== 'live' && current.connection !== 'polling')
        || (active.deadline_ms !== null && client.estimateServerNow() >= active.deadline_ms + (active.settings?.grace_ms ?? 0))) return false
    if ('pair' in value && (!active.question.battle?.words.some(tile => tile.id === value.pair.word_id)
      || !active.question.battle.meanings.some(tile => tile.id === value.pair.meaning_id))) return false
    return !!client.act({ kind: 'answer', code, match: active.match, round: question.number, ...value })
  }, [client, code, question, room?.match])
  const option = useCallback((value: number) => answer({ option: value }), [answer])

  const leave = (kind: 'leave' | 'close') => {
    if (code && window.confirm(t(kind === 'leave' ? 'leaveConfirm' : 'closeConfirm'))) void client.act({ kind, code })
  }
  const kick = (seat: number, name: string) => {
    if (code && window.confirm(t('kickConfirm', { name }))) void client.act({ kind: 'kick', code, seat })
  }
  async function copy() {
    if (!code) return
    try {
      await navigator.clipboard.writeText(code)
      setFeedback({ code, status: 'copied' })
    } catch {
      if (codeElement.current) {
        const range = document.createRange()
        range.selectNodeContents(codeElement.current)
        const selection = window.getSelection()
        selection?.removeAllRanges()
        selection?.addRange(range)
      }
      setFeedback({ code, status: 'copyManually' })
    }
  }
  async function share() {
    if (!code) return
    const link = roomInviteUrl(window.location.href, code)
    try {
      if (navigator.share) await navigator.share({ title: t('playWithFriends'), text: t('shareMessage', { code }), url: link })
      else {
        await navigator.clipboard.writeText(link)
        setFeedback({ code, status: 'inviteCopied' })
      }
    } catch (error: unknown) {
      if (!(error instanceof Error && error.name === 'AbortError')) setFeedback({ code, status: 'shareFailed', link })
    }
  }

  const showLevelWarning = room?.level ? !availableRoomLevel(room.level, user?.current_jlpt_level) : !!warning
  return <div className="room-battle">
    <Link className="room-battle-back" to="/games" onClick={event => {
      if (code && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey && !window.confirm(t('exitConfirm'))) event.preventDefault()
    }}><ArrowLeft size={18} aria-hidden="true" />{t('back')}</Link>
    <header className="room-battle-header">
      <div className="room-battle-title">
        <div><h1><Users aria-hidden="true" />{t('playWithFriends')}</h1><p>{t('description')}</p></div>
        {code && <p className="room-battle-connection" data-connection={connection} role="status">{t(`connection.${connection}`)}</p>}
      </div>
      {!code && <nav className="room-battle-switch" aria-label={t('playWithFriends')}>
        <Link to="?mode=create" aria-current={entry === 'create' ? 'page' : undefined}>{t('create')}</Link>
        <Link to="?mode=join" aria-current={entry === 'join' ? 'page' : undefined}>{t('enterCode')}</Link>
      </nav>}
    </header>
    {busy && !arena && <p role="status">{t('sending')}</p>}
    {((error && !arenaError) || (connectionError && connectionError !== 'network')) &&
      <div className="room-battle-alert" role="alert">
        <p>{t(`errors.${error ?? connectionError}`)}</p>
        {retry && <button type="button" disabled={busy} onClick={() => void client.retry()}>{t('retry')}</button>}
      </div>}
    {showLevelWarning && <p role="status" className="room-battle-alert">{t('levelWarning')}</p>}
    {!code && <>
      {resumeOffer && <section className="room-battle-panel room-battle-resume">
        <p>{t('resumeMessage', { code: resumeOffer })}</p>
        <button type="button" className="room-battle-primary" disabled={disabled} onClick={() => {
          void client.resume(resumeOffer)
          setResumeOffer(null)
        }}>{t('resume')}</button>
      </section>}
      {entry === 'create' ? <RoomSetup settings={settings} ceiling={user?.current_jlpt_level} disabled={disabled} change={setSettings}
        submit={() => void client.act(createRoomCommand(settings, user?.current_jlpt_level))} />
        : <form className="room-battle-panel" onSubmit={event => {
          event.preventDefault()
          if (!disabled && validRoomCode(invite)) {
            void client.act({ kind: 'join', code: invite })
          }
        }}>
          <h2>{t('enterCode')}</h2>
          <p id="room-code-guide">{t('codeHint')}</p>
          <div className="room-battle-join">
            <label htmlFor="room-code">{t('codeLabel')}</label>
            <input id="room-code" className="room-battle-code-input" value={invite} maxLength={30}
              aria-describedby="room-code-guide" autoCapitalize="characters" autoComplete="off" spellCheck={false}
              onChange={event => setJoinEdit({ link: inviteFromUrl, value: normalizeInviteCode(event.target.value) })} />
            <button className="room-battle-primary" type="submit" disabled={disabled || !validRoomCode(invite)}>{t('join')}</button>
          </div>
          {invite.length >= 6 && !validRoomCode(invite) && <p role="alert">{t('invalidCode')}</p>}
        </form>}
    </>}
    {code && <>
      <section className="room-battle-panel room-battle-invite">
        <div><h2>{t('codeLabel')}</h2><span className="room-battle-code" ref={codeElement}>{code}</span></div>
        <div className="room-battle-actions">
          <button type="button" onClick={() => void copy()}><Copy size={16} aria-hidden="true" />{t('copy')}</button>
          <button type="button" onClick={() => void share()}><Share2 size={16} aria-hidden="true" />{t('share')}</button>
          <button type="button" disabled={disabled} onClick={() => leave('leave')}><DoorOpen size={16} aria-hidden="true" />{t('leave')}</button>
        </div>
        {feedback?.code === code && <div className="room-battle-invite-feedback" role="status">
          <p>{t(feedback.status)}</p>
          {feedback.link && <input readOnly aria-label={t('inviteLink')} value={feedback.link} onFocus={event => event.target.select()} />}
        </div>}
      </section>
      {!room ? <p role="status">{t('loading')}</p> : <div className="room-battle-grid">
        <div className="room-battle-main">
          {room.phase === 'lobby' && <section className="room-battle-panel">
            <h2>{t('phase.lobby')}</h2>
            {room.game && <p>{t(`games.${room.game}`)} · {room.level}</p>}
            {room.settings && <p>{t(room.game === 'shiritori' ? 'lobbyTurns' : 'lobbyRounds', {
              count: room.settings.rounds, seconds: room.settings.seconds, max: room.settings.max_players,
            })}</p>}
            {room.settings?.difficulty && <p>{t('difficultyLabel')} · {t(`difficulty.${room.settings.difficulty}`)}</p>}
            <p>{t('lobbyHelp')}</p>
            <div className="room-battle-actions">
              {room.game && <button type="button" aria-pressed={self?.ready} disabled={roomDisabled}
                onClick={() => void client.act({ kind: 'ready', code, ready: !self?.ready })}>{t(self?.ready ? 'unready' : 'ready')}</button>}
              {isHost && <button type="button" className="room-battle-primary" disabled={roomDisabled || !canStartRoom(room)}
                onClick={() => void client.act({ kind: 'start', code })}>{t('start')}</button>}
              {isHost && room.game && <button type="button" disabled={roomDisabled} onClick={() => leave('close')}>{t('closeRoom')}</button>}
            </div>
          </section>}
          {['countdown', 'showing', 'question', 'reveal'].includes(room.phase) && <RoomRound room={room} serverNow={serverNow}
            estimateServerNow={client.estimateServerNow} pending={busy || retry} arenaError={arenaError}
            disabled={roomDisabled} selected={selected} firstCorrect={firstCorrect} choose={option} submit={text => answer({ text })} submitTiles={answer} />}
          {room.phase === 'finished' && <RoomResults room={room} rematch={isHost && room.game && !roomDisabled
            ? () => void client.act({ kind: 'rematch', code }) : undefined} />}
          {room.phase === 'finished' && isHost && room.game && <button type="button" disabled={roomDisabled}
            onClick={() => leave('close')}>{t('closeRoom')}</button>}
          {room.phase === 'expired' && <p role="status">{t('phase.expired')}</p>}
        </div>
        <RoomRoster room={room} kick={kick} canKick={!!room.game && isHost && !roomDisabled && (room.phase === 'lobby' || room.phase === 'finished')} />
      </div>}
    </>}
  </div>
}
