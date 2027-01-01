import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowRight, Brain, Feather, Hash, Languages, Link2, LockKeyhole, Minus, Plus, Puzzle, Search, Settings2, Swords, Timer, Users } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { roomAvatarPhoto, roomGames, roomSeconds, roomStandings, type RoomAnswer, type RoomGame, type RoomSnapshot } from '../../../../shared-games/room'
import { availableRoomLevel, createRoomCommand, firstCorrectSeat, memoryPlayerStatus, roomDefaultDifficulty, roomDifficulties, roomLimits, roomQuestionView, roomRecipeWords, roomSettingsForGame, type RoomSettings } from '../../../../shared-games/room-play'
import { memoryDisplayMs } from '../../../../shared-games/memory'
import { LEVELS } from '../../../../shared-games/types'
import { imeConfirmation, roomOptionShortcut } from '../../features/minigames/roomWeb'
import Avatar from '../Avatar'
import { BattleRound, MemoryRound, SearchClues, SearchRound, WorkshopRound } from './RoomArenaBoards'

const roundCounts = Array.from({ length: 10 }, (_, index) => index + 1)
const seconds = Array.from({ length: 24 }, (_, index) => (index + 1) * 5)
const playerCounts = Array.from({ length: 7 }, (_, index) => index + 2)

const roomGameIcons = {
  falling: Languages, cipher: LockKeyhole, shiritori: Link2, memory: Brain,
  missing: Feather, workshop: Puzzle, wordsearch: Search, battle: Swords,
} satisfies Record<RoomGame, typeof Brain>

function RoomChoice({ name, value, checked, disabled, label, select, children }: {
  name: string; value: string; checked: boolean; disabled?: boolean; label?: string; select: () => void; children: ReactNode
}) {
  return <label className="room-setup-choice">
    <input type="radio" name={name} value={value} checked={checked} disabled={disabled} aria-label={label}
      onChange={select} />
    <span className="room-setup-choice-surface">{children}</span>
  </label>
}

function RoomStepper({ name, label, values, value, disabled, change }: {
  name: string; label: string; values: number[]; value: number; disabled: boolean; change: (value: number) => void
}) {
  const { t } = useTranslation('common', { keyPrefix: 'roomBattle' })
  const index = values.indexOf(value)
  const previous = values[index - 1]
  const next = values[index + 1]
  return <div className="room-setup-stepper" role="group" aria-labelledby={name}>
    <span id={name}>{label}</span>
    <div>
      <button type="button" aria-label={t('decreaseSetting', { label })} disabled={disabled || previous === undefined}
        onClick={() => change(previous)}><Minus size={18} aria-hidden="true" /></button>
      <output aria-labelledby={name}>{value}</output>
      <button type="button" aria-label={t('increaseSetting', { label })} disabled={disabled || next === undefined}
        onClick={() => change(next)}><Plus size={18} aria-hidden="true" /></button>
    </div>
  </div>
}

