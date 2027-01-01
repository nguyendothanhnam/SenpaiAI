import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { createInstance } from 'i18next'
import { GAMES, LEVELS } from '../../shared-games/types'
import { availability } from '../../shared-games/availability'
import { allowedLevels } from '../../shared-games/level-policy'
import { EMPTY_STATS, statsKey } from '../../shared-games/stats'
import { themes } from '../../frontend/src/themes/themes'
import { resources } from '../src/i18n/resources'
import { colorAlpha, gradientColors, readableText } from '../src/theme/nativeStyle'

const require = createRequire(import.meta.url)
function load(path: string, mocks: Record<string, unknown>) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8')
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText
  const module = { exports: {} as Record<string, React.ComponentType> }
  new Function('require', 'module', 'exports', code)((name: string) => name in mocks ? mocks[name] : require(name), module, module.exports)
  return module.exports
}
test('catalog filters follow actual availability; help and start retain their original game and route', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const i18n = createInstance()
  await i18n.init({ resources, lng: 'vi', defaultNS: 'common' })
  const user = { id: 42, current_jlpt_level:'N3' }
  const routes: unknown[] = [], reads: string[] = []
  const stats = { version: 1, entries: {
    [statsKey('falling', 'N5', 'normal', 'reading')]: { ...EMPTY_STATS, highScore: 120 },
    [statsKey('falling', 'N3', 'hard', 'meaning')]: { ...EMPTY_STATS, highScore: 950 },
    [statsKey('memory', 'N3', 'normal', 'hiragana')]: { ...EMPTY_STATS, highScore: 80 },
  } }
  const native = { View: 'View', Pressable: 'Pressable', ScrollView: 'ScrollView', StyleSheet: { create: (value: unknown) => value } }
  const { HorizontalFilterChips } = load('../src/components/SelectionBar.tsx', {
    'react-native': native, '@expo/vector-icons/Ionicons': 'Icon',
    '../theme/ThemeProvider': { useTheme: () => ({ colors: themes['than-khe'].palettes.dark }) },
    './ui': { AppText: 'AppText' },
  })
  const { MiniGamesScreen } = load('../src/screens/MiniGamesScreen.tsx', {
    '@games/types': { GAMES, LEVELS }, '@games/availability': { availability }, '@games/level-policy': { allowedLevels },
    '../components/minigames/GameGuide': { GameGuide: 'Guide' },
    '../components/minigames/CoinOverview': { CoinOverview: 'CoinOverview' },
    'react-native': native,
    '@expo/vector-icons/Ionicons': 'Icon',
    'expo-router': { router: { push: (route: unknown) => routes.push(route) }, useFocusEffect: (callback: () => () => void) => React.useEffect(callback, [callback]) },
    'react-i18next': { useTranslation: (ns: string) => ({ t: (key: string, options = {}) => i18n.t(key, { ns, ...options }), i18n }) },
    '../auth/AuthProvider': { useAuth: () => ({ user }) },
    '../features/minigames/native': { gameStore: { read: async (account: string) => { reads.push(account); return stats } } },
    '../components/ui': Object.fromEntries(['AppText', 'Button', 'Card', 'EmptyBanner', 'ErrorNotice', 'IconButton', 'Screen'].map(name => [name, name])),
    '../components/InfoBottomSheet': { InfoBottomSheet: 'Info' },
    '../components/SelectionBar': { HorizontalFilterChips },
    '../theme/ThemeProvider': { useTheme: () => ({ colors: themes['than-khe'].palettes.dark }), nativeThemes: themes },
    '../theme/nativeStyle': { colorAlpha, gradientColors, readableText },
  })
  let renderer: ReactTestRenderer | undefined
  const texts = () => renderer!.root.findAll(node => String(node.type) === 'AppText')
  const headers = () => texts().filter(node => node.props.accessibilityRole === 'header'
    && node.props.children !== i18n.t('mobile:battleRooms.title')).map(node => node.props.children)
  const tap = async (label: string) => { await act(async () => renderer!.root.find(node => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function').props.onPress()) }
  try {
    await act(async () => { renderer = create(React.createElement(MiniGamesScreen)) })
    assert.deepEqual(reads, ['42'])
    assert.ok(texts().some(node => node.props.accessibilityRole === 'header' && node.props.children === i18n.t('mobile:battleRooms.title')))
    for (const [title, mode] of [[i18n.t('roomBattle.create'), 'create'], [i18n.t('mobile:battleRooms.enterCode'), 'join']]) {
      const entry = renderer!.root.find(node => String(node.type) === 'Button' && node.props.title === title)
      await act(async () => entry.props.onPress())
      assert.deepEqual(routes.at(-1), { pathname: '/games/rooms', params: { mode } })
    }
    assert.equal(headers().length, GAMES.length)
    assert.ok(!headers().includes(resources.vi.common.minigames.title))
    const scoreLabel = i18n.t('minigames.highScore', { score: 950 })
    assert.equal(renderer!.root.findAll(node => String(node.type) === 'View' && node.props.accessibilityLabel === scoreLabel).length, 1)
    for (const level of ['N5', 'N4', 'N3'] as const) {
      await tap(level)
      const expected = GAMES.filter(game => availability(game, level).enabled)
      assert.deepEqual(headers(), expected.map(game => i18n.t(`minigames.games.${game}.name`)))
      assert.equal(renderer!.root.find(node => String(node.type) === 'Pressable' && node.props.accessibilityLabel === level).props.accessibilityState.selected, true)
    }
    await tap(resources.vi.mobile.minigames.catalog.all)
    assert.equal(headers().length, GAMES.length)
    user.current_jlpt_level='N5'
    await act(async()=>renderer!.update(React.createElement(MiniGamesScreen)))
    assert.equal(renderer!.root.findAll(node=>String(node.type)==='Pressable'&&node.props.accessibilityLabel==='N3').length,0)
    for(const level of ['N4','N3','N2','N1']) {const button=renderer!.root.find(node=>String(node.type)==='Pressable'&&node.props.accessibilityLabel===i18n.t('arcade.lockedLevel',{level}));assert.equal(button.props.disabled,true)}
    user.current_jlpt_level='N3'
    await act(async()=>renderer!.update(React.createElement(MiniGamesScreen)))
    for (const game of GAMES) {
      const name = i18n.t(`minigames.games.${game}.name`)
      const guide = renderer!.root.find(node => String(node.type) === 'IconButton' && node.props.label === `${i18n.t('gameHelp.title')} · ${name}`)
      assert.equal(guide.props.icon, 'help-circle-outline')
      await act(async () => guide.props.onPress())
      assert.equal(renderer!.root.find(node => String(node.type) === 'Guide').props.game, game)
      await act(async () => renderer!.root.find(node => String(node.type) === 'Guide').props.onClose())
      const playLabel = `${i18n.t('mobile:minigames.catalog.playNow')} · ${name}`
      assert.equal(renderer!.root.find(node => String(node.type) === 'Button' && node.props.accessibilityLabel === playLabel).props.variant, 'primary')
      await tap(playLabel)
      assert.deepEqual(routes.at(-1), { pathname: '/games/[game]', params: { game, level:'N3' } })
    }
    assert.deepEqual(reads, ['42']) // Filtering never re-reads or changes the account's statistics.
    await i18n.changeLanguage('en')
    await act(async () => renderer!.update(React.createElement(MiniGamesScreen)))
    assert.equal(headers()[0], resources.en.common.minigames.games.falling.name)
    assert.ok(texts().some(node => node.props.children === resources.en.mobile.minigames.catalog.notice))
    assert.ok(texts().some(node => node.props.children === resources.en.mobile.minigames.catalog.japanese.falling))
  } finally { await act(async () => renderer?.unmount()) }
})

test('compact minigame banner uses the server daily cap and keeps reward rules in its sheet', async () => {
  const i18n = createInstance()
  await i18n.init({ resources, lng: 'vi', defaultNS: 'common' })
  let info: unknown
  const { CoinOverview } = load('../src/components/minigames/CoinOverview.tsx', {
    'react-native': { View: 'View', StyleSheet: { create: (value: unknown) => value } },
    'react-query': { useQuery: ([key]: string[]) => key === 'rewards' ? { data: { points_balance: 350 } } : { data: info } },
    'react-i18next': { useTranslation: () => ({ t: i18n.t.bind(i18n), i18n }) },
    '../../api/services': { api: {}, rewardsAPI: {} }, '../../theme/ThemeProvider': { useTheme: () => ({ colors: {} }) },
    '../ui': { AppText: 'AppText', Muted: 'Muted' }, '../InfoBottomSheet': { InfoBottomSheet: 'Info' },
  })
  let renderer: ReactTestRenderer | undefined
  const element = () => React.createElement(CoinOverview as React.ComponentType<{ account: number }>, { account: 42 })
  try {
    await act(async () => { renderer = create(element()) })
    const summary = () => renderer!.root.find(node => String(node.type) === 'AppText' && node.props.numberOfLines === 1)
    assert.ok(summary().props.children.includes('—/—'))
    info = { earned_today: 20, remaining_today: 55, timezone: 'Asia/Ho_Chi_Minh', policy: { daily_cap: 75, maximum: 20 } }
    await act(async () => renderer!.update(element()))
    assert.equal(summary().props.children, 'Ví: 350 xu • Hôm nay: 20/75 xu')
    const sheet = renderer!.root.find(node => String(node.type) === 'Info')
    assert.equal(sheet.props.title, i18n.t('minigameCoins.title'))
    assert.ok(sheet.findAll(node => String(node.type) === 'AppText').some(node => node.props.children === i18n.t('minigameCoins.rules')))
  } finally { await act(async () => renderer?.unmount()) }
})

test('main header retains notifications and opens settings and companion, while games keep their own header', async () => {
  const routes: string[] = []
  const { AppHeaderActions } = load('../src/components/AppHeaderActions.tsx', {
    'react-native': { View: 'View' },
    'expo-router': { router: { push: (route: string) => routes.push(route) } },
    'react-i18next': { useTranslation: (namespace: string) => ({
      t: () => namespace === 'pets' ? resources.vi.pets.pageTitle : resources.vi.nav.settings,
    }) },
    './NotificationBell': { NotificationBell: 'Bell' }, './ui': { IconButton: 'IconButton' },
  })
  const { default: GamesRoute } = load('../app/games/index.tsx', {
    'expo-router': { Stack: { Screen: 'HeaderOptions' } },
    'react-i18next': { useTranslation: () => ({ t: () => resources.vi.common.minigames.title }) },
    '../../src/screens/MiniGamesScreen': { MiniGamesScreen: 'Catalog' },
  })
  let renderer: ReactTestRenderer | undefined
  try {
    await act(async () => { renderer = create(React.createElement(AppHeaderActions)) })
    assert.equal(renderer!.root.findAll(node => String(node.type) === 'Bell').length, 1)
    const settings = renderer!.root.find(node => String(node.type) === 'IconButton' && node.props.icon === 'settings-outline')
    const companion = renderer!.root.find(node => String(node.type) === 'IconButton' && node.props.icon === 'paw-outline')
    assert.equal(settings.props.label, resources.vi.nav.settings)
    assert.equal(companion.props.label, resources.vi.pets.pageTitle)
    await act(async () => settings.props.onPress())
    await act(async () => companion.props.onPress())
    assert.deepEqual(routes, ['/(tabs)/personal/settings', '/pets'])
    await act(async () => renderer!.update(React.createElement(GamesRoute)))
    assert.equal(renderer!.root.find(node => String(node.type) === 'HeaderOptions').props.options.headerRight, undefined)
    assert.equal(renderer!.root.findAll(node => String(node.type) === 'Catalog').length, 1)
  } finally { await act(async () => renderer?.unmount()) }
})
