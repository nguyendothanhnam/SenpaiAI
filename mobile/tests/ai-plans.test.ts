import * as labels from '../../frontend/src/features/aiPackageLabels'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import React from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { createInstance } from 'i18next'
import ts from 'typescript'
import * as shared from '../../shared-games/ai-plans'
import { resources } from '../src/i18n/resources'

const require = createRequire(import.meta.url)
const date = '2099-05-02T00:00:00+07:00'
const plan: shared.AiEffectivePlan = {
  package: { code: 'standard', name: 'Standard', description: '' },
  version: 1, limits: { daily_tokens: 100, monthly_tokens: null },
  allowed_features: ['chat'],
  usage: { today_tokens: 2, month_tokens: 2 },
  quota_usage: { today_tokens: 85, month_tokens: 90 },
  timezone: 'Asia/Ho_Chi_Minh', ai_locked: false, enforcement_mode: 'enforce',
  reset_at: { day: date, month: '2099-06-01T00:00:00+07:00' },
  quota_alerts: [{ period: 'day', level: 'near', reset_at: date }],
}

test('Expo renders quota progress and localized warnings, refreshes after a quota error and opens the plan route', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const translator = createInstance()
  await translator.init({ resources, lng: 'vi' })
  const routes: string[] = []
  const keys: unknown[] = []
  let onError: ((error: unknown) => Promise<unknown>) | undefined
  let onSuccess: ((response: unknown) => unknown) | undefined
  let cleaned = false
  const mocks: Record<string, unknown> = {
    '../../../frontend/src/features/aiPackageLabels': labels,
    'react-native': { View: 'View' },
    'expo-router': { usePathname: () => '/chat', useRouter: () => ({ navigate: (route: string) => routes.push(route) }) },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 20, left: 0, right: 0 }) },
    'react-query': {
      useQuery: () => ({ data: plan }),
      useQueryClient: () => client,
    },
    'react-i18next': { useTranslation: () => ({ t: translator.getFixedT(null, 'settings'), i18n: translator }) },
    '../../../shared-games/ai-plans': shared,
    '../api/services': { api: { interceptors: { response: {
      use: (success: typeof onSuccess, error: typeof onError) => {
        onSuccess = success; onError = error; return 1
      },
      eject: () => { cleaned = true },
    } } } },
    '../utils/getErrorMessage': { getErrorMessage: () => '' },
    './ui': Object.fromEntries(['AppText', 'Button', 'Card', 'ErrorNotice', 'Muted', 'Progress'].map(name => [name, name])),
  }
  const client = { invalidateQueries: (key: unknown) => { keys.push(key); return Promise.resolve() } }
  const code = ts.transpileModule(readFileSync(new URL('../src/components/AiPlansPanel.tsx', import.meta.url), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText
  const module = { exports: {} as typeof import('../src/components/AiPlansPanel') }
  new Function('require', 'module', 'exports', code)((name: string) => name in mocks ? mocks[name] : require(name), module, module.exports)
  const { AiPlansPanel, AiPolicyNotice } = module.exports
  let renderer: ReactTestRenderer
  const show = () => React.createElement(React.Fragment, null, React.createElement(AiPlansPanel, { userId: 31 }),
    React.createElement(AiPolicyNotice, { userId: 31 }))
  await act(async () => { renderer = create(show()) })
  assert.match(JSON.stringify(renderer!.toJSON()), /Bạn sắp dùng hết hạn mức/)
  const progress = renderer!.root.findAll(node => String(node.type) === 'Progress')
  assert.equal(progress.length, 1)
  assert.equal(progress[0].props.current, 85)

  await act(async () => { onSuccess!({ headers: { 'x-ai-usage-changed': '1' } }) })
  await act(async () => {
    await onError!({ response: { data: { detail: { code: 'ai_token_quota_exhausted', reset_at: date } } } }).catch(() => {})
  })
  assert.deepEqual(keys, [shared.aiPlanQueryKey(31), shared.aiPlanQueryKey(31)])
  assert.match(JSON.stringify(renderer!.toJSON()), /Bạn không còn đủ token AI/)
  await act(async () => { await translator.changeLanguage('en'); renderer!.update(show()) })
  assert.match(JSON.stringify(renderer!.toJSON()), /enough AI tokens left/)
  const view = renderer!.root.findAll(node => String(node.type) === 'Button')
    .find(node => node.props.title === translator.t('aiPlans.viewUsage', { ns: 'settings' }))
  assert.ok(view)
  await act(async () => view.props.onPress())
  assert.deepEqual(routes, ['/ai-plan'])
  await act(async () => renderer!.unmount())
  assert.equal(cleaned, true)
})

test('profile links to the Expo AI plan screen directly after the theme shop in both languages', () => {
  const profile = readFileSync(new URL('../src/screens/ProfileScreen.tsx', import.meta.url), 'utf8')
  const actions = profile.split('\n').filter(line => line.includes('<ListRow'))
  const index = actions.findIndex(line => line.includes("router.push('/theme-shop')"))
  assert.ok(index >= 0)
  assert.match(actions[index + 1], /router\.push\('\/ai-plan'\)/)
  for (const lang of ['vi', 'en'] as const) {
    assert.equal(resources[lang].nav.aiPlan, resources[lang].payments.title)
  }
})
