import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test, { after } from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from 'react-query'
import { MemoryRouter } from 'react-router-dom'
import { createServer } from 'vite'

const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  server: { middlewareMode: true, hmr: false, watch: null },
  appType: 'custom',
  ssr: { noExternal: ['axios'] },
  resolve: { alias: [{ find: /^axios$/, replacement: fileURLToPath(new URL('../node_modules/axios/dist/esm/axios.js', import.meta.url)) }] },
})
after(() => server.close())
const { default: i18n } = await server.ssrLoadModule('/src/i18n/index.ts')
const { RoomResults, RoomRoster, RoomRound, RoomSetup } = await server.ssrLoadModule('/src/components/minigames/RoomPanels.tsx')
const { imeConfirmation, roomGridCell, roomInviteUrl, roomOptionShortcut } = await server.ssrLoadModule('/src/features/minigames/roomWeb.ts')
const { default: MinigameRoom } = await server.ssrLoadModule('/src/pages/MinigameRoom.tsx')
const { AuthProvider } = await server.ssrLoadModule('/src/services/auth.tsx')
const { createRoomCommand, firstCorrectOnReveal, initialRoomSettings } = await server.ssrLoadModule(
  fileURLToPath(new URL('../../shared-games/room-play.ts', import.meta.url)),
)

const code = 'ABCD23'
const players = [
  { seat: 1, you: true, name: 'Hana', left: false, ready: true, score: 120 },
  { seat: 2, you: false, name: 'Ren', left: false, ready: false, score: 25 },
]
const round = { number: 1, prompt: '雨', options: ['あめ', 'ねこ'], selection: null, correct: 0, solution: 'PRIVATE-SOLUTION' }
const question = {
  code, phase: 'question', game: 'falling', mode: 'reading', version: 3, match: 1,
  rounds: 5, host: 1, players, server_time_ms: 10000, deadline_ms: 20000, question: round,
}
const callbacks = { choose: () => true, submit: () => true, kick: () => {} }
function render(Component, props, children) {
  const client = new QueryClient()
  try {
    return renderToStaticMarkup(React.createElement(QueryClientProvider, { client }, React.createElement(Component, props, children)))
  } finally {
    client.clear()
  }
}
function renderRoute(location) {
  return render(MemoryRouter, { initialEntries: [location] }, React.createElement(AuthProvider, null, React.createElement(MinigameRoom)))
}

test('numeric shortcuts respect editing, IME, modifiers, range and key repeat', () => {
  const ok = { key: '2', target: null }
  assert.equal(roomOptionShortcut(ok, 4), 1)
  assert.equal(roomOptionShortcut({ ...ok, key: '4' }, 3), undefined)
  assert.equal(roomOptionShortcut({ ...ok, key: '２' }, 4), undefined)
  for (const key of ['repeat', 'isComposing', 'defaultPrevented', 'ctrlKey', 'altKey', 'metaKey', 'shiftKey']) {
    assert.equal(roomOptionShortcut({ ...ok, [key]: true }, 4), undefined, key)
  }
  assert.equal(roomOptionShortcut({ ...ok, keyCode: 229 }, 4), undefined)
  assert.equal(roomOptionShortcut({ ...ok, target: { closest: selector => selector.includes('[contenteditable]') } }, 4), undefined)
  assert.equal(roomOptionShortcut({ ...ok, target: { closest: () => null } }, 4), 1)
  const enter = { key: 'Enter', keyCode: 13, isComposing: false }
  assert.equal(imeConfirmation(enter, true), true)
  assert.equal(imeConfirmation({ ...enter, isComposing: true }, false), true)
  assert.equal(imeConfirmation({ ...enter, keyCode: 229 }, false), true)
  assert.equal(imeConfirmation(enter, false), false)
})

