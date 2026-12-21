import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import React, { useEffect } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { createInstance } from 'i18next'
import ts from 'typescript'
import * as protocol from '../../shared-games/room'
import * as levels from '../../shared-games/level-policy'
import * as games from '../../shared-games/types'
import { resources } from '../src/i18n/resources'

const require = createRequire(import.meta.url)
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const code = 'ABCD23'

function load<T>(path: string, mocks: Record<string, unknown>): T {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  })
  const module = { exports: {} }
  new Function('require', 'module', 'exports', outputText)(
    (name: string) => name in mocks ? mocks[name] : require(name), module, module.exports,
  )
  return module.exports as T
}

function fakeServer() {
  let source: protocol.RoomSnapshot | null = null
  let active: string | null = null
  let fault: string | undefined
  let time = 0
  const scheduled = new Set<{ due: number; task: () => void }>()
  const streams: { receive(room: protocol.RoomSnapshot): void; closed(): void }[] = []
  const requests: protocol.RoomRequest[] = []
  const reads: (number | undefined)[] = []
  const push = (room: protocol.RoomSnapshot) => { source = room; streams.at(-1)?.receive(room) }
  const client = protocol.createRoomClient({
    now: () => time,
    schedule(task, delay) {
      const item = { task, due: time + delay }
      scheduled.add(item)
      return () => scheduled.delete(item)
    },
    watch(_code, stream) { streams.push(stream); return () => {} },
    async read(_code, version) { reads.push(version); assert.ok(source); return source },
    async send(request) {
      requests.push(request)
      if (fault) {
        if (fault === 'network') throw Error('no connection')
        throw { response: { status: fault === 'room_missing' ? 404 : fault === 'join_rate_limited' ? 429 : 409, data: { detail: fault } } }
      }
      if (request.kind === 'leave' || request.kind === 'close') { active = null; return { code, room: null } }
      if (request.kind === 'join' || request.kind === 'create') {
        active = code
        return { code, room: source, warning: request.kind === 'join' ? 'level_above_profile' : undefined }
      }
      if (request.kind === 'ready' && source) {
        source = { ...source, version: (source.version ?? 0) + 1,
          players: source.players.map(p => p.you ? { ...p, ready: request.ready } : p) }
      }
      return { code, room: source }
    },
  })
  return {
    client, requests, reads, streams, push,
    fail: (reason?: string) => { fault = reason },
    active: async () => active,
    async tick(ms: number) {
      const until = time + ms
      for (let item; (item = [...scheduled].sort((a, b) => a.due - b.due)[0])?.due <= until;) {
        time = item.due
        scheduled.delete(item)
        item.task()
        await Promise.resolve()
      }
      time = until
    },
  }
}

function snapshot(phase: protocol.RoomSnapshot['phase'] = 'lobby', version = 1): protocol.RoomSnapshot {
  return { code, game: 'falling', mode: 'reading', level: 'N5', phase, version, match: 1,
    server_time_ms: 10000 + version, deadline_ms: 25000, rounds: 2, host: 1,
    players: [{ seat: 1, name: 'Hana', you: true, score: 0, ready: false, left: false },
      { seat: 2, name: 'Ren', you: false, score: 0, ready: true, left: false }],
    question: phase === 'question' || phase === 'reveal'
      ? { number: 1, prompt: '雨', options: ['あめ', 'いぬ'], selection: null } : null }
}

