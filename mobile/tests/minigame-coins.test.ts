import assert from 'node:assert/strict'
import test from 'node:test'
import { CoinClient, coinStorageKey, type CoinResult, type CoinTicket } from '../../shared-games/reward-client'
import { createRound, reduceRound } from '../../shared-games/session'
import { resources } from '../src/i18n/resources'

test('Expo game completion uses the shared receipt and does not send score as wallet coins', async () => {
  let stored: string | null = null
  const calls: unknown[] = []
  const client = new CoinClient(17, {
    start: async body => { calls.push(body); return { id: 'receipt-17' } as CoinTicket },
    finish: async (id, body) => { calls.push({ id, ...body }); return { receipt: id, coins: 0, balance: 7, status: 'quit' } as CoinResult },
  }, { get: async () => stored, set: async value => { stored = value } })
  const playing = createRound('falling', 'N5', 'easy', 101, 'reading', 'hiragana', 'native-round')
  const ticket = await client.start(playing.session)
  const ended = reduceRound(playing, { type: 'quit' })
  const result = await client.complete(ticket, ended.session)
  assert.equal(result.coins, 0)
  assert.deepEqual(calls[0], { user_id: 17, client_id: 'native-round', game: 'falling', level: 'N5' })
  assert.deepEqual(calls[1], { id: 'receipt-17', correct: 0, mistakes: 0, elapsed_ms: 0, reason: 'quit' })
  assert.notEqual(coinStorageKey(17), coinStorageKey(18))
})

test('Expo consumes the same vi/en reward labels as web, including all server outcomes', () => {
  for (const language of ['vi', 'en'] as const) {
    const labels = resources[language].common.minigameCoins
    assert.ok(labels.pending && labels.offline && labels.saving && labels.received)
    for (const key of ['awarded', 'capped', 'daily_cap', 'quit', 'expired', 'insufficient', 'superseded'] as const) assert.ok(labels.status[key])
    assert.ok(!resources[language].common.arcade.rewardNotice.includes('design previews'))
  }
})
