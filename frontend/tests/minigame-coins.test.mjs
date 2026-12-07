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
  }
  console.log('Coin result UI: vi/en, all 7 server outcomes, pending/offline states and no optimistic minting passed.')
} finally { await server.close() }
