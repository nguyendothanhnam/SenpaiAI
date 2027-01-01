import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { createInstance } from 'i18next'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { resources } from '../src/i18n/resources'
const require = createRequire(import.meta.url)
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

test('Expo free recognition uses CNN, has no lookup filters and opens only the chosen prediction', async () => {
  const i18n = createInstance(); await i18n.init({ resources, lng: 'vi', defaultNS: 'mobile' })
  let target = '', available = true
  let response: Record<string, unknown> = { success: true, engine: 'kanji-cnn-v1', score_kind: 'cnn_score', low_confidence: true, predictions: [{ kanji: '日', confidence: .51 }, { kanji: '目', confidence: .49 }] }
  const calls: Record<string, unknown>[] = [], routes: unknown[] = []
  const mocks: Record<string, unknown> = {
    'react-native': { Image: 'Image', View: 'View', Pressable: 'Pressable', ScrollView: 'ScrollView',
      StyleSheet: { create: (value: unknown) => value }, useWindowDimensions: () => ({ height: 568 }) },
    'expo-router': { useLocalSearchParams: () => ({ character: target }), useFocusEffect() {}, router: { push: (value: unknown) => routes.push(value) } },
    'react-query': { useQuery: ([key]: string[]) => ({ data: key === 'kanji-model-info' ? { available, classes_count: 612, supported_jlpt: ['N5', 'N4', 'N3'], supported_kanji: ['日', '目'] } : key === 'kanji-writing-supported' ? { kanji: ['日'] } : { items: [] } }) },
    'react-i18next': { useTranslation: (ns: string) => ({ i18n, t: (key: string, options = {}) => i18n.t(key, { ns, ...options }) }) },
    '../api/kanjiWriting': { writingAPI: { recognize: async (payload: Record<string, unknown>) => { calls.push(payload); return response } } },
    '../api/phase3': { kanjiAPI: {} }, '../features/kanji/handwriting': { recognitionPayload: () => ({ image_data: 'png', strokes: [] }) },
    '../components/KanjiDrawingCanvas': { KanjiDrawingCanvas: 'Drawing' },
    '../components/InfoBottomSheet': { InfoBottomSheet: 'Info' },
    '../theme/ThemeProvider': { useTheme: () => ({ colors: {} }) },
    '../components/ui': Object.fromEntries(['AppText', 'Button', 'Card', 'ErrorNotice', 'Muted', 'Screen', 'Title'].map(name => [name, name])),
    '../components/StrokeAnimation': { StrokeAnimation: 'Animation' }, '../utils/getErrorMessage': { getErrorMessage: () => 'offline' },
  }
  const code = ts.transpileModule(readFileSync(new URL('../src/screens/KanjiWritingScreen.tsx', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText
  const module = { exports: {} as typeof import('../src/screens/KanjiWritingScreen') }
  new Function('require', 'module', 'exports', code)((key: string) => key in mocks ? mocks[key] : require(key), module, module.exports)
  const frame = globalThis.requestAnimationFrame
  globalThis.requestAnimationFrame = callback => { callback(0); return 0 }
  let renderer: ReactTestRenderer | undefined
  const pause = () => new Promise<void>(resolve => setTimeout(resolve, 15))
  const mount = async () => { await act(async () => { renderer = create(React.createElement(module.exports.KanjiWritingScreen)) }) }
  const dispose = async () => { if (renderer) await act(async () => renderer!.unmount()) }
  const draw = async () => { await act(async () => renderer!.root.find(n => String(n.type) === 'Drawing').props.onChange([[{ x: 1, y: 1 }], [{ x: 10, y: 10 }]])) }
  const recognize = () => renderer!.root.find(n => String(n.type) === 'Button' && n.props.title === i18n.t(target ? 'writing.check' : 'writing.recognize'))
  try {
    await mount(); assert.equal(renderer!.root.findAll(n => String(n.type).includes('Filter')).length, 0)
    assert.equal(renderer!.root.findAll(n => String(n.type) === 'Button').length, 1)
    await draw(); await act(async () => { recognize().props.onPress(); await pause() })
    assert.equal(calls[0].cnn_only, true); assert.equal(calls[0].lookup_mode, undefined)
    assert.deepEqual(routes, [])
    const suggestions = () => renderer!.root.findAll(n => String(n.type) === 'Pressable')
    assert.equal(renderer!.root.find(n => String(n.type) === 'ScrollView').props.horizontal, true)
    assert.deepEqual(suggestions().map(n => n.props.accessibilityLabel.split(' · ')[0]), ['日', '目'])
    assert.equal(renderer!.root.find(n => String(n.type) === 'Drawing').props.maxSize, 244)
    await act(async () => suggestions()[1].props.onPress())
    assert.deepEqual(routes, [{ pathname: '/kanji/[character]', params: { character: '目' } }])
    // Old backend must not silently claim hybrid scores came from CNN.
    await draw(); response = { success: true, engine: 'lookup-hybrid-v1', predictions: [{ kanji: '日' }] }
    await act(async () => { recognize().props.onPress(); await pause() })
    assert.equal(renderer!.root.find(n => String(n.type) === 'ErrorNotice').props.message, i18n.t('kanjiCnn.unavailable', { ns: 'common' }))
    assert.equal(suggestions().length, 0)
    await dispose(); available = false; await mount(); await draw(); assert.equal(recognize().props.disabled, true)
    // Guided practice keeps its original API and screen.
    await dispose(); available = true; target = '日'; await mount(); await draw()
    response = { success: true, predictions: [{ kanji: '日', confidence: .9 }] }
    await act(async () => { recognize().props.onPress(); await pause() })
    assert.equal(calls.at(-1)?.cnn_only, undefined)
  } finally { await dispose(); globalThis.requestAnimationFrame = frame }
})
