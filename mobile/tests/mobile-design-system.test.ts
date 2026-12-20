import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import React from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import ts from 'typescript'
import { themes } from '../../frontend/src/themes/themes'
import { contrastRatio, readableText } from '../src/theme/nativeStyle'

const require = createRequire(import.meta.url)
const native = {
  View: 'View', Text: 'Text', Pressable: 'Pressable', ScrollView: 'ScrollView', Modal: 'Modal',
  StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1, absoluteFill: {} },
}
let colors = themes.classic.palettes.light

function load<T>(file: string, extraMocks: Record<string, unknown>): T {
  const source = readFileSync(new URL(`../src/components/${file}.tsx`, import.meta.url), 'utf8')
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText
  const module = { exports: {} }
  const mocks: Record<string, unknown> = {
    'react-native': native,
    'react-native-safe-area-context': { SafeAreaView: 'SafeArea' },
    '@expo/vector-icons/Ionicons': 'Icon',
    'react-i18next': { useTranslation: () => ({ t: (key: string) => key }) },
    '../theme/ThemeProvider': { useTheme: () => ({ colors }) },
    ...extraMocks,
  }
  new Function('require', 'module', 'exports', code)((name: string) => name in mocks ? mocks[name] : require(name), module, module.exports)
  return module.exports as T
}

const ui = load<typeof import('../src/components/ui')>('ui', {
  '../../assets/icon.png': {}, './KeyboardLayout': {}, '../theme/nativeStyle': { readableText },
})
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

test('button tiers use theme surfaces and only the primary tier is solid', async () => {
  let renderer: ReactTestRenderer | undefined
  try {
    for (const theme of Object.values(themes)) for (const mode of ['light', 'dark'] as const) {
      colors = theme.palettes[mode]
      let selected = false
      const render = () => React.createElement(React.Fragment, null,
        React.createElement(ui.PrimaryButton, { title: 'Primary', onPress: () => { selected = true } }),
        React.createElement(ui.SecondaryButton, { title: 'Secondary', onPress: () => undefined }),
        React.createElement(ui.TextButton, { title: 'Text', onPress: () => undefined }),
      )
      await act(async () => { if (renderer) renderer.update(render()); else renderer = create(render()) })
      const buttons = renderer!.root.findAll(node => String(node.type) === 'Pressable')
      const styles = buttons.map(node => node.props.style({ pressed: false })[1])
      assert.deepEqual(styles.map(style => style.backgroundColor), [colors.primary, colors.card, 'transparent'])
      assert.deepEqual(styles.map(style => style.borderWidth), [0, 1, 0])
      await act(async () => buttons[0].props.onPress())
      assert.equal(selected, true)
    }
  } finally { await act(async () => renderer?.unmount()) }
})

test('selection controls remain horizontal and report selection and lock accessibility', async () => {
  const { SegmentedTabs, HorizontalFilterChips } = load<typeof import('../src/components/SelectionBar')>('SelectionBar', { './ui': ui })
  const values: string[] = []
  const options = [{ value: 'first', label: 'First' }, { value: 'second', label: 'Second', disabled: true }]
  let renderer: ReactTestRenderer | undefined
  try {
    for (const Component of [SegmentedTabs, HorizontalFilterChips]) {
      const element = React.createElement(Component, { label: 'Filters', options, value: 'first', onSelect: value => values.push(value) })
      await act(async () => { if (renderer) renderer.update(element); else renderer = create(element) })
      const root = renderer!.root
      assert.equal(root.find(node => String(node.type) === 'ScrollView').props.horizontal, true)
      const [first, locked] = root.findAll(node => String(node.type) === 'Pressable')
      assert.equal(first.props.accessibilityRole, Component === SegmentedTabs ? 'tab' : 'button')
      assert.equal(first.props.accessibilityState.selected, true)
      assert.equal(locked.props.disabled, true)
      assert.ok(root.findAll(node => String(node.type) === 'Text').every(node => node.props.numberOfLines === 1))
      await act(async () => first.props.onPress())
    }
    assert.deepEqual(values, ['first', 'first'])
  } finally { await act(async () => renderer?.unmount()) }
})

test('info sheet opens from its icon and closes through the native request', async () => {
  const { InfoBottomSheet } = load<typeof import('../src/components/InfoBottomSheet')>('InfoBottomSheet', { './ui': ui })
  let renderer: ReactTestRenderer | undefined
  try {
    await act(async () => { renderer = create(React.createElement(InfoBottomSheet, { title: 'Help' }, 'Details')) })
    const root = renderer!.root
    const modal = () => root.find(node => String(node.type) === 'Modal')
    assert.equal(modal().props.visible, false)
    await act(async () => root.find(node => String(node.type) === 'Pressable' && node.props.accessibilityLabel === 'Help').props.onPress())
    assert.equal(modal().props.visible, true)
    assert.equal(root.find(node => String(node.type) === 'ScrollView').find(node => String(node.type) === 'Text').props.children, 'Details')
    await act(async () => modal().props.onRequestClose())
    assert.equal(modal().props.visible, false)
  } finally { await act(async () => renderer?.unmount()) }
})

test('grouped rows forward their original action and banners expose their value', async () => {
  const { GroupedListCard, ListRow } = load<typeof import('../src/components/GroupedListCard')>('GroupedListCard', {
    './ui': ui, '../theme/nativeStyle': { readableText },
  })
  const clicks: string[] = []
  let renderer: ReactTestRenderer | undefined
  try {
    await act(async () => {
      renderer = create(React.createElement(React.Fragment, null,
        React.createElement(GroupedListCard, null,
          React.createElement(ListRow, { title: 'Notifications', onPress: () => clicks.push('notifications') }),
          React.createElement(ListRow, { title: 'Language' }),
        ),
        React.createElement(ui.EmptyBanner, { label: 'Balance', value: 0 }),
      ))
    })
    const root = renderer!.root
    await act(async () => root.find(node => String(node.type) === 'Pressable').props.onPress())
    assert.deepEqual(clicks, ['notifications'])
    const banner = root.find(node => String(node.type) === 'View' && node.props.accessibilityLabel === 'Balance: 0')
    assert.ok(banner.findAll(node => String(node.type) === 'Text').every(node => node.props.numberOfLines === 1))
  } finally { await act(async () => renderer?.unmount()) }
})

test('danger rows choose a readable red label in both theme modes', async () => {
  const { ListRow } = load<typeof import('../src/components/GroupedListCard')>('GroupedListCard', {
    './ui': ui, '../theme/nativeStyle': { readableText },
  })
  let renderer: ReactTestRenderer | undefined
  const element = () => React.createElement(ListRow, { title: 'Sign out', tone: 'danger', onPress: () => undefined })
  try {
    for (const theme of Object.values(themes)) for (const mode of ['light', 'dark'] as const) {
      colors = theme.palettes[mode]
      await act(async () => { if (renderer) renderer.update(element()); else renderer = create(element()) })
      const label = renderer!.root.find(node => String(node.type) === 'Text' && node.props.children === 'Sign out')
      const color = label.props.style[1][1].color
      assert.ok(['#b42318', '#fca5a5'].includes(color))
      assert.ok(contrastRatio(colors.card,color) >= 4.5)
    }
  } finally { await act(async () => renderer?.unmount()) }
})
