import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import vm from 'node:vm'
import i18next from 'i18next'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const read = path => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8')

function load(file, mocks = {}) {
  const exports = {}
  const js = ts.transpileModule(read(file), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
  }}).outputText
  vm.runInNewContext(js, {
    exports, window: { isSecureContext: true }, navigator: { userAgent: '' },
    require: name => mocks[name] ?? require(name),
  })
  return exports
}

const catalog = load('themes/themes.ts')
const [first, second, third] = catalog.themeBackgrounds
const shop = {
  themes: Object.keys(catalog.themes).map(id => ({ id, for_sale: true, price: 137 })),
  backgrounds: [
    { id: first.id, for_sale: false, price: 100 },
    { id: second.id, for_sale: true, price: 319 },
    { id: third.id, for_sale: false, price: 819 },
  ],
}

async function renderSettings(url, lang = 'vi') {
  const i18n = i18next.createInstance()
  const locale = name => JSON.parse(read('i18n/locales/' + lang + '/' + name + '.json'))
  await i18n.init({ lng: lang, resources: { [lang]: { common: locale('common'), settings: locale('settings') } } })
  const translations = {
    useTranslation: (ns, options) => ({ t: i18n.getFixedT(lang, ns, options?.keyPrefix), i18n }),
  }
  const reminders = load('pages/RemindersSettings.tsx', {
    'react-i18next': translations, 'react-hot-toast': {}, '../services/api': {}, '../utils/getErrorMessage': {},
    'react-query': { useQueryClient: () => ({}), useQuery: () => ({}), useMutation: () => ({}) },
  })
  const { default: Settings } = load('pages/Settings.tsx', {
    'react-i18next': translations, 'react-hot-toast': {}, './settings.css': {}, './RemindersSettings': reminders,
    'react-router-dom': {
      useLocation: () => new URL(url, 'https://example.org'), useNavigate: () => () => {},
      Link: ({ to, ...props }) => React.createElement('a', { ...props, href: to }),
    },
    '../themes/themes': catalog,
    '../themes/ThemeProvider': {
      useTheme: () => ({ mode: 'system', resolvedMode: 'light', themeId: 'classic', backgroundId: first.id }),
    },
    '../themes/themeAccess': {
      isThemeUnlocked: id => id === 'classic', isBackgroundUnlocked: id => id === first.id,
    },
    '../services/auth': { useAuth: () => ({ user: { id: 1 } }) },
    '../services/rewards': { useRewardsShop: () => ({ data: shop }) },
  })
  return renderToStaticMarkup(React.createElement(Settings))
}

test('Appearance opens by default with three tabs and server-priced options', async () => {
  const html = await renderSettings('/settings')
  assert.equal(html.match(/role="tab"/g).length, 3)
  assert.match(html, /aria-controls="settings-panel-appearance" aria-selected="true"/)
  assert.equal(html.match(/class="settings-choice settings-theme"/g).length, 3)
  assert.equal(html.match(/class="settings-choice settings-wallpaper"/g).length, 2)
  assert.match(html, /Đang dùng/)
  assert.match(html, /319/)
  assert.match(html, /137/)
  assert.doesNotMatch(html, /href="\/(pets|placement)|type="time"|Kiểm tra trình độ đầu vào|Quản lý linh thú|Ngôn ngữ/)
})

test('The reminders URL opens the complete translated schedule', async () => {
  const html = await renderSettings('/settings/reminders', 'en')
  assert.match(html, /aria-controls="settings-panel-reminders" aria-selected="true"/)
  assert.equal(html.match(/type="time"/g).length, 3)
  assert.equal(html.match(/type="checkbox"/g).length, 11)
  assert.match(html, /Monday.*Sunday/s)
  assert.match(html, /type="number" min="1" max="20"[^>]*value="3"/)
  assert.match(html, /Save settings/)
  assert.doesNotMatch(html, /notifications\.[a-z]/)
})

test('About preserves dictionary attribution and the two source links', async () => {
  const html = await renderSettings('/settings#about')
  assert.match(html, /aria-controls="settings-panel-about" aria-selected="true"/)
  assert.match(html, /OpenJLPT.*Jonathan Waller.*JMdict.*KANJIDIC2.*Tatoeba/s)
  assert.match(html, /\[EN\]/)
  assert.match(html, /github.com\/evanclan\/OpenJLPT/)
  assert.match(html, /creativecommons.org\/licenses\/by-sa\/4.0/)
  assert.equal(html.match(/target="_blank" rel="noreferrer"/g).length, 2)
})
