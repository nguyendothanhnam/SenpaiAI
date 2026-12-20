import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import axios from 'axios'
import { createInstance } from 'i18next'
import React from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import ts from 'typescript'
import * as achievementBadge from '../../frontend/src/services/achievementBadge'
import * as badgeTypes from '../../frontend/src/services/badgeTypes'
import type { BadgeCollection, LearningBadge } from '../../frontend/src/services/badgeTypes'
import type { AchievementBadgeProps } from '../src/components/AchievementBadge'
import { themes } from '../../frontend/src/themes/themes'
import { createBadgesAPI } from '../src/api/badges'
import type { AppNotification } from '../src/api/reminders'
import * as logic from '../src/features/badges/logic'
import { notificationCopy, notificationTarget } from '../src/features/reminders/logic'
import { resources } from '../src/i18n/resources'
import { contrastRatio, readableText } from '../src/theme/nativeStyle'

const earnedAt = '2026-12-20T08:40:00Z'
const badge = (code: string, overrides: Partial<LearningBadge> = {}): LearningBadge => ({
  code, group: code, tier: 'bronze', rarity: 'common', name_key: `badges.catalog.${code}.name`,
  description_key: `badges.catalog.${code}.description`, icon: 'Flame', threshold: 3, progress: 3,
  hidden: false, reward_coins: 0, coins_granted: 0, earned_at: earnedAt, seen_at: null, pin_slot: null,
  ...overrides,
})

const items = [badge('streak'), badge('daily', { pin_slot: 2 }), badge('writing', { earned_at: null, progress: 0 }),
  badge('kanji', { pin_slot: 1 }), badge('grammar', { seen_at: earnedAt })]
const collection: BadgeCollection = { items, pin_limit: 3, lifetime_coin_cap: 12 }

async function translations(lng: 'vi' | 'en' = 'en') {
  const i18n = createInstance()
  await i18n.init({ lng, resources, defaultNS: 'common', interpolation: { escapeValue: false } })
  const profile = { t: i18n.getFixedT(null, 'profile'), i18n }
  const common = { t: i18n.getFixedT(null, 'common'), i18n }
  return { i18n, useTranslation: (namespace: string) => namespace === 'profile' ? profile : common }
}

test('Expo uses existing badge endpoints without submitting identity, progress, rewards or pin positions', async () => {
  const client = axios.create()
  const requests: { method?: string; url?: string; data: unknown; signal: unknown }[] = []
  client.defaults.adapter = async config => {
    requests.push({ method: config.method, url: config.url, data: config.data, signal: config.signal })
    return { data: collection, status: 200, statusText: 'OK', headers: {}, config }
  }
  const api = createBadgesAPI(client)
  const { signal } = new AbortController()
  await api.evaluate(signal)
  await api.unseen(signal)
  await api.markSeen()
  await api.setPin(items[0], true)
  await api.setPin(items[0], false)
  assert.deepEqual(requests.map(({ method, url, data }) => [method, url, data]), [
    ['post', '/badges/evaluate', undefined], ['get', '/badges/unseen', undefined],
    ['post', '/badges/seen', undefined], ['put', '/badges/streak/bronze/pin', undefined],
    ['delete', '/badges/streak/bronze/pin', undefined],
  ])
  assert.equal(requests[0].signal, signal)
  assert.equal(requests[1].signal, signal)
})

test('badge groups, locks and pin order use only server data', () => {
  assert.deepEqual(logic.getPinnedBadges(items).map(item => item.code), ['kanji', 'daily'])
  assert.deepEqual(logic.groupBadges(items, 'writing', 'locked'), [['writing', [items[2]]]])
  assert.deepEqual(logic.groupBadges(items, 'writing', 'earned'), [])
  assert.equal(logic.groupBadges(items, 'all', 'pinned').length, 2)
  assert.equal(logic.countNewBadgeNotices([items[0], items[0], items[2], items[4]], new Set()), 1)
  assert.equal(items[1].pin_slot, 2)
})

