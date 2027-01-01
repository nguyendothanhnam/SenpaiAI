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
  const { getPetStage, nextPetStage } = await server.ssrLoadModule('/src/features/pets/evolution.ts')
  const { PetAvatar2D } = await server.ssrLoadModule('/src/features/pets/PetAvatar2D.tsx')
  const { PetStats } = await server.ssrLoadModule('/src/features/pets/PetCard.tsx')
  const view = (Component, props) => renderToStaticMarkup(React.createElement(Component, props))
  const examples = [[1,'baby',14], [14,'baby',1], [15,'adult',15], [29,'adult',1], [30,'elder',0], [31,'elder',0]]
  for (const language of ['vi','en']) {
    await i18n.changeLanguage(language)
    for (const [level, stage, remaining] of examples) {
      assert.equal(getPetStage(level), stage)
      assert.equal(nextPetStage(level)?.remaining ?? 0, remaining)
      const stats = view(PetStats, { pet: {
        level, species:'cat', exp:78, level_start_exp:50, next_level_exp:remaining ? 100 : null,
        satiety:65, max_satiety:100, happiness:91, max_happiness:100,
      } })
      assert.equal((stats.match(/role="progressbar"/g) ?? []).length, remaining ? 3 : 2)
      assert.match(stats, /aria-valuenow="65"/)
      assert.match(stats, /aria-valuenow="91"/)
      if (remaining) {
        assert.match(stats, /aria-valuenow="28" aria-valuemin="0" aria-valuemax="50"/)
        assert.ok(stats.includes(i18n.t('pets:evolution.hint', { count: remaining,
          name: i18n.t('pets:evolution.' + (stage === 'baby' ? 'adult' : 'elder')) })))
      } else assert.ok(stats.includes(i18n.t('pets:evolution.max')))
      assert.doesNotMatch(stats, /evolution\.|{{/)
    }
    for (const species of ['cat', 'dog']) {
      for (const stage of ['baby', 'adult', 'elder']) {
        const svg = view(PetAvatar2D, { species, stage })
        assert.ok(svg.includes('data-stage="' + stage + '"'))
        assert.equal(svg.includes('scale(.88)'), stage === 'baby')
        assert.equal(svg.includes('data-evolution="collar"'), stage === 'adult')
        assert.equal(svg.includes('data-evolution="silver"'), stage === 'elder')
        assert.equal(svg.includes('data-evolution="spectacles"'), stage === 'elder')
        assert.doesNotMatch(svg, /evolution\.|{{/)
      }
      const equipped = view(PetAvatar2D, { species, stage:'elder', equipment: { glasses:'reading', hat:'ribbon', shirt:'vest' } })
      assert.doesNotMatch(equipped, /data-evolution="spectacles"/)
      for (const slot of ['hat','glasses','shirt']) assert.ok(equipped.includes('data-accessory="' + slot + '"'))
    }
  }
  console.log('Pet stages, EXP boundaries, accessories and localized progress verified for both species.')
} finally {
  await server.close()
}