test('invite URLs replace stale parameters and prefill the join screen without submitting', async () => {
  const url = roomInviteUrl('https://senpai.example/games/rooms?mode=create&code=old#obsolete', code)
  assert.equal(url, `https://senpai.example/games/rooms?code=${code}`)
  await i18n.changeLanguage('vi')
  const publicEntry = renderRoute('/games/rooms?code=ab%20cd23')
  assert.ok(publicEntry.includes('Nhập mã phòng'))
  assert.match(publicEntry, /value="ABCD23"/)
  assert.ok(!publicEntry.includes('room-setup-layout'))
  assert.match(publicEntry, /<header class="room-battle-header">.*<nav .*Nhập mã phòng.*<\/header>/)
  const setup = renderRoute('/games/rooms?mode=create')
  assert.ok(setup.includes('room-setup-layout'))
  assert.ok(setup.includes('Chơi cùng bạn'))
})

test('setup lists all JLPT levels and respects Shiritori capacity', async () => {
  await i18n.changeLanguage('en')
  const config = { ...initialRoomSettings, game: 'shiritori', rounds: 7, seconds: 35 }
  const html = render(RoomSetup, { settings: config, ceiling: 'N4', change() {}, submit() {} })
  for (const level of ['N3', 'N2', 'N1']) assert.match(html,
    new RegExp(`<input(?=[^>]*value="${level}")(?=[^>]*disabled)[^>]*>`))
  assert.match(html, /Turn pairs/)
  assert.match(html, /Seconds per turn/)
  assert.match(html, /aria-label="Decrease Maximum players" disabled/)
  assert.match(html, /aria-label="Increase Maximum players" disabled/)
  assert.match(html, /4 min 5 sec/)
  assert.doesNotMatch(html, /<select/)
  assert.deepEqual(createRoomCommand({ ...config, level: 'N3', max_players: 8 }, 'N4'), {
    kind: 'create', game: 'shiritori', level: 'N5', mode: 'duel', rounds: 7, seconds: 35, max_players: 2,
  })
})

test('setup renders eight game cards, conditional settings, and the effective live summary', async () => {
  await i18n.changeLanguage('vi')
  const renderSetup = settings => render(RoomSetup, { settings, ceiling: 'N5', change() {}, submit() {} })
  const standard = renderSetup(initialRoomSettings)
  assert.equal((standard.match(/name="room-game"/g) ?? []).length, 8)
  assert.match(standard, /Cấu hình phòng/)
  assert.match(standard, /Tóm tắt phòng/)
  assert.match(standard, /1 phút 15 giây/)
  assert.match(standard, /Mã phòng gồm 6 ký tự sẽ được tạo tự động/)
  assert.match(standard, /name="room-mode"/)
  assert.doesNotMatch(standard, /name="room-difficulty"/)
  const memory = renderSetup({ ...initialRoomSettings, game: 'memory', difficulty: 'hard', alphabet: 'katakana', rounds: 3, seconds: 40 })
  assert.match(memory, /name="room-alphabet"/)
  assert.match(memory, /name="room-difficulty"/)
  assert.match(memory, /<span>Khó<\/span>/)
  assert.match(memory, /2 phút/)
  assert.match(memory, /<dd>6<\/dd>/)
  const battle = renderSetup({ ...initialRoomSettings, game: 'battle', rounds: 1, seconds: 60 })
  assert.match(battle, /aria-label="Tăng Số vòng" disabled/)
  assert.match(battle, /aria-label="Giảm Số vòng" disabled/)
  assert.match(battle, /<dd>6<\/dd>/)
})

