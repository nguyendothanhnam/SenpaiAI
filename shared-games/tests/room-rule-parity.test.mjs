import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)
const falling = require('../../tmp/minigames-tests/falling.js')
const cipher = require('../../tmp/minigames-tests/cipher.js')
const shiritori = require('../../tmp/minigames-tests/shiritori.js')
const room = require('../../tmp/minigames-tests/room-rules.js')
const cases = JSON.parse(readFileSync(new URL('../../backend/tests/fixtures/room_rule_cases.json', import.meta.url), 'utf8'))
const ids = words => words.map(word => word.id)
const random = () => 0

test('shared Python and TypeScript fixtures: kana', () => {
  for (const entry of cases.kana) {
    assert.equal(shiritori.hiragana(entry.text), entry.hiragana)
    assert.equal(shiritori.katakana(entry.text), entry.katakana)
    assert.equal(shiritori.firstKana(entry.text), entry.first)
    assert.equal(shiritori.lastKana(entry.text), entry.last)
  }
})

test('shared Python and TypeScript fixtures: falling', () => {
  const data = cases.falling
  const item = data.pool[0]
  for (const { mode, answer, distractors } of data.cases) {
    assert.equal(falling.answerOf(item, mode), answer)
    assert.deepEqual(falling.fallingDistractors(data.pool, item, mode), distractors)
    const board = falling.question(data.pool, mode, random, 1, 10_000)
    assert.equal(board.answer, answer)
    assert.equal(new Set(board.options).size, 4)
    assert.ok(board.options.includes(answer))
    assert.ok(board.options.every(option => option === answer || distractors.includes(option)))
    assert.throws(() => falling.question(data.pool.slice(0, 3), mode, random, 1, 10_000), /insufficient_answers/)
  }
  for (const entry of data.rules) {
    assert.deepEqual(falling.fallingRules(entry.level, entry.difficulty, entry.correct), entry.expected)
  }
  for (const entry of data.points) {
    assert.equal(falling.fallingPoints(entry.age, entry.duration), entry.expected)
  }
})

test('shared Python and TypeScript fixtures: cipher', () => {
  const data = cases.cipher
  for (const entry of data.candidates) {
    assert.deepEqual(ids(cipher.cipherCandidates(data.words, entry.difficulty)), entry.expected)
  }
  for (const entry of data.progression) {
    assert.deepEqual(ids(cipher.cipherPoolForProgress(data.words, entry.difficulty, entry.correct)), entry.expected)
  }
  for (const entry of data.boards) {
    const word = data.words.find(word => word.id === entry.word)
    assert.equal(cipher.kanaWord(word, entry.alphabet), entry.plain)
    let board = cipher.createCipher(word, entry.alphabet, entry.difficulty, random)
    const table = new Map(board.table.map(({ plain, code }) => [plain, code]))
    assert.equal(board.plain.join(''), entry.plain)
    assert.deepEqual(new Set(table.keys()), new Set(table.values()))
    assert.ok(board.table.every(({ plain, code }) => plain !== code))
    assert.deepEqual(board.encoded, board.plain.map(char => table.get(char)))
    assert.equal(new Set(board.revealed).size, entry.reveals)
    assert.ok(board.revealed.every(i => i >= 0 && i < board.plain.length))
    assert.equal(board.hints, 0)
    while (board.revealed.length < board.plain.length) {
      const missing = board.plain.findIndex((_, i) => !board.revealed.includes(i))
      const updated = cipher.revealCipher(board)
      assert.deepEqual(updated.revealed, [...board.revealed, missing])
      assert.equal(updated.hints, board.hints + 1)
      board = updated
    }
    assert.equal(cipher.revealCipher(board), board)
  }
  for (const entry of data.solutions) {
    assert.equal(cipher.solveCipher({ plain: [...entry.plain] }, entry.answer), entry.expected)
  }
  for (const entry of data.points) {
    assert.equal(cipher.cipherPoints({ plain: Array(entry.length), hints: entry.hints }), entry.expected)
  }
})

test('shared Python and TypeScript fixtures: shiritori', () => {
  const data = cases.shiritori
  const entry = data.choices
  const current = data.words.find(word => word.id === entry.current)
  assert.deepEqual(ids(shiritori.legalWords(current, data.words, entry.used)), entry.legal)
  const choices = shiritori.shiritoriChoices(current, data.words, entry.used, random)
  assert.equal(new Set(ids(choices)).size, entry.boardLength)
  assert.deepEqual(ids(choices).filter(id => entry.legal.includes(id)), entry.legal)
  assert.ok(choices.every(word => word.level === current.level && word.id !== current.id && !entry.used.includes(word.id)))
  const opener = shiritori.shiritoriStart(data.words, random)
  assert.ok(opener)
  assert.equal(shiritori.shiritoriChoices(opener, data.words, [opener.id], random).length, entry.boardLength)
  for (const turn of data.turns) {
    assert.equal(room.roomShiritoriError(turn.reading, turn.level, turn.ceiling, turn.required, turn.repeated), turn.expected)
  }
  for (const score of data.points) assert.equal(shiritori.shiritoriPoints(score.chain), score.expected)
})

test('shared Python and TypeScript fixtures: room placement', () => {
  for (const { base, position, expected } of cases.placement) {
    assert.equal(room.roomRacePoints(base, position), expected)
  }
})
