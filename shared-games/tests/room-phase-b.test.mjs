import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)
const search = require('../../tmp/minigames-tests/wordsearch.js')
const battle = require('../../tmp/minigames-tests/battle.js')
const room = require('../../tmp/minigames-tests/room-play.js')
const cases = JSON.parse(readFileSync(new URL('../../backend/tests/fixtures/room_phase_b_cases.json', import.meta.url), 'utf8'))
const cell = ([row, col]) => ({ row, col })

test('shared Python and TypeScript fixtures: word hunt', () => {
  const data = cases.search
  const words = data.targets.map(word => ({ item: { id: word.id }, text: word.text, cells: word.cells.map(cell) }))
  for (const entry of data.paths) {
    const result = search.checkSearchPath({ grid: data.grid, words, found: entry.claimed, reverse: entry.reverse }, entry.cells.map(cell))
    assert.deepEqual(result, entry.id ? { kind: entry.kind, id: entry.id } : { kind: entry.kind })
  }
  for (const entry of data.lines) assert.deepEqual(search.lineCells(cell(entry.start), cell(entry.end)), entry.expected.map(cell))
  for (const entry of data.rules) assert.deepEqual(search.searchRules(entry.difficulty), entry.expected)
  for (const entry of data.points) assert.equal(search.searchPoints(entry.length), entry.expected)
})

test('shared Python and TypeScript fixtures: battle pairs and damage', () => {
  const data = cases.battle
  const pairs = data.pairs.map(id => ({ id }))
  for (const entry of data.actions) {
    assert.equal(battle.battleMatch({ pairs, matched: entry.matched }, entry.word, entry.meaning), entry.expected)
  }
  for (const entry of data.combos) assert.equal(battle.battleCombo(entry.previous, entry.age), entry.expected)
  for (const entry of data.damage) {
    assert.equal(battle.battleDamage(entry.combo), entry.expected)
    assert.equal(battle.battlePoints(entry.expected), entry.points)
  }
  for (const entry of data.rules) assert.deepEqual(battle.battleRules(entry.level, entry.difficulty, entry.stage), entry.expected)
})

test('arena setup enforces one round and the declared capacity and encodes a selected line', () => {
  const settings = room.roomSettingsForGame(room.initialRoomSettings, 'battle')
  assert.deepEqual(room.createRoomCommand(settings), {
    kind: 'create', game: 'battle', level: 'N5', rounds: 1, seconds: 60, max_players: 6,
    mode: 'duel', difficulty: 'normal',
  })
  assert.deepEqual(room.roomSearchPath([{ row: 1, col: 1 }], { row: 3, col: 3 }), [
    { row: 1, col: 1 }, { row: 2, col: 2 }, { row: 3, col: 3 },
  ])
})