test('medal tones stay readable in every mobile light and dark theme', () => {
  for (const theme of Object.values(themes)) for (const mode of ['light', 'dark'] as const) {
    const palette = theme.palettes[mode]
    for (const tone of Object.values(logic.badgeTones[mode])) {
      assert.ok(contrastRatio(palette.bgElevated, readableText(palette.bgElevated, tone, [palette.text])) >= 4.5)
    }
  }
})

test('badge notifications use shared vi/en and allow only the server badge route', async () => {
  const item: AppNotification = {
    id: 1, type: 'badge_earned', title: 'fallback', body: 'fallback', url: '/profile?tab=badges',
    data: { badge_code: 'streak', tier: 'bronze' }, created_at: earnedAt, read_at: null,
  }
  const { i18n } = await translations()
  assert.equal(notificationTarget(item.url, item.type), '/badges')
  assert.equal(notificationTarget(item.url, 'daily_task'), '/notifications')
  for (const url of ['/profile?tab=badges&next=https://example.com', '//example.com/profile?tab=badges', '/profile?tab=overview']) {
    assert.equal(notificationTarget(url, item.type), '/notifications')
  }
  assert.deepEqual(notificationCopy(item, i18n), { title: 'New learning badge', body: 'You earned Steady rhythm · Bronze.' })
  await i18n.changeLanguage('vi')
  assert.deepEqual(notificationCopy(item, i18n), { title: 'Huy hiệu học tập mới', body: 'Bạn vừa đạt Giữ nhịp học · Bậc Đồng.' })
  assert.equal(notificationCopy({ ...item, data: { badge_code: 'bad:thing', tier: 'silver' } }, i18n).body, 'Bạn vừa đạt 1 huy hiệu học tập.')
})

const require = createRequire(import.meta.url)
function loadComponent(path: string, mocks: Record<string, unknown>) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8')
  const js = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
  } }).outputText
  // Replace native host boundaries while rendering the actual feature component.
  const module = { exports: {} as Record<string, React.ComponentType<{ userId?: number }>> }
  new Function('require', 'module', 'exports', js)((name: string) => name in mocks ? mocks[name] : require(name), module, module.exports)
  return module.exports
}

const hostStyles = { row: {} }
const colors = { text: '#ffffff', bgElevated: '#171719', primary: '#fdb968' }
const keys = {
  badgeCollectionKey: (id: number) => ['learning-badges', id, 'collection'],
  unseenBadgesKey: (id: number) => ['learning-badges', id, 'unseen'],
}
const byHost = (renderer: ReactTestRenderer, name: string) => renderer.root.findAll(node => node.type === name)

test('native medal supports text and SVG components and removes effects when locked', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const { AchievementBadge: component } = loadComponent('../src/components/AchievementBadge.tsx', {
    'react-native': { Text: 'Text', View: 'View', StyleSheet: { create: (style: unknown) => style, absoluteFill: {} } },
    'react-native-svg': { default: 'Svg', __esModule: true, Defs: 'Defs', G: 'G', LinearGradient: 'LinearGradient', Path: 'Path', Stop: 'Stop' },
    '../../../frontend/src/services/achievementBadge': achievementBadge,
  })
  const AchievementBadge = component as React.ComponentType<AchievementBadgeProps>
  let renderer!: ReactTestRenderer
  try {
    await act(async () => { renderer = create(React.createElement(AchievementBadge, { tier: 'gold', unlocked: true, icon: '漢' })) })
    assert.equal(byHost(renderer, 'Svg')[0].props.width, 48)
    assert.equal(byHost(renderer, 'G').length, 1)
    assert.equal(byHost(renderer, 'Stop').length, 3)
    assert.equal(byHost(renderer, 'Text')[0].props.children, '漢')
    assert.equal(byHost(renderer, 'Text')[0].props.style.color, '#92400E')
    const shape = byHost(renderer, 'Path').find(path => path.props.strokeWidth === 1.25)?.props.d
    const Icon = ({ color }: { color?: string }) => React.createElement('Icon', { color })
    await act(async () => renderer.update(React.createElement(AchievementBadge, {
      tier: 'gold', unlocked: false, size: 32, label: 'Gold', icon: React.createElement(Icon),
    })))
    assert.equal(byHost(renderer, 'Svg')[0].props.width, 32)
    assert.equal(byHost(renderer, 'View')[0].props.accessibilityLabel, 'Gold')
    assert.equal(byHost(renderer, 'View')[0].props.style[1].opacity, 0.55)
    assert.equal(byHost(renderer, 'Path').find(path => path.props.strokeWidth === 1.25)?.props.d, shape)
    assert.equal(byHost(renderer, 'G').length, 0)
    assert.equal(byHost(renderer, 'Icon')[0].props.color, '#374151')
    const svg = React.createElement('Svg', { fill: 'none' },
      React.createElement('Path', { d: 'M0 0h8v8H0Z', stroke: '#FF0000', fill: 'none' }))
    await act(async () => renderer.update(React.createElement(AchievementBadge, { tier: 'silver', unlocked: false, icon: svg })))
    const customPath = byHost(renderer, 'Path').find(path => path.props.d === 'M0 0h8v8H0Z')
    assert.equal(customPath?.props.stroke, '#374151')
    assert.equal(customPath?.props.fill, 'none')
  } finally { await act(async () => renderer?.unmount()) }
})

