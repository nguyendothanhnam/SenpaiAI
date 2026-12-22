import type { Difficulty, Level } from './types'
import type { Cell } from './wordsearch'

export const roomPath = '/minigames/rooms'
const roomCodePattern = /^[2-9A-HJ-NP-Z]{6}(?:[2-9A-HJ-NP-Z]{2})?$/
export const roomGames = ['falling', 'cipher', 'shiritori', 'memory', 'missing', 'workshop', 'wordsearch', 'battle'] as const
export type RoomGame = typeof roomGames[number]
export type RoomMode = 'reading' | 'meaning' | 'kana' | 'duel' | 'hiragana' | 'katakana'
type RoomStatus = 'lobby' | 'playing' | 'finished' | 'closed'
type RoomPhase = 'lobby' | 'countdown' | 'showing' | 'question' | 'reveal' | 'finished' | 'expired'

export type RoomAnswer = { option: number } | { text: string } | { sequence: string[] } | { cards: number[] }
  | { path: Cell[] } | { pair: { word_id: string; meaning_id: string } }
export type RoomCommand = { kind: 'create'; game?: RoomGame; mode?: RoomMode; level?: Level; rounds?: number; seconds?: number; max_players?: number; difficulty?: Difficulty }
  | { kind: 'join' | 'start' | 'leave' | 'close' | 'rematch'; code: string }
  | { kind: 'ready'; code: string; ready: boolean }
  | { kind: 'kick'; code: string; seat: number }
  | ({ kind: 'answer'; code: string; match?: number; round: number } & RoomAnswer)
export type RoomRequest = RoomCommand & { request_id: string }

export interface RoomPlayer {
  seat: number
  you: boolean
  score: number
  left: boolean
  name?: string | null
  avatar?: { type: 'preset' | 'initials' | 'upload'; code?: string; color?: string; image?: string }
  ready?: boolean
  rank?: number | null
  correct_count?: number
  average_ms?: number | null
  hp?: number
  max_hp?: number
  damage?: number
  combo?: number
  cooldown_until_ms?: number
}

export interface RoomSearchClue { id: string; meaning: string; length: number; claimed: boolean; seat: number | null }
export interface RoomSearch { grid: string[][]; clues: RoomSearchClue[]; reverse: boolean }
export interface RoomBattle { words: { id: string; word: string; reading: string }[]; meanings: { id: string; meaning: string }[] }

export interface RoomQuestion {
  number: number
  prompt: string
  options: string[]
  selection: number | null
  attempts?: number
  clue?: string | null
  hints?: { index: number; kana: string }[]
  reading?: string
  required?: string
  turn_seat?: number
  correct?: number
  first_correct?: number | null
  sequence?: string[]
  memory_grid?: string[]
  answer_length?: number
  eliminated?: boolean
  cards?: string[]
  stroke?: { view_box: string; paths: string[]; choices: string[] }
  search?: RoomSearch
  battle?: RoomBattle
  feedback?: 'correct' | 'wrong'
  solution?: string
  played?: string | null
  verdict?: 'level_locked' | 'already_used' | 'wrong_initial' | 'ends_n' | 'unknown_word' | null
}

export interface RoomSnapshot {
  code: string
  phase: RoomPhase
  version?: number
  status?: RoomStatus
  game?: RoomGame
  mode?: RoomMode
  level?: Level
  match?: number
  settings?: { rounds: number; seconds: number; max_players: number; grace_ms: number; difficulty?: Difficulty }
  server_time_ms: number
  deadline_ms: number | null
  rounds: number
  host: number
  players: RoomPlayer[]
  question: RoomQuestion | null
  winner?: number | null
  recipes?: string[]
  search_results?: RoomSearchClue[]
  finish_reason?: 'completed' | 'timeout' | 'invalid_word' | 'forfeit' | null
  results?: (Pick<RoomQuestion, 'number' | 'prompt' | 'correct' | 'solution' | 'played' | 'verdict'>
    & { answers: { seat: number; correct: boolean; score: number; elapsed_ms: number }[] })[]
}

