import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { roomAvatarPhoto, roomGames, roomSeconds, roomStandings, type RoomSnapshot } from '../../../../shared-games/room'
import { availableRoomLevel, firstCorrectSeat, roomQuestionView, type RoomSettings } from '../../../../shared-games/room-play'
import { LEVELS } from '../../../../shared-games/types'
import { imeConfirmation, roomOptionShortcut } from '../../features/minigames/roomWeb'
import Avatar from '../Avatar'

const roundCounts = Array.from({ length: 10 }, (_, index) => index + 1)
const seconds = Array.from({ length: 24 }, (_, index) => (index + 1) * 5)
const playerCounts = Array.from({ length: 7 }, (_, index) => index + 2)

export function RoomSetup({ settings, ceiling, disabled, change, submit }: {
  settings: RoomSettings; ceiling?: string; disabled: boolean; change: (settings: RoomSettings) => void; submit: () => void
}) {
  const { t } = useTranslation('common', { keyPrefix: 'roomBattle' })
  const update = <Key extends keyof RoomSettings>(key: Key, value: RoomSettings[Key]) => change({ ...settings, [key]: value })
  const duel = settings.game === 'shiritori'
  return <form className="room-battle-panel" onSubmit={event => { event.preventDefault(); if (!disabled) submit() }}>
    <h2>{t('create')}</h2>
    <div className="room-battle-settings">
      <label>{t('gameLabel')}<select value={settings.game} disabled={disabled}
        onChange={event => update('game', event.target.value as RoomSettings['game'])}>
        {roomGames.map(game => <option key={game} value={game}>{t(`games.${game}`)}</option>)}
      </select></label>
      <label>{t('levelLabel')}<select value={settings.level} disabled={disabled}
        onChange={event => update('level', event.target.value as RoomSettings['level'])}>
        {LEVELS.map(level => {
          const available = availableRoomLevel(level, ceiling)
          return <option key={level} value={level} disabled={!available}>{available ? level : t('lockedLevel', { level })}</option>
        })}
      </select></label>
      {settings.game === 'falling' && <label>{t('modeLabel')}<select value={settings.meaning ? 'meaning' : 'reading'} disabled={disabled}
        onChange={event => update('meaning', event.target.value === 'meaning')}>
        <option value="reading">{t('reading')}</option><option value="meaning">{t('meaning')}</option>
      </select></label>}
      <label>{t(duel ? 'turnPairs' : 'roundCount')}<select value={settings.rounds} disabled={disabled}
        onChange={event => update('rounds', Number(event.target.value))}>
        {roundCounts.map(value => <option key={value}>{value}</option>)}
      </select></label>
      <label>{t(duel ? 'secondsPerTurn' : 'secondsPerRound')}<select value={settings.seconds} disabled={disabled}
        onChange={event => update('seconds', Number(event.target.value))}>
        {seconds.map(value => <option key={value}>{value}</option>)}
      </select></label>
      <label>{t('maxPlayers')}<select value={duel ? 2 : settings.max_players} disabled={disabled || duel}
        onChange={event => update('max_players', Number(event.target.value))}>
        {playerCounts.map(value => <option key={value}>{value}</option>)}
      </select></label>
    </div>
    <button className="room-battle-primary" type="submit" disabled={disabled}>{t('create')}</button>
  </form>
}

export function RoomRoster({ room, canKick, kick }: {
  room: RoomSnapshot; canKick: boolean; kick: (seat: number, name: string) => void
}) {
  const { t } = useTranslation('common', { keyPrefix: 'roomBattle' })
  const finished = room.phase === 'finished'
  return <section className="room-battle-panel room-battle-roster" aria-labelledby="room-players">
    <h2 id="room-players">{t(finished ? 'results' : 'players')}</h2>
    <ul className="room-battle-players">
      {roomStandings(room.players).map(player => {
        const name = player.name ?? t('player', { number: player.seat })
        const avatar = player.avatar
        const photo = roomAvatarPhoto(avatar)
        return <li key={player.seat}>
          <span className="room-battle-player">
            {photo ? <img className="room-battle-avatar" src={photo} alt="" /> : <Avatar size="small" decorative user={{
              username: name, avatar_type: avatar?.type, avatar_color: avatar?.color,
              avatar_asset_path: avatar?.code ? `/avatars/${avatar.code}.webp` : null,
            }} />}
            <span><strong>{name}</strong>{player.you && <small>{t('you')}</small>}
              <span className="room-battle-player-meta">
                {room.host === player.seat && <small>{t('host')}</small>}
                <small>{t(player.left ? 'left' : 'inRoom')}</small>
                {room.phase === 'lobby' && room.game && !player.left && <small>{t(player.ready ? 'readyStatus' : 'notReady')}</small>}
              </span>
            </span>
          </span>
          {room.phase !== 'lobby' && <strong>{finished ? t('rankScore', player) : t('score', player)}</strong>}
          {canKick && !player.you && !player.left && <button type="button" aria-label={t('kickPlayer', { name })}
            onClick={() => kick(player.seat, name)}>{t('kick')}</button>}
        </li>
      })}
    </ul>
  </section>
}

