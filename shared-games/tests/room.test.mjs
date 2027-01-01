import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import room from '../../tmp/minigames-tests/room.js'

const { createRoomClient, newerRoom, normalizeRoomCode, roomErrors, roomGames, roomSeconds, roomSocketUrl, roomStandings, validRoomCode, watchRoom } = room
const code = 'ABCD23'

function snapshot(version = 1, time = 15000) {
  return { code, phase: 'question', status: 'playing', version, server_time_ms: time, deadline_ms: 20000,
    rounds: 5, host: 1, players: [{ seat: 1, you: true, score: 0, left: false }],
    question: { number: 1, prompt: '雨', options: ['あめ', 'ねこ', 'いぬ', 'さかな'], selection: null } }
}

function fakeClock() {
  let time = 0
  const queue = new Set()
  return {
    now: () => time,
    schedule(run, after) {
      const task = { run, at: time + after }
      queue.add(task)
      return () => queue.delete(task)
    },
    async advance(ms) {
      const until = time + ms
      for (let task; (task = [...queue].sort((a, b) => a.at - b.at)[0])?.at <= until;) {
        time = task.at
        queue.delete(task)
        task.run()
        await Promise.resolve()
      }
      time = until
    },
  }
}

test('room codes, TLS sockets, version ordering and server-relative countdown', () => {
  assert.equal(normalizeRoomCode('  abcd-23 '), code)
  assert.equal(validRoomCode(code), true)
  assert.equal(validRoomCode('ABCD2345'), true)
  assert.equal(validRoomCode('AOID01'), false)
  assert.equal(roomSocketUrl('/api', 'https://senpai.example', code), `wss://senpai.example/api/minigames/rooms/${code}/live`)
  assert.equal(roomSocketUrl('http://localhost:8000/api/', 'http://localhost:3000', code), `ws://localhost:8000/api/minigames/rooms/${code}/live`)
  assert.equal(newerRoom(snapshot(5), snapshot(4, 18000)), false)
  assert.equal(newerRoom(snapshot(5, 18000), snapshot(5, 16000)), false)
  assert.equal(newerRoom(snapshot(5, 18000), snapshot(6, 16000)), true)
  assert.equal(roomSeconds(snapshot(), 19001), 1)
  assert.equal(roomSeconds(snapshot(), 21000), 0)
  const players = [{ seat: 1, score: 100, rank: 1 }, { seat: 2, score: 300, rank: 2 }, { seat: 3, score: 300, rank: 2 }]
  assert.deepEqual(roomStandings(players).map(({ seat, rank }) => [seat, rank]), [[1, 1], [2, 2], [3, 2]])
})

test('retries reuse keys and reconnects grow exponentially while long polling by version', async () => {
  const clock = fakeClock()
  const requests = [], watches = [], polls = []
  const client = createRoomClient({
    ...clock,
    async send(request) {
      requests.push(request)
      if (requests.length === 1) throw new Error('connection dropped')
      return { code, room: snapshot() }
    },
    async read(_, version) { polls.push(version); return snapshot(2, 15000 + clock.now()) },
    watch(_, stream) { watches.push({ stream, time: clock.now() }); return () => {} },
  })
  try {
    await client.act({ kind: 'create' })
    assert.equal(client.getState().retry, true)
    await client.act({ kind: 'join', code })
    assert.equal(requests.length, 1)
    await client.retry()
    assert.deepEqual(requests[0], requests[1])
    assert.match(requests[1].request_id, /^[\da-f-]{36}$/)
    assert.deepEqual(polls, [1])
    watches[0].stream.closed()
    await clock.advance(999)
    assert.equal(watches.length, 1)
    await clock.advance(1)
    watches[1].stream.closed()
    await clock.advance(2000)
    assert.deepEqual(watches.map(entry => entry.time), [0, 1000, 3000])
    assert.ok(polls.includes(2))
    watches[2].stream.receive(snapshot(10, 18000))
    watches[0].stream.receive(snapshot(99, 19000))
    assert.equal(client.getState().room.version, 10)
    assert.equal(roomSeconds(client.getState().room, client.getState().serverNow), 2)
    await clock.advance(1000)
    assert.equal(roomSeconds(client.getState().room, client.getState().serverNow), 1)
    await client.act({ kind: 'answer', code, match: 1, round: 1, option: 2 })
    assert.deepEqual(client.getState().accepted, { round: 1, option: 2 })
    assert.equal(client.getState().room.players[0].score, 0)
    await client.act({ kind: 'leave', code })
    watches[2].stream.receive(snapshot(11))
    assert.equal(client.getState().room, null)
  } finally {
    client.disconnect()
  }
})

test('a socket puts the credential in its first frame and handles reconnect signals', async () => {
  const sent = [], frames = [], closes = []
  const fake = { send(value) { sent.push(value) }, close() { closes.push('closed') } }
  const stop = watchRoom(() => fake, async () => 'token', { receive: value => frames.push(value), closed: () => closes.push('failed') })
  await Promise.resolve()
  fake.onopen()
  fake.onmessage({ data: JSON.stringify(snapshot()) })
  fake.onerror()
  stop()
  fake.onmessage({ data: JSON.stringify(snapshot(2)) })
  assert.deepEqual(sent, ['token'])
  assert.deepEqual(frames, [snapshot()])
  assert.deepEqual(closes, ['failed', 'closed'])
})

test('both shared locales cover every game, phase and protocol error', () => {
  for (const language of ['vi', 'en']) {
    const path = new URL(`../../frontend/src/i18n/locales/${language}/common.json`, import.meta.url)
    const { roomBattle } = JSON.parse(readFileSync(path, 'utf8'))
    for (const error of [...roomErrors, 'network']) assert.ok(roomBattle.errors[error], `${language}: ${error}`)
    for (const game of roomGames) assert.ok(roomBattle.games[game] && roomBattle.play[game])
    assert.deepEqual(Object.keys(roomBattle.phase), ['lobby', 'countdown', 'showing', 'question', 'reveal', 'finished', 'expired'])
    for (const key of ['difficultyLabel', 'alphabetLabel', 'emptySelection', 'undoTile', 'eliminated', 'missingGlyph',
      'strokeOption', 'discoveredRecipes', 'memoryFinished', 'searchGrid', 'searchCell', 'searchClues', 'searchInstructions',
      'searchReverse', 'wordLength', 'claimed', 'claimedBy', 'battleWords', 'battleMeanings', 'submitPair', 'health',
      'healthOf', 'damage', 'combo', 'arenaCorrect', 'wrongPair', 'wrongPath', 'arenaTimeout']) assert.ok(roomBattle[key], `${language}: ${key}`)
  }
})
