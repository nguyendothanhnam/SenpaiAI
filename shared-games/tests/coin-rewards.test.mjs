import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { CoinClient, coinStorageKey } = require('../../tmp/minigames-tests/reward-client.js')
const session = { id: 'local-one', game: 'memory', level: 'N5', status: 'finished', reason: 'completed', correct: 5, mistakes: 0, elapsedMs: 9999.8 }
const ticket = { id: 'server-one' }
const result = { receipt: ticket.id, coins: 20, balance: 30, status: 'awarded' }
function setup() {
  let data = null, fail = false, writesFail = false
  const calls = []
  const storage = { get: async () => data, set: async value => { if (writesFail) throw Error('quota'); data = value } }
  const api = {
    start: async body => { calls.push({ start: body }); return ticket },
    finish: async (receipt, body) => { calls.push({ receipt, body }); if (fail) throw Error('network'); return result },
  }
  return { client: new CoinClient(7, api, storage), api, storage, calls, data: () => data, fail: value => { fail = value }, writesFail: value => { writesFail = value } }
}

test('server round registration includes the expected account; the client never sends an amount', async () => {
  const ctx = setup()
  assert.equal(await ctx.client.start(session), ticket)
  assert.deepEqual(ctx.calls[0].start, { user_id: 7, client_id: 'local-one', game: 'memory', level: 'N5' })
  assert.deepEqual(await ctx.client.complete(ticket, session), result)
  assert.deepEqual(ctx.calls[1], { receipt: 'server-one', body: { correct: 5, mistakes: 0, elapsed_ms: 9999, reason: 'completed' } })
  assert.deepEqual(JSON.parse(ctx.data()), [])
})

test('lost finish reply survives remount and reuses the server receipt', async () => {
  const ctx = setup()
  ctx.fail(true)
  await assert.rejects(ctx.client.complete(ticket, session), /network/)
  assert.equal(JSON.parse(ctx.data())[0].receipt, ticket.id)
  const recreated = new CoinClient(7, ctx.api, ctx.storage)
  ctx.fail(false)
  assert.deepEqual(await recreated.retry(), [result])
  assert.equal(ctx.calls[0].receipt, ctx.calls[1].receipt)
  assert.deepEqual(JSON.parse(ctx.data()), [])
})

test('opt-in retains the server deadline and retries the bound receipt across remounts', async () => {
  const ctx = setup()
  const practice = { ...session, game: 'falling' }
  const bound = { ...ticket, client_id: practice.id, mode: 'timed_practice', deadline_at: '2026-12-19T08:00:00Z', duration_bonus_seconds: 3 }
  ctx.api.start = async body => {
    assert.deepEqual(body, { user_id: 7, client_id: practice.id, game: 'falling', level: 'N5', use_pet_buffs: true, mode: 'timed_practice' })
    return bound
  }
  assert.equal(await ctx.client.start(practice, { use_pet_buffs: true, mode: 'timed_practice' }), bound)
  ctx.fail(true)
  await assert.rejects(ctx.client.complete(bound, practice), /network/)
  const payload = JSON.parse(ctx.data())[0].body
  assert.deepEqual(payload, { client_id: practice.id, correct: 5, mistakes: 0, elapsed_ms: 9999, reason: 'completed' })
  const confirmed = { ...result, status: 'practice', coins: 0, mode: bound.mode }
  ctx.api.finish = async (receipt, body) => {
    assert.equal(receipt, bound.id)
    assert.deepEqual(body, payload)
    return confirmed
  }
  assert.deepEqual(await new CoinClient(7, ctx.api, ctx.storage).retry(), [confirmed])
})

test('a charm receipt cannot be used for a different session', async () => {
  const ctx = setup()
  const bound = { ...ticket, client_id: session.id, pet_gold_bonus_max: 2 }
  ctx.api.start = async () => bound
  assert.equal(await ctx.client.start(session, { use_pet_buffs: true }), bound)
  await assert.rejects(ctx.client.start({ ...session, id: 'another' }, { use_pet_buffs: true }), /coin_round_conflict/)
  await assert.rejects(ctx.client.complete(bound, { ...session, id: 'another' }), /coin_round_conflict/)
  assert.equal(ctx.calls.length, 0)
})

test('offline queue is scoped to each account', async () => {
  assert.notEqual(coinStorageKey(1), coinStorageKey(2))
  const ctx = setup(), other = setup()
  ctx.fail(true)
  await assert.rejects(ctx.client.complete(ticket, session))
  assert.deepEqual(await other.client.retry(), [])
  assert.equal(JSON.parse(ctx.data()).length, 1)
})

test('concurrent finish calls are serialized without losing another pending receipt', async () => {
  const ctx = setup()
  ctx.fail(true)
  const results = await Promise.allSettled([ctx.client.complete(ticket, session), ctx.client.complete({ id: 'server-two' }, { ...session, id: 'local-two' })])
  assert.ok(results.every(value => value.status === 'rejected'))
  assert.equal(JSON.parse(ctx.data()).length, 2)
  ctx.fail(false)
  assert.equal((await ctx.client.retry()).length, 2)
  assert.deepEqual(JSON.parse(ctx.data()), [])
})

test('a repeated report uses the first persisted payload after a lost response', async () => {
  const ctx = setup()
  ctx.fail(true)
  await assert.rejects(ctx.client.complete(ticket, session))
  ctx.fail(false)
  await ctx.client.complete(ticket, { ...session, correct: 500 })
  assert.equal(ctx.calls[1].body.correct, 5)
})

test('full storage still allows server confirmation and an in-memory network retry', async () => {
  const ctx = setup()
  ctx.writesFail(true); ctx.fail(true)
  await assert.rejects(ctx.client.complete(ticket, session), /network/)
  ctx.fail(false)
  assert.deepEqual(await ctx.client.retry(), [result])
})

test('playing and paused rounds never make a finish request', async () => {
  const ctx = setup()
  for (const status of ['playing', 'paused']) await assert.rejects(ctx.client.complete(ticket, { ...session, status }), /unfinished/)
  assert.equal(ctx.calls.length, 0)
})

test('quitting is reported with quit reason for a zero-coin server decision', async () => {
  const ctx = setup()
  await ctx.client.complete(ticket, { ...session, reason: 'quit' })
  assert.equal(ctx.calls[0].body.reason, 'quit')
})

test('corrupted storage is surfaced without overwriting the claim queue', async () => {
  let sent = false, overwritten = false
  const client = new CoinClient(1, { start: async () => ticket, finish: async () => { sent = true; return result } }, { get: async () => '{broken', set: async () => { overwritten = true } })
  await assert.rejects(client.complete(ticket, session))
  assert.equal(sent, false); assert.equal(overwritten, false)
})