function JapaneseAnswerForm({ disabled, submit }: { disabled: boolean; submit: (text: string) => boolean }) {
  const { t } = useTranslation('common', { keyPrefix: 'roomBattle' })
  const [text, setText] = useState('')
  const ime = useRef({ composing: false, enter: false })
  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (disabled || ime.current.composing || ime.current.enter || !text.trim()) return
    if (submit(text.trim())) setText('')
  }
  return <form className="room-battle-join room-battle-answer" onSubmit={send}>
    <label htmlFor="room-answer">{t('answerLabel')}</label>
    <input id="room-answer" name="answer" lang="ja" inputMode="text" dir="auto" value={text} disabled={disabled}
      onChange={event => setText(event.target.value)} maxLength={40} autoComplete="off" spellCheck={false}
      onCompositionStart={() => { ime.current.composing = true }}
      onCompositionEnd={() => { ime.current.composing = false }}
      onKeyDown={event => {
        if (event.key === 'Enter') ime.current.enter = imeConfirmation(event.nativeEvent, ime.current.composing)
      }}
      onKeyUp={event => { if (event.key === 'Enter') ime.current.enter = false }}
      onBlur={() => { ime.current.enter = false }} />
    <button type="submit" className="room-battle-primary" disabled={disabled || !text.trim()}>{t('submit')}</button>
  </form>
}

