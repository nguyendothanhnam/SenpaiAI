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
import * as roomPlay from '../../shared-games/room-play'
import * as memory from '../../shared-games/memory'
import * as games from '../../shared-games/types'
import * as battle from '../../shared-games/battle'
import * as wordsearch from '../../shared-games/wordsearch'
import { themes } from '../../frontend/src/themes/themes'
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
  let answerGate: Promise<void> | undefined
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
      if (request.kind === 'answer' && answerGate) {
        const wait = answerGate
        answerGate = undefined
        await wait
      }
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
    holdAnswer() {
      let release!: () => void
      answerGate = new Promise(resolve => { release = resolve })
      return release
    },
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
  const haptics: string[] = []
  const appState = { currentState: 'active', addEventListener: (_: string, fn: (value: string) => void) => {
    callbacks.appState = fn
    return { remove: () => { callbacks.appState = undefined } }
  } }
  const rn = { StyleSheet: { create: (x: unknown) => x, hairlineWidth: 1 }, View: 'View', TextInput: 'TextInput', Pressable: 'Pressable',
    PanResponder: { create: (panHandlers: unknown) => ({ panHandlers }) },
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
  const theme = { nativeThemes: themes, useTheme: () => ({ resolvedMode: 'dark', colors: {
    bgElevated: '#111', accent: '#234', primary: '#fff', text: '#eee', textMuted: '#ccc', border: '#777',
  } }) }
  const mocks = { 'react-native': rn, react: React, '@games/room': protocol, '@games/level-policy': levels, '@games/types': games,
    '@games/room-play': roomPlay, '@games/memory': memory,
    'react-native-svg': { __esModule: true, default: 'Svg', Path: 'Path' },
    'expo-router': router, '../ui': ui, '../KeyboardLayout': { KeyboardInput: 'TextInput' },
    '../../src/components/ui': ui, '../../theme/ThemeProvider': theme,
    '../ProfileAvatar': 'ProfileAvatar', '../../src/auth/AuthProvider': { useAuth: () => ({ user: { current_jlpt_level: 'N5' } }) },
    'expo-haptics': { selectionAsync: async () => { haptics.push('selection') } },
    'react-i18next': { useTranslation: (ns: string, options?: { keyPrefix: string }) => ({
      t: (key: string, values = {}) => i18n.getFixedT(null, ns, options?.keyPrefix)(key, values),
    }) },
  }
  const logic = load<typeof import('../src/features/minigames/roomClient')>('../src/features/minigames/roomClient.ts', {
    ...mocks, '../../api/services': {}, '../../config/env': {}, '../../storage/secureToken': {},
  })
  const adapter = { ...logic, createExpoRoomClient: () => fake.client, activeRoom: fake.active }
  const phaseA = load<typeof import('../src/features/minigames/roomPhaseA')>('../src/features/minigames/roomPhaseA.ts', mocks)
  const phaseB = load<typeof import('../src/features/minigames/roomPhaseB')>('../src/features/minigames/roomPhaseB.ts', mocks)
  const gestures = load<typeof import('../src/features/minigames/gestures')>('../src/features/minigames/gestures.ts',
    { '@games/wordsearch': wordsearch })
  const arena = load<typeof import('../src/components/minigames/RoomArenaBoards')>('../src/components/minigames/RoomArenaBoards.tsx', {
    ...mocks, '@games/battle': battle, '../../features/minigames/roomPhaseB': phaseB, '../../features/minigames/gestures': gestures,
  })
  const withAdapter = { ...mocks, '../../features/minigames/roomClient': adapter,
    '../../features/minigames/roomPhaseA': phaseA,
    '../../src/features/minigames/roomPhaseB': phaseB, './RoomArenaBoards': arena,
    '../../src/features/minigames/roomClient': adapter }
  const parts = load<typeof import('../src/components/minigames/BoardParts')>('../src/components/minigames/BoardParts.tsx', withAdapter)
  const boards = load<typeof import('../src/components/minigames/RoomBoards')>('../src/components/minigames/RoomBoards.tsx',
    { ...withAdapter, './BoardParts': parts })
  const presentation = load<typeof import('../src/components/minigames/RoomPresentation')>('../src/components/minigames/RoomPresentation.tsx',
    { ...withAdapter, './RoomBoards': boards })
  const { default: Route } = load<typeof import('../app/games/rooms')>('../app/games/rooms.tsx', {
    ...withAdapter, '../../src/components/minigames/RoomBoards': boards,
    '../../src/components/minigames/RoomPresentation': presentation,
  })
  return { Route, fake, logic, phaseA, phaseB, arena, i18n, callbacks, alerts, copied, shares, boards, presentation, appState, haptics }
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
    const board = (room: protocol.RoomSnapshot) => React.createElement(RoomRound, { room, selected: null, choose, submit, submitTiles() {},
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
    const memory: protocol.RoomSnapshot = { ...snapshot('showing'), game: 'memory', deadline_ms: 16_000,
      question: { number: 1, prompt: '', options: [], selection: null, sequence: ['か', 'さ'], memory_grid: ['か', 'さ'], answer_length: 2 } }
    await act(async () => renderer.update(board(memory)))
    assert.ok(rendered(renderer).includes('Ô thứ 1 · か'))
    assert.ok(!rendered(renderer).includes('か さ'))
    await act(async () => renderer.update(board({ ...memory, deadline_ms: 15_000 })))
    assert.ok(!rendered(renderer).includes('か さ'))
    await act(async () => renderer.update(board({ ...memory, phase: 'question' })))
    assert.ok(!rendered(renderer).includes('か さ'))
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

test('Expo arena boards send selected cells and opaque pair identifiers', async () => {
  const env = await environment()
  const choices: protocol.RoomAnswer[] = []
  const question = { number: 1, prompt: '', options: [], selection: null }
  const search: protocol.RoomSnapshot = { ...snapshot('question'), game: 'wordsearch', question: {
    ...question, search: { grid: [['あ', 'い'], ['う', 'え']], reverse: false, clues: [
      { id: 'public-clue', meaning: 'giấc mơ', length: 2, claimed: true, seat: 2 },
    ] },
  } }
  const battle: protocol.RoomSnapshot = { ...snapshot('question'), game: 'battle', question: {
    ...question, battle: {
      words: [{ id: 'word-token', word: '夢', reading: 'ゆめ' }],
      meanings: [{ id: 'meaning-token', meaning: 'giấc mơ' }],
    },
  } }
  const board = (room: protocol.RoomSnapshot) => React.createElement(env.boards.RoomRound, {
    room, selected: null, choose() {}, submit() {}, serverNow: 15000, motion: false, disabled: false,
    submitTiles: value => { choices.push(value); return true },
  })
  let renderer!: ReactTestRenderer
  try {
    await act(async () => { renderer = create(board(search)) })
    assert.ok(rendered(renderer).includes('Ren đã tìm thấy'))
    const cells = renderer.root.findAll(node => String(node.type) === 'Pressable')
    await act(async () => cells[0].props.onPress())
    await act(async () => cells[1].props.onPress())
    await act(async () => button(renderer, env.i18n.t('roomBattle.submit'))?.props.onPress())
    assert.deepEqual(choices.at(-1), { path: [{ row: 0, col: 0 }, { row: 0, col: 1 }] })
    await act(async () => renderer.update(board(battle)))
    await act(async () => button(renderer, '夢 · ゆめ')?.props.onPress())
    await act(async () => button(renderer, 'giấc mơ')?.props.onPress())
    assert.deepEqual(choices.at(-1), { pair: { word_id: 'word-token', meaning_id: 'meaning-token' } })
  } finally { await act(async () => renderer.unmount()) }
})

test('word hunt locks scroll while dragging and colors only the confirmed local line', async () => {
  const env = await environment()
  const fake = env.fake
  const clue = { id: 'secret-clue', meaning: 'giấc mơ', length: 3, claimed: false, seat: null }
  const search = { grid: [['あ', 'い', 'う'], ['え', 'お', 'か'], ['き', 'く', 'け']], reverse: true, clues: [clue] }
  const room: protocol.RoomSnapshot = { ...snapshot('question', 2), game: 'wordsearch',
    question: { number: 1, prompt: '', options: [], selection: null, search, attempts: 0 } }
  fake.push(room)
  let renderer!: ReactTestRenderer
  const nativePoint = (pageX: number, pageY: number) => ({ nativeEvent: { pageX, pageY, touches: [{}] } })
  const grid = () => renderer.root.findAll(node => String(node.type) === 'View' && typeof node.props.onPanResponderGrant === 'function')[0]
  const screen = () => renderer.root.findAll(node => String(node.type) === 'Screen')[0]
  await act(async () => {
    renderer = create(React.createElement(env.Route), { createNodeMock: element =>
      (element.props as { accessibilityLabel?: string }).accessibilityLabel === env.i18n.t('roomBattle.searchGrid')
        ? { measure: (report: (...args: number[]) => void) => report(0, 0, 240, 240, 20, 40) } : null,
    })
    await fake.client.resume(code)
  })
  try {
    await act(async () => fake.tick(1))
    assert.equal(screen().props.scrollEnabled, true)
    await act(async () => grid().props.onLayout({ nativeEvent: { layout: { width: 240 } } }))
    const release = fake.holdAnswer()
    await act(async () => {
      grid().props.onTouchStart(nativePoint(30, 50))
      assert.equal(grid().props.onMoveShouldSetPanResponderCapture(nativePoint(35, 54), { dx: 5, dy: 4, numberActiveTouches: 1 }), true)
      grid().props.onPanResponderGrant(nativePoint(35, 54), { dx: 0, dy: 0 })
      grid().props.onPanResponderMove(nativePoint(220, 235), { numberActiveTouches: 1 })
    })
    assert.equal(screen().props.scrollEnabled, false)
    await act(async () => grid().props.onPanResponderRelease(nativePoint(220, 235)))
    assert.equal(screen().props.scrollEnabled, true)
    assert.ok(rendered(renderer).includes(env.i18n.t('roomBattle.arenaWaiting')))
    const answers = fake.requests.filter(request => request.kind === 'answer')
    assert.equal(answers.length, 1)
    assert.deepEqual('path' in answers[0] && answers[0].path, [{ row: 0, col: 0 }, { row: 1, col: 1 }, { row: 2, col: 2 }])
    const remote = { ...clue, id: 'other-clue', meaning: 'mưa', claimed: true, seat: 2 }
    await act(async () => {
      fake.push({ ...room, version: 3, question: { ...room.question!, attempts: 1, feedback: 'correct',
        search: { ...search, clues: [{ ...clue, claimed: true, seat: 1 }, remote] } } })
      release()
    })
    assert.ok(rendered(renderer).includes('Hana đã tìm thấy'))
    assert.ok(rendered(renderer).includes('Ren đã tìm thấy'))
    assert.equal(renderer.root.findAll(node => String(node.type) === 'Pressable' && node.props.accessibilityState?.selected).length, 3)

    await act(async () => {
      grid().props.onTouchStart(nativePoint(30, 50))
      grid().props.onPanResponderGrant(nativePoint(35, 54), { dx: 0, dy: 0 })
      grid().props.onPanResponderMove(nativePoint(210, 50), { numberActiveTouches: 1 })
      grid().props.onPanResponderTerminate()
    })
    assert.equal(screen().props.scrollEnabled, true)
    assert.equal(fake.requests.filter(request => request.kind === 'answer').length, 1)
    fake.fail('rate_limited')
    const cells = renderer.root.findAll(node => String(node.type) === 'Pressable')
    await act(async () => cells[0].props.onPress())
    await act(async () => cells[2].props.onPress())
    await act(async () => button(renderer, env.i18n.t('roomBattle.submit'))?.props.onPress())
    assert.ok(rendered(renderer).includes(env.i18n.t('roomBattle.arenaRateLimit')))
    await act(async () => {
      grid().props.onTouchStart(nativePoint(30, 50))
      grid().props.onPanResponderGrant(nativePoint(35, 54), { dx: 0, dy: 0 })
    })
    assert.equal(screen().props.scrollEnabled, false)
    await act(async () => env.callbacks.appState?.('background'))
    assert.equal(screen().props.scrollEnabled, true)
    await act(async () => grid().props.onPanResponderRelease(nativePoint(210, 50)))
    assert.equal(fake.requests.filter(request => request.kind === 'answer').length, 2)
  } finally { await act(async () => renderer.unmount()) }
})

test('battle keeps slots stable, waits for authoritative HP and rejects an outgoing tile', async () => {
  const env = await environment()
  assert.deepEqual(env.phaseB.keepBattleSlots(['a', 'b', 'c', 'd', undefined], ['c', 'e', 'a', 'b', 'f'], 5), ['a', 'b', 'c', 'e', 'f'])
  const submitted: protocol.RoomAnswer[] = []
  const battle = { words: [{ id: 'a', word: '夢', reading: 'ゆめ' }, { id: 'b', word: '雨', reading: 'あめ' }],
    meanings: [{ id: 'i', meaning: 'giấc mơ' }, { id: 'j', meaning: 'mưa' }] }
  const room: protocol.RoomSnapshot = { ...snapshot('question'), game: 'battle', question: {
    number: 1, prompt: '', options: [], selection: null, battle,
  }, players: [{ ...snapshot().players[0], hp: 150, max_hp: 150 }] }
  const board = (value: protocol.RoomSnapshot, pending = false) => React.createElement(env.boards.RoomRound, {
    room: value, serverNow: 15_000, disabled: pending, pending, motion: false, selected: null,
    choose() {}, submit() {}, submitTiles: answer => { submitted.push(answer); return true },
  })
  let renderer!: ReactTestRenderer
  try {
    await act(async () => { renderer = create(board(room)) })
    await act(async () => button(renderer, 'giấc mơ')?.props.onPress())
    const stalePress = button(renderer, '夢 · ゆめ')?.props.onPress
    await act(async () => stalePress?.())
    assert.deepEqual(submitted, [{ pair: { word_id: 'a', meaning_id: 'i' } }])
    await act(async () => renderer.update(board(room, true)))
    assert.ok(rendered(renderer).includes(env.i18n.t('roomBattle.arenaWaiting')))
    assert.ok(!rendered(renderer).includes(env.i18n.t('roomBattle.eliminated')))
    const next = { ...room, version: 2, players: [{ ...room.players[0], hp: 125 }],
      question: { ...room.question!, battle: { words: battle.words.slice(1), meanings: battle.meanings.slice(1) } } }
    await act(async () => renderer.update(board(next)))
    assert.equal(button(renderer, '夢 · ゆめ'), undefined)
    await act(async () => stalePress?.())
    assert.equal(submitted.length, 1)
    await act(async () => renderer.update(board({ ...next, players: [{ ...next.players[0], hp: 0 }] })))
    assert.ok(rendered(renderer).includes(env.i18n.t('roomBattle.eliminated')))
  } finally { await act(async () => renderer.unmount()) }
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

test('memory cues use the server deadline, lock in showing, and submit the full sequence once', async () => {
  const env = await environment()
  const cue = env.phaseA.memoryCue
  assert.equal(cue(['か', 'か'], 16_000, 14_600, 700).kana, 'か')
  assert.equal(cue(['か', 'か'], 16_000, 15_150, 700).kana, undefined)
  assert.equal(cue(['か', 'か'], 16_000, 15_300, 700).position, 2)
  assert.deepEqual(cue(['か', 'か'], 16_000, 16_000, 700), {})
  const submitted: protocol.RoomAnswer[] = []
  const preview: protocol.RoomSnapshot = { ...snapshot('showing'), game: 'memory', deadline_ms: 16_000,
    question: { number: 1, prompt: '', options: [], selection: null, sequence: ['か', 'さ'], memory_grid: ['か', 'さ'], answer_length: 2 } }
  const board = (room: protocol.RoomSnapshot, serverNow: number, foreground = true) => React.createElement(env.boards.RoomRound, {
    room, serverNow, foreground, selected: null, choose() {}, submit() {}, motion: false, disabled: false,
    submitTiles: answer => { submitted.push(answer); return true },
  })
  let renderer!: ReactTestRenderer
  try {
    await act(async () => { renderer = create(board(preview, 15_350)) })
    assert.ok(rendered(renderer).includes('Ô thứ 2 · さ'))
    assert.equal(button(renderer, 'か')?.props.disabled, true)
    await act(async () => button(renderer, 'か')?.props.onPress())
    assert.deepEqual(submitted, [])
    await act(async () => renderer.update(board(preview, 15_350, false)))
    assert.ok(!rendered(renderer).includes('Ô thứ 2 · さ'))
    const input: protocol.RoomSnapshot = { ...preview, phase: 'question', deadline_ms: 25_000,
      question: { ...preview.question!, sequence: undefined, attempts: 0 } }
    await act(async () => renderer.update(board(input, 16_000)))
    await act(async () => button(renderer, 'か')?.props.onPress())
    assert.deepEqual(submitted, [])
    await act(async () => renderer.update(board(input, 25_000)))
    assert.equal(button(renderer, 'さ')?.props.disabled, true)
    assert.deepEqual(submitted, [])
    const next = { ...input, deadline_ms: 32_000, question: { ...input.question!, number: 2, answer_length: 3 } }
    await act(async () => renderer.update(board(next, 26_000)))
    await act(async () => {
      button(renderer, 'か')?.props.onPress()
      button(renderer, 'さ')?.props.onPress()
      button(renderer, 'さ')?.props.onPress()
      button(renderer, 'か')?.props.onPress()
    })
    assert.deepEqual(submitted, [{ sequence: ['か', 'さ', 'さ'] }])
    await act(async () => renderer.update(board({ ...input, question: { ...input.question!, eliminated: true } }, 24_600)))
    assert.ok(rendered(renderer).includes('Bạn đã bị loại'))
    assert.equal(button(renderer, 'か'), undefined)
    const settled = { ...input, phase: 'reveal' as const }
    assert.equal(env.phaseA.memoryPlayerStatus(settled, settled.players[0]), 'memoryOut')
    assert.equal(env.phaseA.memoryPlayerStatus(settled, { ...settled.players[1], score: 40 }), 'memoryStillPlaying')
  } finally { await act(async () => renderer.unmount()) }
})

test('Phase A room route sends one memory action with haptics and ignores the expired touch', async () => {
  const fake = fakeServer()
  const env = await environment(fake)
  const parts = { number: 1, prompt: '', options: [], selection: null, answer_length: 2, memory_grid: ['か', 'さ'] }
  const preview: protocol.RoomSnapshot = { ...snapshot('showing', 2), game: 'memory',
    deadline_ms: 11_000, server_time_ms: 10_000, question: { ...parts, sequence: ['か', 'さ'] } }
  fake.push(preview)
  let renderer!: ReactTestRenderer
  await act(async () => { renderer = create(React.createElement(env.Route)); await fake.client.resume(code) })
  try {
    await act(async () => fake.tick(1))
    assert.equal(button(renderer, 'か')?.props.disabled, true)
    await act(async () => fake.streams.at(-1)?.receive({
      ...preview, version: 3, phase: 'question', server_time_ms: 11_000, deadline_ms: 16_001, question: parts,
    }))
    const touch = () => button(renderer, 'さ')?.props.onPress()
    await act(async () => { touch(); touch(); touch() })
    const sent = fake.requests.filter(request => request.kind === 'answer')
    assert.equal(sent.length, 1)
    assert.ok('sequence' in sent[0])
    assert.deepEqual(sent[0].sequence, ['さ', 'さ'])
    assert.deepEqual(env.haptics, ['selection'])
    await act(async () => fake.streams.at(-1)?.receive({
      ...preview, version: 4, phase: 'question', server_time_ms: 16_002, deadline_ms: 16_002,
      question: { ...parts, number: 2 },
    }))
    assert.equal(button(renderer, 'さ')?.props.disabled, true)
    await act(async () => touch())
    assert.equal(fake.requests.filter(request => request.kind === 'answer').length, 1)
  } finally { await act(async () => renderer.unmount()) }
})

test('reconnecting during memory input discards the preview and rejects stale snapshots', async () => {
  const fake = fakeServer()
  const showing: protocol.RoomSnapshot = { ...snapshot('showing', 4), game: 'memory',
    question: { number: 1, prompt: '', options: [], selection: null, memory_grid: ['か', 'さ'], answer_length: 2, sequence: ['か', 'さ'] } }
  fake.push(showing)
  await fake.client.resume(code)
  await fake.tick(1)
  assert.ok(fake.client.getState().room?.question?.sequence)
  const before = fake.client.estimateServerNow()
  await fake.tick(100)
  assert.ok(fake.client.estimateServerNow() >= before + 100)
  fake.client.setForeground(false)
  assert.equal(fake.client.getState().room?.question?.sequence, undefined)
  fake.push({ ...showing, version: 5, phase: 'question', question: { ...showing.question!, sequence: undefined, attempts: 1 } })
  fake.client.setForeground(true)
  await fake.tick(1)
  fake.streams.at(-1)?.receive(showing)
  assert.equal(fake.client.getState().room?.phase, 'question')
  assert.equal(fake.client.getState().room?.question?.attempts, 1)
  assert.equal(fake.client.getState().room?.question?.sequence, undefined)
  fake.client.disconnect()
})

for (const game of ['missing', 'workshop'] as const) {
  test(`${game} reconnect restores the current attempt and drops a stale reveal`, async () => {
    const fake = fakeServer()
    const question: protocol.RoomQuestion = { number: 2, prompt: '', options: [], selection: null, attempts: 0 }
    const input: protocol.RoomSnapshot = { ...snapshot('question', 5), game, question }
    fake.push(input)
    await fake.client.resume(code)
    await fake.tick(1)
    fake.client.setForeground(false)
    fake.push({ ...input, version: 7, question: { ...question, attempts: 1, selection: game === 'missing' ? 1 : null } })
    fake.client.setForeground(true)
    await fake.tick(1)
    fake.streams.at(-1)?.receive({ ...input, version: 6, phase: 'reveal', question: { ...question, number: 1, solution: 'stale-answer' } })
    const current = fake.client.getState().room
    assert.equal(current?.phase, 'question')
    assert.equal(current?.question?.number, 2)
    assert.equal(current?.question?.attempts, 1)
    assert.equal(current?.question?.selection, game === 'missing' ? 1 : null)
    assert.equal(current?.question?.solution, undefined)
    fake.client.disconnect()
  })
}

test('missing stroke stays private while SVG choices lock and workshop reports server finish order', async () => {
  const env = await environment()
  const options: number[] = [], orders: protocol.RoomAnswer[] = []
  const missing: protocol.RoomSnapshot = { ...snapshot('question'), game: 'missing',
    question: { number: 1, prompt: '', options: [], selection: null, correct: 1, solution: '秘密',
      stroke: { view_box: '0 0 109 109', paths: ['M1 2 L3 4'], choices: ['M2 2 L3 3', 'M4 4 L5 5'] } } }
  const workshop: protocol.RoomSnapshot = { ...snapshot('question'), game: 'workshop',
    question: { number: 1, prompt: 'người lớn', options: [], selection: null, answer_length: 2, attempts: 1,
      cards: ['大', '人', '本'], solution: 'PRIVATE-WORD' } }
  const board = (room: protocol.RoomSnapshot, selected: number | null = null, serverNow = 15_000) =>
    React.createElement(env.boards.RoomRound, { room, selected, choose: option => options.push(option), submit() {},
      serverNow, motion: false, disabled: false, submitTiles: answer => { orders.push(answer); return true } })
  let renderer!: ReactTestRenderer
  const stroke = () => renderer.root.findAll(node => String(node.type) === 'Pressable')
  const dashed = () => renderer.root.findAll(node => String(node.type) === 'Path' && !!node.props.strokeDasharray)
  try {
    await act(async () => { renderer = create(board(missing)) })
    assert.equal(stroke().length, 2)
    assert.equal(dashed().length, 0)
    assert.ok(!rendered(renderer).includes('秘密'))
    await act(async () => stroke()[1].props.onPress())
    assert.deepEqual(options, [1])
    await act(async () => renderer.update(board(missing, 1)))
    assert.ok(stroke().every(node => node.props.disabled))
    await act(async () => renderer.update(board({ ...missing, phase: 'reveal' }, 1)))
    assert.equal(dashed()[0]?.props.d, 'M4 4 L5 5')
    await act(async () => renderer.update(board(workshop)))
    assert.ok(rendered(renderer).includes('người lớn'))
    assert.ok(!rendered(renderer).includes('PRIVATE-WORD'))
    const press = (title: string) => act(async () => button(renderer, title)?.props.onPress())
    await press('大')
    await press(env.i18n.t('roomBattle.clearTiles'))
    assert.equal(button(renderer, env.i18n.t('roomBattle.submit'))?.props.disabled, true)
    await press('大')
    await press('人')
    await press(env.i18n.t('roomBattle.submit'))
    assert.deepEqual(orders, [{ cards: [0, 1] }])
    await act(async () => renderer.update(board({ ...workshop, question: { ...workshop.question!, attempts: 3 } })))
    assert.ok(button(renderer, '大')?.props.disabled)
    const final: protocol.RoomSnapshot = { ...workshop, phase: 'finished', question: null,
      results: [{ number: 1, prompt: 'người lớn', answers: [
        { seat: 2, correct: true, elapsed_ms: 500, score: 120 }, { seat: 1, correct: true, elapsed_ms: 500, score: 105 },
      ] }] }
    await act(async () => renderer.update(React.createElement(env.presentation.RoomResults, { room: final, rematch() {}, disabled: false })))
    assert.ok(rendered(renderer).indexOf('1. Ren') < rendered(renderer).indexOf('2. Hana'))
    assert.ok(rendered(renderer).includes('1. Ren') && rendered(renderer).includes('2. Hana'))
  } finally { await act(async () => renderer.unmount()) }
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
