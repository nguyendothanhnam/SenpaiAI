import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import i18next from 'i18next'
import React from 'react'
import * as runtime from 'react/jsx-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

function source(file) {
  return readFileSync(new URL('../src/' + file, import.meta.url), 'utf8')
}

function load(file, modules = {}) {
  const exports = {}
  const code = ts.transpileModule(source('features/' + file), { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText
  vm.runInNewContext(code, { exports, require: key => modules[key] })
  return exports
}

const labels = load('aiPackageLabels.ts')
const resources = {}
for (const lang of ['vi', 'en']) {
  resources[lang] = {
    adminAi: JSON.parse(source('i18n/locales/' + lang + '/admin-ai.json')),
    settings: JSON.parse(source('i18n/locales/' + lang + '/settings.json')),
  }
}
for (const lang of ['vi', 'en']) {
  test(lang + ' seeded labels respect custom copy and compare actual active plans', async () => {
    const i18n = i18next.createInstance()
    await i18n.init({ lng: lang, resources, defaultNS: 'adminAi', fallbackLng: false })
    const t = i18n.getFixedT(lang, 'adminAi')
    const vi = resources.vi.settings.aiPlans.presets
    const local = resources[lang].settings.aiPlans.presets
    assert.equal(labels.planLabel(t, 'default', 'Default'), local.default.name)
    assert.equal(labels.planLabel(t, 'pro', 'Custom'), 'Custom')
    assert.equal(labels.planLabel(t, 'custom', vi.pro.name), vi.pro.name)
    const plans = ['default','standard','pro'].map((code, index) => {
      assert.equal(labels.planLabel(t, code, vi[code].description, 'description'), local[code].description)
      return { name: vi[code].name, code, enabled: true, is_default: index === 0, active_version: 1,
        users_using: index ? 0 : 4, preserved: index ? 0 : 6, limits: { daily_tokens: 45678, max_input_tokens: 3100 },
        features: ['chat'], offer: index ? { term_unit: 'day', term_count: 30, price_vnd: 49000 } : null }
    })
    const { Comparison } = load('adminAi/Packages.tsx', {
      '../aiPackageLabels': labels, 'react/jsx-runtime': runtime, react: React, 'react-query': {},
      'react-router-dom': {}, 'react-i18next': { useTranslation: () => ({ t, i18n }) },
      'lucide-react': {}, './DashboardCards': {}, './logic': {}, './api': { limits: [] },
      './ui': {
        Panel: ({ children }) => children,
        Table: ({ columns, children }) => React.createElement('table', null,
          React.createElement('thead', null, React.createElement('tr', null,
            ...columns.map(col => React.createElement('th', { key: col }, col)))),
          React.createElement('tbody', null, children)),
      },
    })
    const html = renderToStaticMarkup(React.createElement(Comparison, { plans }))
    for (const code of Object.keys(vi)) assert.ok(html.includes(local[code].name))
    assert.ok(html.includes((45678).toLocaleString(lang)))
    assert.ok(html.includes(t('presets.note')))
    assert.ok(html.includes(t('presets.sandbox')))
    assert.doesNotMatch(html, /presets\.|limits\.|features\.|\{\{|undefined|NaN|>Default</)
  })
}