async function environment(fake = fakeServer(), params: Record<string, string> = { mode: 'join' }) {
  const i18n = createInstance()
  await i18n.init({ resources, lng: 'vi', defaultNS: 'common' })
  const callbacks: { appState?: (state: string) => void; back?: (event: { repeat: () => void }) => void } = {}
  const alerts: { title: string; message: string; buttons: { text: string; onPress?: () => void }[] }[] = []
  const copied: string[] = [], shares: string[] = []
  const appState = { currentState: 'active', addEventListener: (_: string, fn: (value: string) => void) => {
    callbacks.appState = fn
    return { remove: () => { callbacks.appState = undefined } }
  } }
  const rn = { StyleSheet: { create: (x: unknown) => x, hairlineWidth: 1 }, View: 'View', TextInput: 'TextInput',
    Animated: { Value: class { setValue() {} }, View: 'View', timing: () => ({ start() {}, stop() {} }) },
    AppState: appState, Keyboard: { dismiss() {} }, AccessibilityInfo: {
      isReduceMotionEnabled: async () => true, addEventListener: () => ({ remove() {} }),
    },
    Alert: { alert: (title: string, message: string, buttons: typeof alerts[number]['buttons']) => alerts.push({ title, message, buttons }) },
    Clipboard: { setString: (value: string) => copied.push(value) },
    Share: { share: async ({ message }: { message: string }) => { shares.push(message) } },
  }
  const router = { Stack: { Screen: () => null }, useLocalSearchParams: () => params,
    useFocusEffect: (effect: () => () => void) => useEffect(effect, [effect]),
    usePreventRemove: (enabled: boolean, cb: typeof callbacks.back) => { callbacks.back = enabled ? cb : undefined },
  }
  const ui = Object.fromEntries(['AppText', 'Button', 'Card', 'ErrorNotice', 'IconButton', 'Muted', 'Screen', 'Title'].map(name => [name, name]))
  const theme = { useTheme: () => ({ colors: { bgElevated: '#111', text: '#eee', textMuted: '#ccc', border: '#777' } }) }
  const mocks = { 'react-native': rn, react: React, '@games/room': protocol, '@games/level-policy': levels, '@games/types': games,
    'expo-router': router, '../ui': ui, '../KeyboardLayout': { KeyboardInput: 'TextInput' },
    '../../src/components/ui': ui, '../../theme/ThemeProvider': theme,
    '../ProfileAvatar': 'ProfileAvatar', '../../src/auth/AuthProvider': { useAuth: () => ({ user: { current_jlpt_level: 'N5' } }) },
    'expo-haptics': { selectionAsync: async () => undefined },
    'react-i18next': { useTranslation: (ns: string, options?: { keyPrefix: string }) => ({
      t: (key: string, values = {}) => i18n.getFixedT(null, ns, options?.keyPrefix)(key, values),
    }) },
  }
  const logic = load<typeof import('../src/features/minigames/roomClient')>('../src/features/minigames/roomClient.ts', {
    ...mocks, '../../api/services': {}, '../../config/env': {}, '../../storage/secureToken': {},
  })
  const adapter = { ...logic, createExpoRoomClient: () => fake.client, activeRoom: fake.active }
  const withAdapter = { ...mocks, '../../features/minigames/roomClient': adapter,
    '../../src/features/minigames/roomClient': adapter }
  const parts = load<typeof import('../src/components/minigames/BoardParts')>('../src/components/minigames/BoardParts.tsx', withAdapter)
  const boards = load<typeof import('../src/components/minigames/RoomBoards')>('../src/components/minigames/RoomBoards.tsx',
    { ...withAdapter, './BoardParts': parts })
  const presentation = load<typeof import('../src/components/minigames/RoomPresentation')>('../src/components/minigames/RoomPresentation.tsx', withAdapter)
  const { default: Route } = load<typeof import('../app/games/rooms')>('../app/games/rooms.tsx', {
    ...withAdapter, '../../src/components/minigames/RoomBoards': boards,
    '../../src/components/minigames/RoomPresentation': presentation,
  })
  return { Route, fake, logic, i18n, callbacks, alerts, copied, shares, boards, presentation, appState }
}

function button(renderer: ReactTestRenderer, title: string) {
  return renderer.root.findAll(node => String(node.type) === 'Button').find(node => node.props.title === title)
}

function rendered(renderer: ReactTestRenderer) {
  return JSON.stringify(renderer.toJSON())
}