export interface RoomResponse { code: string; room?: RoomSnapshot | null; warning?: 'level_above_profile' }

export const roomErrors = [
  'room_missing', 'room_started', 'room_expired', 'room_full', 'host_only', 'need_players',
  'round_closed', 'already_answered', 'rate_limited', 'request_conflict', 'session_expired', 'unavailable',
  'active_room', 'join_rate_limited', 'level_locked', 'level_unavailable', 'invalid_mode', 'invalid_settings',
  'not_ready', 'invalid_answer', 'not_your_turn',
] as const
type RoomError = typeof roomErrors[number] | 'network'
export type RoomConnection = 'idle' | 'connecting' | 'live' | 'polling' | 'offline' | 'paused'

export function normalizeRoomCode(value: string) {
  return value.toUpperCase().replace(/[^2-9A-HJ-NP-Z]/g, '').slice(0, 8)
}

export function validRoomCode(value: string) {
  return roomCodePattern.test(value)
}

export function roomSeconds(room: RoomSnapshot, serverNow = room.server_time_ms) {
  return room.deadline_ms === null ? 0 : Math.max(0, Math.ceil((room.deadline_ms - serverNow) / 1000))
}

export function roomStandings(players: RoomPlayer[]) {
  const sorted = [...players].sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || b.score - a.score || a.seat - b.seat)
  return sorted.map(player => ({ ...player, rank: player.rank ?? sorted.findIndex(other => other.score === player.score) + 1 }))
}

export function roomAvatarPhoto(avatar?: RoomPlayer['avatar']) {
  return avatar?.type === 'upload' && avatar.image && /^[A-Za-z0-9+/]+={0,2}$/.test(avatar.image)
    ? `data:image/webp;base64,${avatar.image}`
    : undefined
}

export function roomSocketUrl(apiBase: string, origin: string, code: string) {
  const base = /^https?:\/\//i.test(apiBase) ? apiBase : `${origin.replace(/\/$/, '')}/${apiBase.replace(/^\//, '')}`
  return `${base.replace(/^http/i, 'ws').replace(/\/$/, '')}${roomPath}/${code}/live`
}

export function roomRequestId() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, character => {
    const value = Math.floor(Math.random() * 16)
    return (character === 'x' ? value : (value & 3) | 8).toString(16)
  })
}

export function newerRoom(previous: RoomSnapshot | null, incoming: RoomSnapshot) {
  if (!previous || previous.code !== incoming.code) return true
  const current = previous.version ?? 0
  const next = incoming.version ?? 0
  return next > current || (next === current && incoming.server_time_ms >= previous.server_time_ms)
}

function errorResponse(error: unknown) {
  return (error as { response?: { status?: number; data?: { detail?: unknown } } } | null)?.response
}

function roomError(error: unknown): RoomError {
  const response = errorResponse(error)
  const known = roomErrors.find(key => key === response?.data?.detail)
  if (known) return known
  if (response?.status === 401 || response?.status === 403) return 'session_expired'
  return response ? 'unavailable' : 'network'
}

interface RoomStream {
  receive(room: RoomSnapshot): void
  heartbeat?(): void
  closed(): void
}

interface RoomTransport {
  send(request: RoomRequest): Promise<RoomResponse>
  read(code: string, version?: number): Promise<RoomSnapshot>
  active?(): Promise<{ code: string | null }>
  watch(code: string, stream: RoomStream): () => void
  now(): number
  schedule(task: () => void, delay: number): () => void
  requestId?(): string
}

interface RoomState {
  code: string | null
  room: RoomSnapshot | null
  serverNow: number
  busy: boolean
  retry: boolean
  error: RoomError | null
  connectionError: RoomError | null
  connection: RoomConnection
  warning: RoomResponse['warning']
  accepted: { round: number; option: number } | null
}

