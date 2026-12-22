import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)
const memory = require('../../tmp/minigames-tests/memory.js')
const missing = require('../../tmp/minigames-tests/missing-stroke.js')
const workshop = require('../../tmp/minigames-tests/workshop.js')
const data = require('../../tmp/minigames-tests/phase2-data.js')
const room = require('../../tmp/minigames-tests/room-play.js')
const cases = JSON.parse(readFileSync(new URL('../../backend/tests/fixtures/room_phase_a_cases.json', import.meta.url), 'utf8'))

test('shared Python and TypeScript fixtures: memory', () => {
  for (const entry of cases.memory.alphabets) {
    const board = memory.createMemory(cases.memory.words, entry.alphabet, 'normal', () => 0)
    assert.deepEqual(new Set(board.grid), new Set(entry.grid))
  }
  for (const entry of cases.memory.timings) {
    const words = cases.memory.words.map(word => ({ ...word, level: entry.level }))
    const board = memory.createMemory(words, 'hiragana', entry.difficulty, () => 0)
    assert.equal(board.durationMs, entry.expected)
    assert.equal(memory.extendMemory(board, () => 0).sequence.length, board.sequence.length + 1)
  }
  for (const entry of cases.memory.answers) {
    const results = entry.entered.map((kana, entered) => memory.memoryInput({
      phase: 'input', grid: entry.sequence, sequence: entry.sequence, entered,
    }, kana))
    assert.equal(results.at(-1) === 'complete' && results.slice(0, -1).every(action => action === 'correct'), entry.correct)
  }
  for (const entry of cases.memory.points) assert.equal(memory.memoryPoints(entry.length), entry.expected)
})

test('shared Python and TypeScript fixtures: strokes and workshop', () => {
  for (const entry of cases.missing.eligibility) assert.equal(missing.missingEligible(entry.count, entry.difficulty), entry.expected)
  for (const entry of cases.missing.shapes) assert.ok(Math.abs(missing.strokeDifference(entry.left, entry.right) - entry.expected) < 1e-9)
  for (const entry of cases.missing.points) assert.equal(missing.missingPoints(entry.age), entry.expected)
  const source = { words: cases.workshop.words, kanji: cases.workshop.kanji }
  const recipes = data.compoundsFor('N5', source)
  const cards = cases.workshop.cards.map((kanji, index) => ({ kanji, id: String(index) }))
  assert.deepEqual(recipes.map(recipe => recipe.id), cases.workshop.valid_ids)
  for (const entry of cases.workshop.answers) {
    const initial = { target: recipes.find(word => word.word === cases.workshop.target), cards, selected: [] }
    const board = entry.selected.reduce((state, index) => workshop.selectWorkshopCard(state, String(index)), initial)
    assert.equal(workshop.validRecipe(board, recipes), entry.correct)
  }
  for (const entry of cases.workshop.points) assert.equal(workshop.workshopRoomPoints(entry.length, entry.position), entry.expected)
})

test('room view expires the memory preview and validates ordered tiles', () => {
  const question = { prompt: '', number: 1, options: [], sequence: ['な', 'な'], memory_grid: ['さ', 'な'], answer_length: 2 }
  const snapshot = { phase: 'showing', deadline_ms: 2000, server_time_ms: 1000, question }
  assert.deepEqual(room.roomQuestionView(snapshot).question.sequence, question.sequence)
  assert.equal(room.roomQuestionView(snapshot, 2000).question.sequence, undefined)
  assert.equal(room.roomQuestionView({ ...snapshot, phase: 'question' }).question.sequence, undefined)
  assert.deepEqual(room.roomBuildAnswer('memory', question, [1, 1]), { sequence: ['な', 'な'] })
  assert.equal(room.roomBuildAnswer('workshop', { ...question, cards: ['人', '人'] }, [1, 1]), undefined)
  assert.deepEqual(room.roomBuildAnswer('workshop', { ...question, cards: ['人', '人'] }, [1, 0]), { cards: [1, 0] })
  assert.equal(room.createRoomCommand({ ...room.initialRoomSettings, game: 'memory', alphabet: 'katakana' }).max_players, 6)
})