export function RoomSetup({ settings, ceiling, disabled, change, submit }: {
  settings: RoomSettings; ceiling?: string; disabled: boolean; change: (settings: RoomSettings) => void; submit: () => void
}) {
  const { t } = useTranslation('common', { keyPrefix: 'roomBattle' })
  const update = <Key extends keyof RoomSettings>(key: Key, value: RoomSettings[Key]) => change({ ...settings, [key]: value })
  const duel = settings.game === 'shiritori'
  const limits = roomLimits(settings.game)
  const maximum = limits?.maxPlayers ?? 8
  const effective = createRoomCommand(settings, ceiling)
  const rounds = effective.rounds ?? settings.rounds
  const roundSeconds = effective.seconds ?? settings.seconds
  const playerLimit = effective.max_players ?? settings.max_players
  const duration = rounds * roundSeconds
  const minuteCount = Math.floor(duration / 60)
  const secondCount = duration % 60
  const estimate = !minuteCount ? t('durationSeconds', { count: secondCount })
    : secondCount ? t('durationMinutesSeconds', { minutes: minuteCount, seconds: secondCount })
      : t('durationMinutes', { count: minuteCount })
  const GameIcon = roomGameIcons[settings.game]
  const alphabet = settings.game === 'memory' || settings.game === 'wordsearch'
  return <form className="room-setup-layout" onSubmit={event => { event.preventDefault(); if (!disabled) submit() }}>
    <section className="room-battle-panel room-setup-config" aria-labelledby="room-setup-heading">
      <h2 id="room-setup-heading"><Settings2 size={20} aria-hidden="true" />{t('roomConfiguration')}</h2>
      <fieldset className="room-setup-fieldset room-setup-games" disabled={disabled}>
        <legend>{t('gameLabel')}</legend>
        <div className="room-setup-game-grid">
          {roomGames.map(game => {
            const Icon = roomGameIcons[game]
            return <RoomChoice key={game} name="room-game" value={game} checked={game === settings.game}
              select={() => change(roomSettingsForGame(settings, game))}>
              <span className="room-setup-icon"><Icon size={21} aria-hidden="true" /></span>
              <span><strong>{t(`games.${game}`)}</strong><small>{t(`gameDescriptions.${game}`)}</small></span>
            </RoomChoice>
          })}
        </div>
      </fieldset>
      <div className="room-setup-pill-fields">
        <fieldset className="room-setup-fieldset" disabled={disabled}>
          <legend>{t('levelLabel')}</legend>
          <div className="room-setup-pills">
            {LEVELS.map(level => {
              const available = availableRoomLevel(level, ceiling)
              return <RoomChoice key={level} name="room-level" value={level} checked={settings.level === level}
                disabled={!available} label={available ? level : t('lockedLevel', { level })} select={() => update('level', level)}>
                {level}{!available && <LockKeyhole size={13} aria-hidden="true" />}
              </RoomChoice>
            })}
          </div>
        </fieldset>
        {limits && <fieldset className="room-setup-fieldset" disabled={disabled}>
          <legend>{t('difficultyLabel')}</legend>
          <div className="room-setup-pills">
            {roomDifficulties.map(value => <RoomChoice key={value} name="room-difficulty" value={value}
              checked={(settings.difficulty ?? roomDefaultDifficulty) === value} select={() => update('difficulty', value)}>
              {t(`difficulty.${value}`)}
            </RoomChoice>)}
          </div>
        </fieldset>}
        {(settings.game === 'falling' || alphabet) && <fieldset className="room-setup-fieldset" disabled={disabled}>
          <legend>{t(alphabet ? 'alphabetLabel' : 'modeLabel')}</legend>
          <div className="room-setup-pills">
            {alphabet ? (['hiragana', 'katakana'] as const).map(value =>
              <RoomChoice key={value} name="room-alphabet" value={value} checked={(settings.alphabet ?? 'hiragana') === value}
                select={() => update('alphabet', value)}>{t(`alphabet.${value}`)}</RoomChoice>)
              : (['reading', 'meaning'] as const).map(value =>
                <RoomChoice key={value} name="room-mode" value={value} checked={settings.meaning === (value === 'meaning')}
                  select={() => update('meaning', value === 'meaning')}>{t(value)}</RoomChoice>)}
          </div>
        </fieldset>}
      </div>
      <div className="room-setup-steppers">
        <RoomStepper name="room-round-count" label={t(duel ? 'turnPairs' : 'roundCount')} value={rounds} disabled={disabled}
          values={roundCounts.filter(value => !limits || value >= limits.minRounds && value <= limits.maxRounds)}
          change={value => update('rounds', value)} />
        <RoomStepper name="room-round-time" label={t(duel ? 'secondsPerTurn' : 'secondsPerRound')} value={roundSeconds} disabled={disabled}
          values={seconds.filter(value => !limits || value >= limits.minSeconds && value <= limits.maxSeconds)}
          change={value => update('seconds', value)} />
        <RoomStepper name="room-player-limit" label={t('maxPlayers')} value={playerLimit} disabled={disabled || duel}
          values={playerCounts.filter(value => value <= maximum)} change={value => update('max_players', value)} />
      </div>
    </section>
    <aside className="room-battle-panel room-setup-summary" aria-labelledby="room-summary-heading">
      <h2 id="room-summary-heading">{t('roomSummary')}</h2>
      <div className="room-setup-summary-game" aria-live="polite">
        <span className="room-setup-icon"><GameIcon size={25} aria-hidden="true" /></span>
        <div><strong>{t(`games.${settings.game}`)}</strong>
          <div className="room-setup-badges"><span>{effective.level}</span>
            {effective.difficulty && <span>{t(`difficulty.${effective.difficulty}`)}</span>}
          </div>
        </div>
      </div>
      <dl className="room-setup-metrics" aria-live="polite">
        <div><dt><Timer size={18} aria-hidden="true" />{t('estimatedDuration')}</dt><dd>{estimate}</dd></div>
        <div><dt><Users size={18} aria-hidden="true" />{t('maxPlayers')}</dt><dd>{playerLimit}</dd></div>
      </dl>
      <div className="room-setup-submit">
        <button className="room-battle-primary" type="submit" disabled={disabled}>{t('create')}<ArrowRight size={19} aria-hidden="true" /></button>
        <p><Hash size={15} aria-hidden="true" />{t('roomCodeAuto')}</p>
      </div>
    </aside>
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
        const memoryStatus = memoryPlayerStatus(room, player)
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
                {memoryStatus && <small>{t(memoryStatus)}</small>}
                {room.phase === 'lobby' && room.game && !player.left && <small>{t(player.ready ? 'readyStatus' : 'notReady')}</small>}
              </span>
            </span>
          </span>
          {room.phase !== 'lobby' && <strong>{finished ? t('rankScore', player) : t('score', player)}</strong>}
          {player.hp !== undefined && <div className="room-battle-vitals">
            <meter min={0} max={player.max_hp} value={player.hp} aria-label={t('healthOf', { name, hp: player.hp, max: player.max_hp })} />
            <small>{t('health', { hp: player.hp, max: player.max_hp })} · {t('damage', { count: player.damage ?? 0 })}</small>
          </div>}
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

function StrokeDrawing({ viewBox, paths, dashed }: { viewBox: string; paths: string[]; dashed?: string }) {
  return <svg aria-hidden="true" viewBox={viewBox} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
    {paths.map((path, index) => <path key={index} d={path} />)}
    {dashed && <path d={dashed} strokeDasharray="3 5" opacity=".65" />}
  </svg>
}

export function RoomRound({ room, serverNow, estimateServerNow, disabled, selected, firstCorrect, choose, submit, submitTiles, pending = false, arenaError }: {
  room: RoomSnapshot; serverNow: number; disabled: boolean; selected: number | null; firstCorrect?: number
  estimateServerNow?: () => number; pending?: boolean; arenaError?: 'arenaRateLimit' | 'arenaTaken'
  choose: (option: number) => boolean; submit: (text: string) => boolean; submitTiles: (answer: RoomAnswer) => boolean
}) {
  const { t } = useTranslation('common', { keyPrefix: 'roomBattle' })
  const self = room.players.find(player => player.you)
  const shown = roomQuestionView(room, serverNow)
  const question = shown?.question
  const reveal = shown?.revealed
  const falling = !room.game || room.game === 'falling'
  const kana = room.game === 'cipher'
  const stroke = question?.stroke
  const leader = reveal?.firstCorrect ?? firstCorrect
  const blocked = disabled || room.phase !== 'question'
    || (room.deadline_ms !== null && serverNow >= room.deadline_ms + (room.settings?.grace_ms ?? 0))
  const available = !blocked && selected === null ? stroke?.choices.length ?? (falling ? question?.options.length ?? 0 : 0) : 0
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
      {!!question.prompt && <h3 lang={room.game === 'workshop' ? 'vi' : 'ja'}>{kana ? Array.from(question.prompt).join(' ') : question.prompt}</h3>}
      {(question.search || question.battle) && (pending || arenaError || question.feedback) &&
        <p role="status">{t(pending ? 'arenaWaiting' : arenaError ?? (question.feedback === 'correct'
          ? 'arenaCorrect' : question.battle ? 'wrongPair' : 'wrongPath'))}</p>}
      {question.search && <SearchRound room={room} board={question.search} question={question} pending={pending}
        disabled={blocked || pending} submit={submitTiles} />}
      {question.battle && <>
        {self?.hp === 0 && <p role="status">{t('eliminated')}</p>}
        {room.phase === 'question' && self?.hp !== 0 && <p>{t('combo', { count: self?.combo ?? 0 })}</p>}
        <BattleRound room={room} board={question.battle}
          disabled={blocked || pending || self?.hp === 0 || serverNow < (self?.cooldown_until_ms ?? 0)} submit={submitTiles} />
      </>}
      {question.eliminated && <p role="status">{t('eliminated')}</p>}
      {room.game === 'memory' && (room.phase === 'question' || room.phase === 'showing') &&
        <MemoryRound question={question} showing={room.phase === 'showing'} disabled={blocked || pending} deadline={room.deadline_ms}
          slotMs={memoryDisplayMs(room.level ?? 'N5', room.settings?.difficulty ?? 'normal')}
          serverNow={serverNow} estimateServerNow={estimateServerNow} submit={submitTiles} />}
      {room.game === 'workshop' && room.phase === 'question' &&
        <WorkshopRound question={question} disabled={blocked || pending} submit={submitTiles} />}
      {stroke && <>
        <div className="room-battle-glyph" role="img" aria-label={t('missingGlyph')}>
          <StrokeDrawing viewBox={stroke.view_box} paths={stroke.paths}
            dashed={reveal?.correct === undefined ? undefined : stroke.choices[reveal.correct]} /></div>
        <div className="room-battle-options room-battle-strokes">{stroke.choices.map((path, index) =>
          <button key={index} type="button" aria-pressed={(reveal?.correct ?? selected) === index}
            aria-label={t('strokeOption', { index: index + 1 })} aria-keyshortcuts={String(index + 1)}
            disabled={blocked || selected !== null} onClick={() => choose(index)}>
            <kbd aria-hidden="true">{index + 1}</kbd><StrokeDrawing viewBox={stroke.view_box} paths={[path]} />
          </button>)}</div>
        {room.phase === 'question' && <p role="status">{t(selected === null ? 'shortcutHint' : 'submitted')}</p>}
        {reveal?.correct !== undefined && <p role="status">{t('strokeCorrect', { index: reveal.correct + 1 })}</p>}
      </>}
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
      {reveal && leader !== undefined && <p role="status">{t('firstCorrect', {
        name: room.players.find(player => player.seat === leader)?.name ?? t('player', { number: leader }),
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
    {room.finish_reason && <p>{t(room.game === 'memory' && room.finish_reason === 'completed' ? 'memoryFinished'
      : (room.game === 'battle' || room.game === 'wordsearch') && room.finish_reason === 'timeout' ? 'arenaTimeout' : `finish.${room.finish_reason}`)}</p>}
    {!!last?.verdict && <p role="status">{t(`verdict.${last.verdict}`)}</p>}
    <p>{t('noGold')}</p>
    {!!room.recipes?.length && <p>{t('discoveredRecipes')} <span lang="ja">{roomRecipeWords(room.recipes).map(word => word.word).join(' · ')}</span></p>}
    {room.search_results && <SearchClues clues={room.search_results} room={room} />}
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
          const finishers = room.game === 'workshop' ? round.answers.filter(answer => answer.correct) : []
          return <tr key={round.number}>
            <th scope="row">{t('roundLabel', { number: round.number })} <span lang={room.game === 'workshop' ? 'vi' : 'ja'}>{round.prompt}</span>
              {!!finishers.length && <div className="room-battle-finish-order">
                <strong>{t('finishOrder')}</strong>
                <ol>{finishers.map(finisher => <li key={finisher.seat}>{name(finisher.seat)}</li>)}</ol>
              </div>}</th>
            {room.players.map(player => {
              const score = round.answers.find(answer => answer.seat === player.seat)
              return <td key={player.seat}>{score ? t('score', score) : t('noAttempt')}
                {room.game !== 'workshop' && player.seat === first && <small>{t('firstCorrect', { name: name(player.seat) })}</small>}</td>
            })}
          </tr>
        })}</tbody>
      </table>
    </div>}
  </section>
}