const initial: RoomState = {
  code: null, room: null, serverNow: 0, busy: false, retry: false,
  error: null, connectionError: null, connection: 'idle', warning: undefined, accepted: null,
}

export function createRoomClient(transport: RoomTransport) {
  let state = initial
  let pending: RoomRequest | undefined
  let lifetime = 0
  let foreground = true
  let offset = 0
  let stopConnection = () => {}
  const listeners = new Set<() => void>()

  function update(change: Partial<RoomState>) {
    state = { ...state, ...change }
    listeners.forEach(listener => listener())
  }

  function receive(room: RoomSnapshot, received = transport.now(), halfRtt = 0) {
    if (!newerRoom(state.room, room)) return
    const estimate = room.server_time_ms + halfRtt
    offset = estimate - received
    update({ room, serverNow: Math.max(state.serverNow, estimate), connectionError: null,
      ...(state.room?.match !== room.match ? { accepted: null } : {}) })
  }

  function connect(code: string, room?: RoomSnapshot | null) {
    const sameRoom = state.code === code
    stopConnection()
    update({ code, ...(sameRoom ? {} : { room: null, serverNow: 0, accepted: null }), connectionError: null,
      connection: foreground ? 'connecting' : 'paused', error: null })
    if (room) receive(room)
    if (!foreground) return
    let stopped = false
    let reading = false
    let nextRead = -Infinity
    let live = false
    let lastFrame = -Infinity
    let fullRead = !room
    let attempts = 0
    let dialId = 0
    let nextDial = -Infinity
    let connectBy = -Infinity
    let closeSocket = () => {}
    let cancelTick = () => {}
    const connectionError = (reason: RoomError) => {
      if (reason === 'room_missing' || reason === 'session_expired') {
        stopConnection()
        update({ code: null, room: null, accepted: null, error: reason, connectionError: null, connection: 'idle' })
      } else {
        update({ connectionError: reason, connection: 'offline' })
      }
    }
    function failed() {
      if (stopped) return
      live = false
      fullRead = true
      if (state.connection === 'live') update({ connection: 'connecting' })
      nextDial = transport.now() + Math.min(30000, 1000 * (2 ** Math.min(attempts++, 5)))
      nextRead = -Infinity
      connectBy = -Infinity
      ++dialId
      closeSocket()
    }
    function dial(now: number) {
      const current = ++dialId
      connectBy = now + 5000
      closeSocket = transport.watch(code, {
        receive(snapshot) {
          if (stopped || current !== dialId || snapshot.code !== code) return
          attempts = 0
          live = true
          lastFrame = transport.now()
          connectBy = -Infinity
          receive(snapshot)
          if (state.connection !== 'live') update({ connection: 'live' })
        },
        heartbeat() { if (!stopped && current === dialId) lastFrame = transport.now() },
        closed() { if (current === dialId) failed() },
      })
    }
    async function poll() {
      reading = true
      const started = transport.now()
      const version = fullRead ? undefined : state.room?.version
      fullRead = false
      try {
        const snapshot = await transport.read(code, version)
        const received = transport.now()
        // A long poll includes time spent waiting on the server.
        if (!stopped && snapshot.code === code) {
          receive(snapshot, received, Math.min(150, (received - started) / 2))
          if (!live && state.connection !== 'polling') update({ connection: 'polling' })
        }
      } catch (error) {
        if (!stopped && !live) connectionError(roomError(error))
      } finally {
        reading = false
        nextRead = transport.now() + 500
      }
    }
    function tick() {
      if (stopped) return
      const now = transport.now()
      if (live && now - lastFrame > 8500) failed()
      if (!live && connectBy !== -Infinity && now >= connectBy) failed()
      if (!live && connectBy === -Infinity && now >= nextDial) dial(now)
      if (!live && !reading && now >= nextRead) void poll()
      if (state.room?.deadline_ms != null) {
        const estimate = Math.max(state.serverNow, now + offset)
        if (roomSeconds(state.room, estimate) !== roomSeconds(state.room, state.serverNow)) update({ serverNow: estimate })
      }
      cancelTick = transport.schedule(tick, 250)
    }
    stopConnection = () => {
      stopped = true
      closeSocket()
      cancelTick()
    }
    tick()
  }

  async function write(request: RoomRequest) {
    const current = lifetime
    pending = request
    update({ busy: true, retry: false, error: null })
    try {
      const result = await transport.send(request)
      if (current !== lifetime) return
      pending = undefined
      if (request.kind === 'leave' || request.kind === 'close') {
        stopConnection()
        update({ code: null, room: null, connectionError: null, connection: 'idle', accepted: null, warning: undefined })
      } else if (request.kind === 'create' || request.kind === 'join') {
        connect(result.code, result.room)
        update({ warning: result.warning })
      } else {
        if (result.room && result.room.code === state.code) receive(result.room)
        if (request.kind === 'answer' && 'option' in request) update({ accepted: { round: request.round, option: request.option } })
        if (request.kind === 'start' || request.kind === 'rematch') update({ accepted: null })
      }
    } catch (error) {
      if (current !== lifetime) return
      const status = errorResponse(error)?.status
      const retry = !status || status >= 500
      if (!retry) pending = undefined
      update({ error: roomError(error), retry })
    } finally {
      if (current === lifetime) update({ busy: false })
    }
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    getState: () => state,
    estimateServerNow: () => state.room ? Math.max(state.serverNow, transport.now() + offset) : state.serverNow,
    async resume(code?: string) {
      if (!foreground || state.code || state.busy) return
      if (code && validRoomCode(code)) {
        connect(code)
        return
      }
      if (!transport.active) return
      const current = lifetime
      try {
        const { code } = await transport.active()
        if (code && current === lifetime && foreground && !state.code && !state.busy) connect(code)
      } catch { /* Explicit join remains available. */ }
    },
    setForeground(active: boolean) {
      if (active === foreground) return
      foreground = active
      if (!active) {
        stopConnection()
        if (state.code) update({
          connection: 'paused',
          ...(state.room?.question?.sequence ? { room: { ...state.room, question: { ...state.room.question, sequence: undefined } } } : {}),
        })
      } else if (state.code) {
        connect(state.code)
      }
    },
    act(command: RoomCommand) {
      if (foreground && !state.busy && !pending) return write({ ...command, request_id: transport.requestId?.() ?? roomRequestId() })
    },
    retry() {
      if (foreground && !state.busy && pending) return write(pending)
    },
    disconnect() {
      lifetime++
      stopConnection()
      foreground = true
      pending = undefined
      update(initial)
    },
  }
}