test('native screen filters and expands locked badges, and limits rapid pin and seen requests', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const locale = await translations()
  const calls: unknown[][] = []
  const invalidation: unknown[] = []
  let data = collection
  let account = 7
  let onSessionChange = () => undefined as void
  let mutationSignal: AbortSignal | undefined
  let completePin!: () => void
  let renderer!: ReactTestRenderer
  const { BadgesScreen } = loadComponent('../src/screens/BadgesScreen.tsx', {
    'react-native': { Pressable: 'Pressable', View: 'View', StyleSheet: { create: (style: unknown) => style },
      useWindowDimensions: () => ({ width: 320, fontScale: 1 }) },
    'react-i18next': locale,
    '@expo/vector-icons/Ionicons': 'Ionicons',
    'react-query': { useQueryClient: () => ({ invalidateQueries: (key: unknown) => { invalidation.push(key); return Promise.resolve() } }) },
    '../../../frontend/src/services/badgeTypes': badgeTypes,
    '../../../frontend/src/services/achievementBadge': achievementBadge,
    '../api/services': {
      session: {
        getSnapshot: () => ({ user: { id: account } }),
        subscribe: (listen: () => void) => { onSessionChange = listen; return () => undefined },
      },
      badgesAPI: {
        setPin: (item: LearningBadge, desired: boolean, signal: AbortSignal) => {
          calls.push([item.code, desired])
          mutationSignal = signal
          return new Promise<void>(resolve => { completePin = resolve })
        },
        markSeen: async () => { calls.push(['seen']) },
      },
    },
    '../auth/AuthProvider': { useAuth: () => ({ user: { id: 7 } }) },
    '../components/BadgeGlyph': 'BadgeGlyph',
    '../components/SelectionBar': { HorizontalFilterChips: 'Chips' },
    '../components/ui': { AppText: 'Text', Button: 'Button', Card: 'Card', ErrorNotice: 'ErrorNotice',
      Muted: 'Muted', Progress: 'Progress', Screen: 'Screen', Title: 'Title', styles: hostStyles },
    '../features/badges/logic': logic,
    '../features/badges/useBadges': { ...keys, useBadgeCollection: () => ({ data }) },
    '../theme/ThemeProvider': { useTheme: () => ({ colors, resolvedMode: 'dark' }) },
    '../theme/nativeStyle': { readableText },
    '../utils/date': { formatTimestamp: () => '20 Dec 2026' },
  })

  await act(async () => { renderer = create(React.createElement(BadgesScreen)) })
  assert.equal(byHost(renderer, 'Ionicons').filter(node => node.props.name === 'checkmark').length, 4)
  const filter = () => byHost(renderer, 'Chips')[1]
  const button = (label: string) => byHost(renderer, 'Button').find(item => item.props.accessibilityLabel === label)
  await act(async () => { filter().props.onSelect('locked') })
  assert.equal(byHost(renderer, 'BadgeGlyph').length, 1)
  assert.equal(byHost(renderer, 'BadgeGlyph')[0].props.badge.code, 'writing')
  await act(async () => { byHost(renderer, 'Pressable')[0].props.onPress() })
  assert.equal(byHost(renderer, 'Pressable')[0].props.accessibilityState.expanded, true)
  assert.match(JSON.stringify(renderer.toJSON()), /standard difficulty or above/)
  await act(async () => { filter().props.onSelect('all') })
  const pin = button('Pin Steady rhythm, Bronze')!
  assert.equal(pin.props.disabled, false)
  await act(async () => { pin.props.onPress(); pin.props.onPress() })
  assert.deepEqual(calls, [['streak', true]])
  await act(async () => {
    data = { ...collection, items: items.map(item => item.code === 'streak' ? { ...item, pin_slot: 3 } : item) }
    completePin()
  })
  assert.equal(button('Pin Grammar patterns, Bronze')?.props.disabled, true)
  assert.equal(button('Unpin Steady rhythm, Bronze')?.props.disabled, false)
  await act(async () => { byHost(renderer, 'Button').find(item => item.props.title === 'Mark 3 new badges as seen')?.props.onPress() })
  assert.deepEqual(calls, [['streak', true], ['seen']])
  assert.deepEqual(invalidation, [keys.badgeCollectionKey(7), keys.unseenBadgesKey(7), keys.badgeCollectionKey(7), keys.unseenBadgesKey(7)])
  assert.ok(byHost(renderer, 'Card').some(item => item.props.style?.flexBasis === '100%'))
  await act(async () => { button('Unpin Steady rhythm, Bronze')?.props.onPress() })
  await act(async () => { account = 8; onSessionChange(); completePin() })
  assert.equal(mutationSignal?.aborted, true)
  assert.equal(invalidation.length, 4)
  await act(async () => { renderer.unmount() })
})