test('Expo creates configured rooms, locks JLPT choices and shares the assigned code', async () => {
  const env = await environment(fakeServer(), { mode: 'create' })
  env.fake.push(snapshot())
  let renderer!: ReactTestRenderer
  await act(async () => { renderer = create(React.createElement(env.Route)) })
  try {
    assert.equal(button(renderer, 'N4')?.props.disabled, true)
    assert.equal(button(renderer, 'N1')?.props.disabled, true)
    await act(async () => button(renderer, 'Đấu nối từ Shiritori')?.props.onPress())
    await act(async () => renderer.root.findAll(node => String(node.type) === 'Button' && node.props.title === 'Tạo phòng')
      .at(-1)?.props.onPress())
    const request = env.fake.requests[0]
    assert.equal(request.kind, 'create')
    assert.deepEqual(request.kind === 'create' && [request.game, request.mode, request.level, request.rounds, request.seconds, request.max_players],
      ['shiritori', 'duel', 'N5', 5, 15, 2])
    assert.ok(rendered(renderer).includes(code))
    await act(async () => button(renderer, 'Sao chép')?.props.onPress())
    await act(async () => button(renderer, 'Chia sẻ')?.props.onPress())
    assert.deepEqual(env.copied, [code])
    assert.ok(env.shares[0].includes(code))
  } finally { await act(async () => renderer.unmount()) }
})

test('pasted codes, join errors, lobby readiness, and destructive actions', async () => {
  const env = await environment()
  let renderer!: ReactTestRenderer
  await act(async () => { renderer = create(React.createElement(env.Route)) })
  try {
    const input = () => renderer.root.find(node => String(node.type) === 'TextInput')
    await act(async () => input().props.onChangeText('ABCD2345'))
    assert.equal(button(renderer, 'Vào phòng')?.props.disabled, true)
    await act(async () => input().props.onChangeText(' ab CD 23\n'))
    assert.equal(input().props.value, code)
    for (const fault of ['room_missing', 'room_full', 'room_started', 'room_expired', 'join_rate_limited']) {
      env.fake.fail(fault)
      await act(async () => button(renderer, 'Vào phòng')?.props.onPress())
      assert.ok(rendered(renderer).includes(env.i18n.t(`roomBattle.errors.${fault}`)))
    }
    env.fake.fail()
    env.fake.push(snapshot())
    await act(async () => button(renderer, 'Vào phòng')?.props.onPress())
    assert.ok(rendered(renderer).includes(env.i18n.t('roomBattle.levelWarning')))
    assert.ok(rendered(renderer).includes('Hana') && rendered(renderer).includes('Ren'))
    assert.equal(button(renderer, 'Bắt đầu trận')?.props.disabled, true)
    await act(async () => button(renderer, 'Sẵn sàng')?.props.onPress())
    assert.equal(button(renderer, 'Bắt đầu trận')?.props.disabled, false)
    await act(async () => env.callbacks.back?.({ repeat: () => assert.fail('Must wait for confirmation') }))
    assert.equal(env.alerts.at(-1)?.title, 'Thoát màn hình phòng?')
    await act(async () => button(renderer, 'Rời phòng')?.props.onPress())
    assert.notEqual(env.fake.requests.at(-1)?.kind, 'leave')
    await act(async () => env.alerts.at(-1)?.buttons.at(-1)?.onPress?.())
    assert.equal(env.fake.requests.at(-1)?.kind, 'leave')
  } finally { await act(async () => renderer.unmount()) }
})