test('all boards hide the answer until reveal and speak to the current player', async () => {
  const props = { serverNow: 12500, selected: null, disabled: false, ...callbacks }
  for (const language of ['vi', 'en']) {
    await i18n.changeLanguage(language)
    const kanji = render(RoomRound, { ...props, room: question })
    assert.match(kanji, /aria-keyshortcuts="1"/)
    assert.ok(kanji.includes(i18n.t('roomBattle.shortcutHint')))
    const kana = render(RoomRound, { ...props, room: { ...question, game: 'cipher', question: { ...round, attempts: 1 } } })
    assert.match(kana, /lang="ja" inputMode="text"/i)
    const otherTurn = render(RoomRound, { ...props, room: { ...question, game: 'shiritori',
      question: { ...round, turn_seat: 2, required: 'ね', played: 'HIDDEN-WORD' } } })
    assert.ok(otherTurn.includes(i18n.t('roomBattle.turnOf', { name: 'Ren', kana: 'ね' })))
    assert.ok(!otherTurn.includes('HIDDEN-WORD') && !otherTurn.includes('id="room-answer"'))
    assert.ok(!kanji.includes('PRIVATE-SOLUTION') && !kana.includes('PRIVATE-SOLUTION'))
    const reveal = { ...question, phase: 'reveal', version: 4, players: [{ ...players[0], score: 120 }, { ...players[1], score: 150 }] }
    const firstCorrect = firstCorrectOnReveal(question, reveal)
    assert.equal(firstCorrect, 2)
    const revealed = render(RoomRound, { ...props, firstCorrect, room: reveal })
    assert.ok(revealed.includes('PRIVATE-SOLUTION'))
    assert.ok(revealed.includes(i18n.t('roomBattle.firstCorrect', { name: 'Ren' })))
    assert.equal(firstCorrectOnReveal(null, reveal), undefined)
  }
})

test('lobby and results present the server roster, rank, round scores, no-gold note and rematch', async () => {
  await i18n.changeLanguage('en')
  const lobby = render(RoomRoster, { room: { ...question, phase: 'lobby', question: null }, canKick: true, kick() {} })
  for (const content of ['Hana', 'Ren', 'Host', 'In the room', 'Not ready', 'Remove Ren from the room']) assert.ok(lobby.includes(content), content)
  const result = render(RoomResults, { room: { ...question, phase: 'finished', question: null, winner: 1,
    players: [{ ...players[0], rank: 1, correct_count: 1, average_ms: 245 }, { ...players[1], rank: 2 }],
    results: [{ number: 1, prompt: '雨', answers: [{ seat: 1, correct: true, score: 120, elapsed_ms: 245 }] }],
  }, rematch() {} })
  for (const content of ['Scores by round', 'First', '120 pts', '245 ms', 'no gold', 'Play again']) {
    assert.ok(result.toLowerCase().includes(content.toLowerCase()), content)
  }
  const css = readFileSync(new URL('../src/components/minigames/room.css', import.meta.url), 'utf8')
  assert.match(css, /prefers-reduced-motion: reduce/)
  assert.match(css, /var\(--primary-contrast\)/)
})

test('Phase A setup and boards respect the server preview window and stroke reveal', async () => {
  await i18n.changeLanguage('en')
  const setup = render(RoomSetup, { settings: { ...initialRoomSettings, game: 'memory' }, ceiling: 'N4', ...callbacks })
  assert.ok(setup.includes('Kana alphabet') && setup.includes('Difficulty'))
  const props = { serverNow: 12500, selected: null, disabled: false, ...callbacks }
  const memory = { ...question, game: 'memory', phase: 'showing', deadline_ms: 13000,
    question: { ...round, prompt: '', options: [], sequence: ['さ', 'な'], memory_grid: ['さ', 'な'], answer_length: 2 } }
  const preview = render(RoomRound, { ...props, room: memory })
  assert.match(preview, /Cue 2 · な/)
  assert.ok(!preview.includes('さ な'))
  assert.ok(!render(RoomRound, { ...props, room: memory, serverNow: 13000 }).includes('Cue 2'))
  const input = render(RoomRound, { ...props, room: { ...memory, phase: 'question' } })
  assert.ok(!input.includes('Cue 2'))
  assert.match(input, /aria-keyshortcuts="2"/)
  const missing = { ...question, game: 'missing', question: { ...round, correct: 1, solution: '秘密',
    stroke: { view_box: '0 0 109 109', paths: ['M1 2 L3 4'], choices: ['M1 1 L2 2', 'M3 3 L4 4'] } } }
  const guessing = render(RoomRound, { ...props, room: missing })
  assert.ok(guessing.includes('Stroke 2') && !guessing.includes('秘密'))
  assert.ok(!guessing.includes('aria-pressed="true"'))
  assert.ok(!guessing.includes('stroke-dasharray'))
  const reveal = render(RoomRound, { ...props, room: { ...missing, phase: 'reveal' } })
  assert.ok(reveal.includes('秘密') && reveal.includes('aria-pressed="true"'))
  assert.match(reveal, /stroke-dasharray="3 5"/)
})

