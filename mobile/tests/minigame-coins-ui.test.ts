import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { createInstance } from 'i18next'
import * as coins from '../../shared-games/reward-client'
import { createRound, reduceRound } from '../../shared-games/session'
import { resources } from '../src/i18n/resources'
import { themes } from '../../frontend/src/themes/themes'

const require = createRequire(import.meta.url)
function load(path: string, mocks: Record<string, unknown>) {
  const code = ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText
  const module = { exports: {} as {
    useRoundCoins: typeof import('../src/features/minigames/useRoundCoins').useRoundCoins
    CoinReward: typeof import('../src/components/minigames/CoinReward').CoinReward
  } }
  new Function('require', 'module', 'exports', code)((name: string) => name in mocks ? mocks[name] : require(name), module, module.exports)
  return module.exports
}
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

test('Expo hook confirms wallet after finish, retries the same receipt and refreshes daily wallet queries', async () => {
  let stored: string | null = null, finishFails = true, active: ((state: string) => void) | undefined
  const invalidations: unknown[] = [], requests: { url: string; body: unknown }[] = []
  const { useRoundCoins } = load('../src/features/minigames/useRoundCoins.ts', {
    '@react-native-async-storage/async-storage': { getItem: async () => stored, setItem: async (_key: string, value: string) => { stored = value } },
    'react-native': { AppState: { addEventListener: (_: string, callback: typeof active) => { active = callback; return { remove: () => { active = undefined } } } } },
    '@games/reward-client': coins,
    '../../api/services': { api: { post: async (url: string, body: unknown) => {
      requests.push({ url, body })
      if (!url.endsWith('/finish')) return { data: { id: 'native-ticket' } }
      if (finishFails) throw Error('network')
      return { data: { receipt: 'native-ticket', coins: 20, balance: 70, status: 'awarded' } }
    } }, queryClient: { invalidateQueries: (key: unknown) => { invalidations.push(key); return Promise.resolve() } } },
  })
  let latest!: ReturnType<typeof useRoundCoins>, renderer: ReactTestRenderer | undefined
  function Harness() { latest = useRoundCoins(71); return null }
  try {
    await act(async () => { renderer = create(React.createElement(Harness)) })
    const round = createRound('falling', 'N5', 'easy', 8, 'reading', 'hiragana', 'native-finish')
    await act(async () => latest.begin(round.session))
    const ended = reduceRound(round, { type: 'quit' })
    await act(async () => latest.complete(ended.session))
    assert.equal(latest.state, 'pending'); assert.equal(latest.result, undefined)
    assert.equal(JSON.parse(stored!)[0].receipt, 'native-ticket')
    finishFails = false
    await act(async () => { active?.('active'); await new Promise(resolve => setTimeout(resolve, 10)) })
    assert.equal(latest.state, 'claimed'); assert.equal((latest as ReturnType<typeof useRoundCoins>).result?.balance, 70)
    assert.ok(invalidations.some(key => JSON.stringify(key) === JSON.stringify(['rewards', 71])))
    const calls = requests.filter(item => item.url.endsWith('/finish'))
    assert.equal(calls.length, 2); assert.equal(calls[0].url, calls[1].url)
    await act(async () => latest.complete(ended.session))
    assert.equal(requests.filter(item => item.url.endsWith('/finish')).length, 2)
  } finally { if (renderer) await act(async () => renderer!.unmount()) }
})

test('native reward summary renders vi/en, light/dark and a working retry button', async () => {
  const i18n = createInstance(); await i18n.init({ resources, lng: 'vi', defaultNS: 'common' })
  let colors = themes.classic.palettes.light
  const { CoinReward } = load('../src/components/minigames/CoinReward.tsx', {
    'react-native': { View: 'View' },
    'react-i18next': { useTranslation: () => ({ t: (key: string, options = {}) => i18n.t(key, options) }) },
    '../ui': Object.fromEntries(['AppText', 'Button', 'Card', 'Muted'].map(name => [name, name])),
    '../../theme/ThemeProvider': { useTheme: () => ({ colors }) },
  })
  let renderer: ReactTestRenderer | undefined, retried = 0
  try {
    for (const language of ['vi', 'en']) for (const mode of ['light', 'dark'] as const) {
      await i18n.changeLanguage(language); colors = themes.classic.palettes[mode]
      await act(async () => { renderer = create(React.createElement(CoinReward, { state: 'pending', retry: () => retried++ })) })
      assert.ok(JSON.stringify(renderer!.toJSON()).includes(i18n.t('minigameCoins.pending')))
      await act(async () => renderer!.root.find(node => String(node.type) === 'Button').props.onPress())
      const result = { coins: 20, balance: 70, status: 'awarded', breakdown: { base: 5, correct: 10, perfect: 5, capped: 0 }, policy: { daily_cap: 100 }, earned_today: 20 } as coins.CoinResult
      await act(async () => renderer!.update(React.createElement(CoinReward, { state: 'claimed', result, retry: () => retried++ })))
      assert.ok(JSON.stringify(renderer!.toJSON()).includes(i18n.t('minigameCoins.balance', { count: 70 })))
      await act(async () => renderer!.unmount()); renderer = undefined
    }
    assert.equal(retried, 4)
  } finally { if (renderer) await act(async () => renderer!.unmount()) }
})