export function watchRoom<OpenEvent, MessageEvent extends { data: unknown }, CloseEvent, ErrorEvent>(
  open: () => {
    onopen: ((event: OpenEvent) => unknown) | null
    onmessage: ((event: MessageEvent) => unknown) | null
    onclose: ((event: CloseEvent) => unknown) | null
    onerror: ((event: ErrorEvent) => unknown) | null
    send(value: string): void
    close(): void
  },
  token: () => Promise<string | null>, stream: RoomStream,
) {
  let closed = false
  let socket: ReturnType<typeof open> | undefined
  const fail = () => { if (!closed) stream.closed() }
  void token().then(value => {
    if (closed) return
    if (!value) { fail(); return }
    socket = open()
    socket.onopen = () => { if (!closed) socket?.send(value) }
    socket.onmessage = event => {
      if (closed || typeof event.data !== 'string') return
      try {
        const message = JSON.parse(event.data) as RoomSnapshot | { kind: 'heartbeat'; server_time_ms: number }
        if ('kind' in message && message.kind === 'heartbeat') stream.heartbeat?.()
        else if ('code' in message) stream.receive(message)
      } catch { fail() }
    }
    socket.onclose = fail
    socket.onerror = fail
  }).catch(fail)
  return () => { closed = true; socket?.close() }
}