test('foreground toast announces once, does not intercept taps and pauses on background', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const locale = await translations('vi')
  const announcements: string[] = []
  const cancelled: unknown[] = []
  let active = true
  let options: { enabled: boolean; refetchInterval: number | false } | undefined
  const client = { invalidateQueries: () => undefined, cancelQueries: (key: unknown) => cancelled.push(key) }
  const { default: BadgeNotice } = loadComponent('../src/components/BadgeNotice.tsx', {
    '@expo/vector-icons/Ionicons': 'Ionicon',
    'react-native': { Platform: { OS: 'ios' }, View: 'View',
      AccessibilityInfo: { announceForAccessibility: (copy: string) => announcements.push(copy) } },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ left: 0, right: 0, bottom: 12 }) },
    'react-i18next': locale,
    'react-query': {
      useQuery: (_key: unknown, _query: unknown, config: typeof options) => { options = config; return { data: items } },
      useQueryClient: () => client,
    },
    '../api/services': { badgesAPI: {} },
    '../features/badges/logic': logic,
    '../features/badges/useBadges': keys,
    '../features/reminders/NotificationProvider': { notificationKey: ['mobile-notifications'], useNotifications: () => ({ active }) },
    '../theme/ThemeProvider': { useTheme: () => ({ colors }) },
    './ui': { AppText: 'Text', Card: 'Card' },
  })
  let renderer!: ReactTestRenderer
  const notice = () => React.createElement(BadgeNotice, { userId: 7 })
  await act(async () => { renderer = create(notice()) })
  assert.equal(byHost(renderer, 'View')[0].props.pointerEvents, 'none')
  assert.deepEqual(announcements, ['Bạn vừa đạt 3 huy hiệu học tập.'])
  assert.equal(options?.refetchInterval, 45_000)
  await act(async () => { active = false; renderer.update(notice()) })
  assert.equal(renderer.toJSON(), null)
  assert.equal(options?.enabled, false)
  assert.deepEqual(cancelled, [keys.unseenBadgesKey(7)])
  await act(async () => { active = true; renderer.update(notice()) })
  assert.equal(announcements.length, 1)
  assert.equal(renderer.toJSON(), null)
  await act(async () => { renderer.unmount() })
})
