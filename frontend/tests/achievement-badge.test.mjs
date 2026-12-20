import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from 'react-query'
import { createServer } from 'vite'

const server = await createServer({
  server: { middlewareMode: true, hmr: false },
  ssr: { noExternal: ['axios'] },
  resolve: { alias: [{ find: /^axios$/, replacement: fileURLToPath(new URL('../node_modules/axios/dist/esm/axios.js', import.meta.url)) }] },
})
try {
  const { AchievementBadge } = await server.ssrLoadModule('/src/components/AchievementBadge.tsx')
  const { default: BadgesTab } = await server.ssrLoadModule('/src/components/profile/BadgesTab.tsx')
  const { default: i18n } = await server.ssrLoadModule('/src/i18n/index.ts')
  const { achievementBadgeCatalog, getAchievementBadgeArt, getAchievementBadgeIcon } =
    await server.ssrLoadModule('/src/services/achievementBadge.ts')
  const tiers = ['bronze', 'silver', 'gold']
  const customIcon = React.createElement('svg', { viewBox: '0 0 24 24' },
    React.createElement('path', { d: 'M2 2h20v20H2z', stroke: 'currentColor' }))
  const icons = [customIcon, '文', 'A']
  const medal = (tier, unlocked, index) => React.createElement(AchievementBadge, {
    key: `${tier}-${unlocked}`, tier, unlocked, icon: icons[index], label: `${tier} medal`,
  })
  const markup = renderToStaticMarkup(React.createElement('div', null, tiers.flatMap((tier, index) =>
    [medal(tier, true, index), medal(tier, false, index)])))
  const gradientIds = [...markup.matchAll(/<linearGradient id="([^"]+)"/g)].map(match => match[1])
  assert.equal(new Set(gradientIds).size, 6)
  assert.ok(gradientIds.every(id => markup.includes(`url(#${id})`)))
  assert.match(markup, /width:48px;height:48px/)
  assert.match(markup, /role="img" aria-label="gold medal"/)
  assert.match(markup, /M2 2h20v20H2z/)
  assert.match(markup, />文<\//)
  assert.match(markup, />A<\//)
  assert.equal([...markup.matchAll(/data-badge-effect="gloss"/g)].length, 1)
  assert.equal([...markup.matchAll(/data-badge-effect="glow"/g)].length, 1)
  assert.equal([...markup.matchAll(/opacity:0\.55/g)].length, 3)
  assert.equal(new Set(tiers.map(tier => getAchievementBadgeArt(tier, false).outline)).size, 3)
  for (const tier of tiers) {
    assert.equal(getAchievementBadgeArt(tier, true).outline, getAchievementBadgeArt(tier, false).outline)
  }
  assert.equal(getAchievementBadgeIcon('writing', 'Unknown'), 'PenTool')
  assert.equal(getAchievementBadgeIcon('writing', 'BookOpen'), 'BookOpen')
  assert.equal(getAchievementBadgeIcon('future', 'Unknown'), undefined)

  const items = tiers.map((tier, index) => ({
    tier, group: 'writing', code: 'writing', icon: 'PenTool', rarity: ['common', 'uncommon', 'rare'][index],
    name_key: 'badges.catalog.writing.name', description_key: 'badges.catalog.writing.description',
    progress: 1, threshold: 2, pin_slot: null, earned_at: index === 0 ? null : '2026-12-20T00:00:00Z',
    seen_at: null, reward_coins: 0,
  }))
  const client = new QueryClient()
  for (const language of ['vi', 'en']) {
    await i18n.changeLanguage(language)
    for (const category of Object.values(achievementBadgeCatalog)) assert.ok(i18n.exists(category.label, { ns: 'profile' }))
    const collection = { data: { items, pin_limit: 3 } }
    const html = renderToStaticMarkup(React.createElement(QueryClientProvider, { client },
      React.createElement(BadgesTab, { userId: 1, collection })))
    assert.equal([...html.matchAll(/achievement-card-check/g)].length, 2)
    assert.equal([...html.matchAll(/role="progressbar"/g)].length, 3)
    assert.match(html, /data-badge-tier="bronze" data-earned="false"/)
    assert.match(html, /data-badge-tier="gold" data-earned="true"/)
    assert.ok(html.includes(i18n.t('badges.catalog.writing.group', { ns: 'profile' })))
  }
  client.clear()
  console.log('Achievement badges, earned cards, custom icons and VI/EN catalog passed.')
} finally {
  await server.close()
}
