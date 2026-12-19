import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom', ssr: { noExternal: ['axios'] }, resolve: { alias: [{ find: /^axios$/, replacement: fileURLToPath(new URL('../node_modules/axios/dist/esm/axios.js', import.meta.url)) }] } })
try {
  const { default: i18n } = await server.ssrLoadModule('/src/i18n/index.ts')
  const { default: CoinReward } = await server.ssrLoadModule('/src/components/minigames/CoinReward.tsx')
  for (const language of ['vi', 'en']) {
    await i18n.changeLanguage(language)
    for (const state of ['offline', 'saving', 'pending']) {
      const html = renderToStaticMarkup(React.createElement(CoinReward, { state, retry: () => undefined }))
      assert.ok(html.includes(i18n.t(`minigameCoins.${state}`)))
      assert.ok(!html.includes(i18n.t('minigameCoins.received', { count: 20 })), 'No optimistic coin award')
    }
    for (const status of ['awarded', 'capped', 'daily_cap', 'quit', 'expired', 'insufficient', 'superseded']) {
      const result = { status, coins: status === 'awarded' ? 20 : 0, balance: 55, breakdown: { base: 5, correct: 10, perfect: 5, capped: 0 }, policy: { daily_cap: 100 }, earned_today: 20 }
      const html = renderToStaticMarkup(React.createElement(CoinReward, { state: 'claimed', result, retry: () => undefined }))
      assert.ok(html.includes(i18n.t(`minigameCoins.status.${status}`)))
      assert.ok(html.includes(i18n.t('minigameCoins.balance', { count: 55 })))
      assert.ok(!html.includes('minigameCoins.'))
    }
    const normal = { status: 'awarded', coins: 12, balance: 55, breakdown: { base: 5, correct: 5 }, policy: { daily_cap: 100 }, earned_today: 20 }
    for (const bonus of [0, 2]) {
      const result = { ...normal, pet_gold_bonus_max: 3, pet_gold_bonus: bonus }
      const html = renderToStaticMarkup(React.createElement(CoinReward, { state: 'claimed', result, retry: () => undefined }))
      const key = bonus ? 'goldAward' : 'noGoldBonus'
      assert.ok(html.includes(i18n.t(`pets:minigameBuff.${key}`, { amount: bonus })))
      assert.ok(!html.includes(i18n.t('pets:minigameBuff.goldAward', { amount: result.pet_gold_bonus_max })))
    }
    const result = { ...normal, status: 'practice', coins: 0, mode: 'timed_practice' }
    const practice = renderToStaticMarkup(React.createElement(CoinReward, { state: 'claimed', result, retry: () => undefined }))
    assert.ok(practice.includes(i18n.t('pets:minigameBuff.practice')))
    assert.ok(!practice.includes(i18n.t('minigameCoins.balance', { count: 55 })))
  }
  console.log('Coin result UI: vi/en, seven legacy outcomes, pending/offline, confirmed charm bonus and timed practice passed.')
} finally { await server.close() }
