import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import React from 'react'
import * as runtime from 'react/jsx-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

function component(path, dependencies) {
  const src = readFileSync(new URL('../src/' + path, import.meta.url), 'utf8')
  const code = ts.transpileModule(src, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
  }}).outputText
  const exports = {}
  vm.runInNewContext(code, { exports, require(name) {
    if (name === 'react/jsx-runtime') return runtime
    if (name === 'react') return React
    assert.ok(name in dependencies, name)
    return dependencies[name]
  } })
  return exports
}

const fixture = lang => ({
  adminAi: JSON.parse(readFileSync(new URL('../src/i18n/locales/' + lang + '/admin-ai.json', import.meta.url))),
  common: JSON.parse(readFileSync(new URL('../src/i18n/locales/' + lang + '/common.json', import.meta.url))),
  pets: JSON.parse(readFileSync(new URL('../src/i18n/locales/' + lang + '/pets.json', import.meta.url))),
})

for (const lang of ['vi', 'en']) {
  const locale = fixture(lang)
  const translate = (key, ns) => {
    const [scope, path] = key.includes(':') ? key.split(':') : [ns, key]
    const text = path.split('.').reduce((node, part) => node?.[part], locale[scope])
    assert.equal(typeof text, 'string', key)
    return text
  }
  const mocks = {
    'react-i18next': { useTranslation: ns => ({ t: key => translate(key, ns), i18n: { language: lang } }) },
    './api': {}, './logic': {}, './ui': { useAdminWrite: () => ({ busy: false }) },
    '../../services/api': { shopCopy: row => row.translations?.[lang], shopImage: () => undefined },
  }
  const Product = component('components/ShopPreview.tsx', mocks)
  const editor = component('features/adminAi/ShopEditor.tsx', { ...mocks, '../../components/ShopPreview': Product })
  const view = (node, props) => renderToStaticMarkup(React.createElement(node, props))
  const limits = { min_price: 1, max_price: 500, templates: [] }
  test(lang + ' creation requires both translations, reason, a validated image preview, and excludes themes', () => {
    const listing = view(editor.ShopEditor, { userId: 9, limits })
    assert.ok(listing.includes(locale.adminAi.catalog.preview))
    assert.ok(!listing.includes('value="theme"'))
    for (const kind of editor.productKinds) assert.ok(listing.includes(locale.adminAi.catalog[kind]))
    for (const state of editor.states) assert.ok(listing.includes(locale.adminAi.catalog[state]))
    assert.match(listing, /accept="image\/jpeg,image\/png,image\/webp"/)
    for (const key of ['vi','en','viDescription','enDescription','reason','price','code'])
      assert.match(listing, new RegExp('name="' + key + '"'))
    const copy = editor.translations(new Map([['vi', ' Nho '], ['en', 'Grape'], ['viDescription','Do'], ['enDescription','Red']]))
    assert.equal(copy.vi.name, 'Nho')
    assert.equal(copy.en.description, 'Red')
    const preview = view(Product.ProductPreview, { copy: copy[lang], dark: true, image: '/image.webp' })
    assert.ok(preview.includes(copy[lang].name) && preview.includes(copy[lang].description))
    assert.match(preview, /object-cover/)
    assert.ok(view(Product.ShopPicture, {}).includes(locale.common.themeShop.imageUnavailable))
  })
  test(lang + ' ownership, receipts and built-in protections are shown alongside archive and restore', () => {
    for (const blocked of ['builtin','owned','transactions', null]) {
      const item = { blocked, builtin: blocked === 'builtin', item_id: 'day-1', item_type: 'background',
        status: 'selling', owners: blocked === 'owned' ? 2 : 0 }
      const listing = view(editor.Lifecycle, { item, limits })
      assert.ok(listing.includes(locale.adminAi.catalog.archive))
      if (blocked) assert.ok(listing.includes(locale.adminAi.catalog[blocked]))
      assert.match(listing, /disabled=""/)
      assert.ok(view(editor.Lifecycle, { item: { ...item, status: 'archived' }, limits })
        .includes(locale.adminAi.catalog.restore))
    }
  })
}