test('boards gate answers on reveal and results show the authoritative first correct and word verdict', async () => {
  const env = await environment()
  const RoomRound = env.boards.RoomRound
  const RoomResults = env.presentation.RoomResults
  const reveal = { ...snapshot('question'), question: { ...snapshot('question').question!, solution: 'do-not-render', correct: 0 } }
  let renderer!: ReactTestRenderer
  const choose = () => {}, submit = () => {}
  try {
    const board = (room: protocol.RoomSnapshot) => React.createElement(RoomRound, { room, selected: null, choose, submit,
      serverNow: 15000, motion: false, disabled: false, firstCorrect: 2 })
    await act(async () => { renderer = create(board(reveal)) })
    assert.ok(!rendered(renderer).includes('do-not-render'))
    assert.ok(!rendered(renderer).includes('trả lời đúng đầu tiên'))
    assert.equal(env.logic.firstCorrectSeat(reveal, 1), undefined)
    await act(async () => renderer.update(board({ ...reveal, game: 'cipher', phase: 'reveal' })))
    assert.ok(rendered(renderer).includes('do-not-render'))
    assert.ok(rendered(renderer).includes('Ren trả lời đúng đầu tiên'))
    await act(async () => renderer.update(board({ ...reveal, game: 'shiritori', question: {
      ...reveal.question, turn_seat: 2, required: 'ね', played: 'ねこ',
    } })))
    assert.ok(rendered(renderer).includes('Đến lượt Ren'))
    assert.ok(!rendered(renderer).includes('ねこ'))
    const result: protocol.RoomSnapshot = { ...snapshot('finished'), game: 'falling', winner: 2,
      results: [{ number: 1, prompt: '雨', answers: [{ seat: 2, correct: true, score: 130, elapsed_ms: 100 },
        { seat: 1, correct: true, score: 120, elapsed_ms: 100 }], verdict: 'ends_n' }] }
    await act(async () => renderer.update(React.createElement(RoomResults, { room: result, rematch() {}, disabled: false })))
    assert.ok(rendered(renderer).includes('Ren trả lời đúng đầu tiên'))
    assert.ok(rendered(renderer).includes('Từ kết thúc bằng ん.'))
    assert.ok(rendered(renderer).includes('không cộng vàng'))
    assert.equal(env.logic.firstCorrectOnReveal(reveal, { ...reveal, phase: 'reveal',
      players: reveal.players.map(player => ({ ...player, score: player.seat === 2 ? 130 : 120 })) }), 2)
    assert.equal(env.logic.firstCorrectOnReveal(null, { ...reveal, phase: 'reveal' }), undefined)
  } finally { await act(async () => renderer?.unmount()) }
})

test('foreground reconnect, HTTP fallback, versioning and safe retries use the same controller', async () => {
  const fake = fakeServer()
  fake.push(snapshot('question', 4))
  await fake.client.resume(code)
  await fake.tick(1)
  assert.equal(fake.client.getState().connection, 'polling')
  fake.streams[0].receive(snapshot('question', 5))
  assert.equal(fake.client.getState().connection, 'live')
  fake.client.setForeground(false)
  fake.streams[0].receive(snapshot('question', 30))
  assert.equal(fake.client.getState().room?.version, 5)
  assert.equal(fake.client.getState().connection, 'paused')
  assert.equal(fake.client.act({ kind: 'answer', code, round: 1, option: 0 }), undefined)
  fake.push(snapshot('question', 6))
  fake.client.setForeground(true)
  await fake.tick(1)
  assert.equal(fake.client.getState().room?.version, 6)
  fake.push(snapshot('question', 4))
  assert.equal(fake.client.getState().room?.version, 6)
  fake.streams.at(-1)?.closed()
  await fake.tick(1000)
  assert.equal(fake.client.getState().connection, 'polling')
  fake.fail('network')
  const action = { kind: 'answer', code, round: 1, option: 0 } as const
  const first = fake.client.act(action)
  assert.equal(fake.client.act(action), undefined)
  await first
  assert.equal(fake.client.getState().retry, true)
  fake.fail()
  await fake.client.retry()
  assert.deepEqual(fake.requests.at(-1), fake.requests.at(-2))
  assert.equal(fake.client.getState().room?.players[0].score, 0)
  fake.client.disconnect()
})

test('opening the room screen offers the server seat and resumes without another join or create', async () => {
  const fake = fakeServer()
  fake.push(snapshot())
  await fake.client.act({ kind: 'create' })
  fake.client.disconnect()
  const env = await environment(fake, {})
  let renderer!: ReactTestRenderer
  await act(async () => { renderer = create(React.createElement(env.Route)) })
  try {
    assert.ok(rendered(renderer).includes(`Bạn đang có chỗ trong phòng ${code}`))
    assert.equal(fake.client.getState().code, null)
    await act(async () => button(renderer, 'Vào lại phòng')?.props.onPress())
    assert.equal(fake.client.getState().code, code)
    assert.equal(fake.requests.length, 1)
    await act(async () => env.callbacks.appState?.('background'))
    assert.equal(fake.client.getState().connection, 'paused')
    await act(async () => env.callbacks.appState?.('active'))
    assert.equal(fake.client.getState().code, code)
    assert.equal(fake.requests.length, 1)
  } finally { await act(async () => renderer.unmount()) }
})
