import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

const server = await createServer({
  server: { middlewareMode: true, hmr: false },
  ssr: { noExternal: ['axios'] },
  resolve: { alias: [{ find: /^axios$/, replacement: fileURLToPath(new URL('../node_modules/axios/dist/esm/axios.js', import.meta.url)) }] },
})
try {
  const { default: i18n } = await server.ssrLoadModule('/src/i18n/index.ts')
  const { InventoryTab } = await server.ssrLoadModule('/src/features/pets/InventoryTab.tsx')
  const item = { id: 'pumpkin_bites', kind: 'food', enabled: true, unlocked: true, owned: true, quantity: 2,
    name_vi: 'Bí đỏ', name_ja: 'かぼちゃ', effects: {}, slot: null }
  const controls = { blocked: false, focusedItem: '', busy: false, previewIds: [], onAction() {}, onPreview() {} }
  const view = (canFeed, fedToday) => renderToStaticMarkup(React.createElement(InventoryTab, {
    items: [item], pet: { can_feed: canFeed, fed_today: fedToday }, controls,
    data: { pet_enabled: true, limits: { meals_per_day: 1 } },
  }))
  for (const language of ['vi', 'en']) {
    await i18n.changeLanguage(language)
    const waiting = view(false, true)
    assert.ok(waiting.includes(i18n.t('pets:mealUsed')))
    assert.ok(waiting.includes(i18n.t('pets:mealLimit', { amount: 1 })))
    assert.ok(waiting.includes(i18n.t('pets:shop.quantity', { amount: 2 })))
    assert.match(waiting, /<button[^>]+disabled=""/)
    assert.doesNotMatch(view(true, false), /<button[^>]+disabled=""/)
  }
  console.log('Inventory meals, daily limit and preserved stock passed in Vietnamese and English.')
} finally {
  await server.close()
}