export function RoomRound({ room, serverNow, disabled, selected, firstCorrect, choose, submit }: {
  room: RoomSnapshot; serverNow: number; disabled: boolean; selected: number | null; firstCorrect?: number
  choose: (option: number) => boolean; submit: (text: string) => boolean
}) {
  const { t } = useTranslation('common', { keyPrefix: 'roomBattle' })
  const self = room.players.find(player => player.you)
  const shown = roomQuestionView(room)
  const question = shown?.question
  const reveal = shown?.revealed
  const falling = !room.game || room.game === 'falling'
  const kana = room.game === 'cipher'
  const blocked = disabled || room.phase !== 'question'
    || (room.deadline_ms !== null && serverNow >= room.deadline_ms + (room.settings?.grace_ms ?? 0))
  const available = falling && !blocked && selected === null ? question?.options.length ?? 0 : 0
  useEffect(() => {
    if (!available) return
    const handle = (event: KeyboardEvent) => {
      const option = roomOptionShortcut(event, available)
      if (option !== undefined && choose(option)) event.preventDefault()
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  }, [available, choose])
  return <section className="room-battle-panel room-battle-arena" aria-labelledby="room-round-heading">
    <div className="room-battle-bar">
      <h2 id="room-round-heading" aria-live="polite">{room.phase === 'question' && room.game ? t(`play.${room.game}`) : t(`phase.${room.phase}`)}</h2>
      <span className="room-battle-time" role="timer">{t('seconds', { count: roomSeconds(room, serverNow) })}</span>
    </div>
    {question && <div className="room-battle-question" key={`${room.match}:${question.number}`}>
      <p>{t('round', { number: question.number, total: room.rounds })}</p>
      <h3 lang="ja">{kana ? Array.from(question.prompt).join(' ') : question.prompt}</h3>
      {!!question.reading && <p lang="ja">{question.reading}</p>}
      {!!question.clue && <p lang="vi">{question.clue}</p>}
      {question.hints?.map(hint => <p key={hint.index}>{t('kanaHint', { position: hint.index + 1, kana: hint.kana })}</p>)}
      {question.required && <p role="status">{question.turn_seat === self?.seat
        ? t('yourTurn', { kana: question.required })
        : t('turnOf', { name: room.players.find(player => player.seat === question.turn_seat)?.name
          ?? t('player', { number: question.turn_seat }), kana: question.required })}</p>}
      {falling && <>
        <div className="room-battle-options">
          {question.options.map((option, index) => <button type="button" key={option}
            aria-pressed={selected === index} aria-keyshortcuts={String(index + 1)}
            disabled={blocked || selected !== null} onClick={() => choose(index)}>
            <kbd aria-hidden="true">{index + 1}</kbd><span lang={room.mode === 'meaning' ? 'vi' : 'ja'}>{option}</span>
          </button>)}
        </div>
        {room.phase === 'question' && (selected !== null ? <p role="status">{t('submitted')}</p> : <p>{t('shortcutHint')}</p>)}
      </>}
      {kana && room.phase === 'question' && <p>{t('attempts', { count: Math.max(0, 3 - (question.attempts ?? 0)) })}</p>}
      {room.phase === 'question' && (kana || (room.game === 'shiritori' && question.turn_seat === self?.seat)) &&
        <JapaneseAnswerForm disabled={blocked || (kana ? (question.attempts ?? 0) >= 3 : !!question.attempts)} submit={submit} />}
      {!!reveal?.answer && <p role="status">{t('correctReading')} <strong lang={room.mode === 'meaning' ? 'vi' : 'ja'}>{reveal.answer}</strong></p>}
      {!!reveal?.verdict && <p role="status">{t(`verdict.${reveal.verdict}`)}</p>}
      {reveal && firstCorrect !== undefined && <p role="status">{t('firstCorrect', {
        name: room.players.find(player => player.seat === firstCorrect)?.name ?? t('player', { number: firstCorrect }),
      })}</p>}
    </div>}
  </section>
}

export function RoomResults({ room, rematch }: { room: RoomSnapshot; rematch?: () => void }) {
  const { t } = useTranslation('common', { keyPrefix: 'roomBattle' })
  if (room.phase !== 'finished') return null
  const self = room.players.find(player => player.you)
  const name = (seat: number) => room.players.find(player => player.seat === seat)?.name ?? t('player', { number: seat })
  const results = room.results ?? []
  const last = results[results.length - 1]
  return <section className="room-battle-panel" aria-labelledby="room-finished">
    <div className="room-battle-bar">
      <h2 id="room-finished">{t('phase.finished')}</h2>
      {rematch && <button type="button" className="room-battle-primary" onClick={rematch}>{t('rematch')}</button>}
    </div>
    {room.winner != null && <p role="status">{t('winner', { name: name(room.winner) })}</p>}
    {room.finish_reason && <p>{t(`finish.${room.finish_reason}`)}</p>}
    {!!last?.verdict && <p role="status">{t(`verdict.${last.verdict}`)}</p>}
    <p>{t('noGold')}</p>
    {self?.correct_count !== undefined && <section className="room-battle-stats" aria-label={t('yourStats')}>
      <strong>{t('yourStats')}</strong>
      <span>{t('correctCount', { count: self.correct_count })}</span>
      {self.average_ms != null && <span>{t('averageMs', { value: self.average_ms })}</span>}
    </section>}
    {!!results.length && <div className="room-battle-scroll" tabIndex={0} role="region" aria-label={t('roundScores')}>
      <table>
        <caption>{t('roundScores')}</caption>
        <thead><tr><th scope="col">{t('roundColumn')}</th>
          {room.players.map(player => <th scope="col" key={player.seat}>{name(player.seat)}</th>)}</tr></thead>
        <tbody>{results.map(round => {
          const first = firstCorrectSeat(room, round.number)
          return <tr key={round.number}>
            <th scope="row">{t('roundLabel', { number: round.number })} <span lang="ja">{round.prompt}</span></th>
            {room.players.map(player => {
              const score = round.answers.find(answer => answer.seat === player.seat)
              return <td key={player.seat}>{score ? t('score', score) : t('noAttempt')}
                {player.seat === first && <small>{t('firstCorrect', { name: name(player.seat) })}</small>}</td>
            })}
          </tr>
        })}</tbody>
      </table>
    </div>}
  </section>
}