test('arena boards render public clues and opaque pairs with health and damage', async () => {
  await i18n.changeLanguage('en')
  const props = { serverNow: 12500, selected: null, disabled: false, ...callbacks }
  const search = { ...question, game: 'wordsearch', question: { ...round, prompt: '', search: {
    grid: [['あ', 'い'], ['う', 'え']], reverse: true, clues: [{ id: 'x', meaning: 'giấc mơ', length: 2, claimed: true, seat: 2 }],
  } } }
  const board = render(RoomRound, { ...props, room: search })
  assert.match(board, /Kana grid/)
  assert.match(board, /Found by Ren/)
  assert.ok(!board.includes('PRIVATE-SOLUTION'))
  const battle = { ...question, game: 'battle', players: [{ ...players[0], hp: 0, max_hp: 150, damage: 25 }, players[1]],
    question: { ...round, prompt: '', battle: {
      words: [{ id: 'separate-word', word: '夢', reading: 'ゆめ' }],
      meanings: [{ id: 'separate-meaning', meaning: 'giấc mơ' }],
    } } }
  const fight = render(RoomRound, { ...props, room: battle })
  assert.match(fight, /You are out/)
  assert.match(fight, /Japanese words/)
  assert.match(fight, /Vietnamese meanings/)
  assert.ok(!fight.includes('PRIVATE-SOLUTION'))
  const roster = render(RoomRoster, { room: battle, canKick: false, kick() {} })
  assert.match(roster, /25 damage dealt/)
  assert.match(roster, /<meter[^>]+value="0"/)
})

test('drag geometry handles scaled and off-board coordinates and keypad accepts extended ranges', () => {
  const bounds = { left: 100, top: 40, width: 320, height: 400 }
  assert.deepEqual(roomGridCell(bounds, 101, 41, 8), { row: 0, col: 0 })
  assert.deepEqual(roomGridCell(bounds, 258, 242, 8), { row: 4, col: 3 })
  assert.equal(roomGridCell(bounds, 420, 440, 8), undefined)
  assert.deepEqual(roomGridCell(bounds, -200, 700, 8, true), { row: 7, col: 0 })
  assert.equal(roomOptionShortcut({ key: '9' }, 9), 8)
  assert.equal(roomOptionShortcut({ key: '9' }, 4), undefined)
})

test('workshop shows controls and presents the authoritative finish order', async () => {
  await i18n.changeLanguage('en')
  const board = { ...question, game: 'workshop', question: {
    ...round, prompt: 'người lớn', options: [], cards: ['大', '人', '水'], answer_length: 2, attempts: 2,
  } }
  const html = render(RoomRound, { ...callbacks, room: board, serverNow: 12500, selected: null, disabled: false })
  assert.match(html, /Clear tiles/)
  assert.match(html, /1 attempt left/)
  assert.ok(!html.includes('PRIVATE-SOLUTION'))
  const results = render(RoomResults, { room: { ...board, phase: 'finished', question: null, results: [{
    number: 1, prompt: 'người lớn', answers: [
      { seat: 2, correct: true, elapsed_ms: 500, score: 120 }, { seat: 1, correct: true, elapsed_ms: 500, score: 105 },
    ],
  }] } })
  assert.match(results, /Finish order.*<li>Ren<\/li><li>Hana<\/li>/)
})
