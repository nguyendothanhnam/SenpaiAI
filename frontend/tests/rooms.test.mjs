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
const { imeConfirmation, roomInviteUrl, roomOptionShortcut } = await server.ssrLoadModule('/src/features/minigames/roomWeb.ts')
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
  assert.ok(!publicEntry.includes('room-battle-settings'))
  const setup = renderRoute('/games/rooms?mode=create')
  assert.ok(setup.includes('room-battle-settings'))
  assert.ok(setup.includes('Chơi cùng bạn'))
})

test('setup lists all JLPT levels and respects Shiritori capacity', async () => {
  await i18n.changeLanguage('en')
  const config = { ...initialRoomSettings, game: 'shiritori', rounds: 7, seconds: 35 }
  const html = render(RoomSetup, { settings: config, ceiling: 'N4', change() {}, submit() {} })
  for (const level of ['N3', 'N2', 'N1']) assert.match(html, new RegExp(`value="${level}" disabled`))
  assert.match(html, /Turn pairs/)
  assert.match(html, /Seconds per turn/)
  assert.match(html, /Maximum players<select disabled/)
  assert.deepEqual(createRoomCommand({ ...config, level: 'N3', max_players: 8 }, 'N4'), {
    kind: 'create', game: 'shiritori', level: 'N5', mode: 'duel', rounds: 7, seconds: 35, max_players: 2,
  })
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
