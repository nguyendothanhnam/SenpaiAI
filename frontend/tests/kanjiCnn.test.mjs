import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import React from 'react'
import * as runtime from 'react/jsx-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { createInstance } from 'i18next'
import ts from 'typescript'

function setup(language = 'vi', props = {}) {
  const i18n = createInstance()
  i18n.init({ lng: language, resources: { [language]: { common: JSON.parse(readFileSync(new URL(`../src/i18n/locales/${language}/common.json`, import.meta.url), 'utf8')) } }, defaultNS: 'common', initImmediate: false })
  let cursor = 0, response = { success: true, engine: 'kanji-cnn-v1', score_kind: 'cnn_score', low_confidence: true, predictions: [{ kanji: '日', confidence: .51 }, { kanji: '目', confidence: .49 }] }
  const slots = [], requests = [], queries = []
  const model = { data: { available: true, classes_count: 612, supported_jlpt: ['N5', 'N4', 'N3'] } }
  const hook = initial => { const i = cursor++; if (!(i in slots)) slots[i] = initial; return i }
  const modules = {
    react: { useEffect() {}, useRef: value => slots[hook({ current: value })], useState: value => { const i = hook(value); return [slots[i], next => { slots[i] = next }] } },
    'react/jsx-runtime': runtime, 'react-query': { useQuery: () => model },
    'react-i18next': { useTranslation: () => ({ t: (key, options) => { assert.ok(i18n.exists(key), key); return i18n.t(key, options) } }) },
    '../../services/api': { api: { get: path => { queries.push(path); return Promise.resolve({ data: model.data }) } }, kanjiRecognitionAPI: { recognize: async (payload, signal) => { requests.push({ payload, signal }); return typeof response === 'function' ? response() : { data: response } } } },
    './KanjiCanvas': { default: 'Canvas' }, './KanjiLookupDialog': { default: 'Dialog' },
  }
  const exports = {}
  const compiled = ts.transpileModule(readFileSync(new URL('../src/components/kanji/UnknownKanjiLookup.jsx', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX }, fileName: 'UnknownKanjiLookup.jsx' }).outputText
  vm.runInNewContext(compiled, { exports, AbortController, require: name => { assert.ok(name in modules, name); return modules[name] } })
  const render = () => { cursor = 0; return exports.default(props) }
  const nodes = (tree, type) => { const found = []; const visit = node => { if (!node || typeof node !== 'object') return; if (node.type === type) found.push(node); React.Children.forEach(node.props?.children, visit) }; visit(tree); return found }
  render(); slots[0].current = { isEmpty: () => false, getImage: () => 'png' }
  return { render, nodes, requests, queries, model, response: value => { response = value }, html: () => renderToStaticMarkup(render()) }
}

test('recognition-only page has translated empty state, real model coverage and no lookup filters/catalog', () => {
  for (const lang of ['vi', 'en']) {
    const h = setup(lang), html = h.html()
    assert.match(html, /612/); assert.match(html, /N5, N4, N3/)
    assert.doesNotMatch(html, /<select|<input|<Dialog/)
    assert.match(html, /<details/)
    assert.equal(h.nodes(h.render(), 'Canvas')[0].props.compact, true)
    assert.equal(h.nodes(h.render(), 'button').length, 0)
  }
})

test('chat selection uses the same CNN request and explicitly inserts only the chosen glyph', async () => {
  const selected = [], h = setup('vi', { onSelect: character => selected.push(character) })
  await h.nodes(h.render(), 'Canvas')[0].props.onRecognize()
  assert.deepEqual(selected, [])
  assert.equal(h.requests[0].payload.cnn_only, true)
  h.nodes(h.render(), 'button')[1].props.onClick()
  assert.deepEqual(selected, ['目'])
  assert.equal(h.nodes(h.render(), 'Dialog').length, 0)
})

test('CNN image-only request shows candidates without auto-selection, opens selected character and clears stale results', async () => {
  const h = setup()
  await h.nodes(h.render(), 'Canvas')[0].props.onRecognize()
  assert.deepEqual(JSON.parse(JSON.stringify(h.requests[0].payload)), { image_data: 'png', cnn_only: true })
  let tree = h.render(); assert.equal(h.nodes(tree, 'Dialog').length, 0)
  assert.equal(h.nodes(tree, 'button').length, 2)
  h.nodes(tree, 'button')[1].props.onClick()
  assert.equal(h.nodes(h.render(), 'Dialog')[0].props.kanji, '目')
  h.nodes(h.render(), 'Canvas')[0].props.onStrokeChange()
  assert.equal(h.nodes(h.render(), 'button').length, 0)
  assert.equal(h.nodes(h.render(), 'Dialog').length, 0)
})

test('old server rankings, empty predictions and network errors are never displayed as CNN success', async () => {
  for (const response of [{ engine: 'lookup-hybrid-v1', predictions: [{ kanji: '日' }] }, { engine: 'kanji-cnn-v1', score_kind: 'cnn_score', success: false, predictions: [] }, () => { throw Error('offline') }]) {
    const h = setup(); h.response(response)
    await h.nodes(h.render(), 'Canvas')[0].props.onRecognize()
    assert.match(h.html(), /role="alert"/)
    assert.equal(h.nodes(h.render(), 'button').length, 0)
  }
})

test('drawing again aborts pending inference and ignores the late response', async () => {
  const h = setup(); let resolve
  h.response(() => new Promise(done => { resolve = done }))
  const pending = h.nodes(h.render(), 'Canvas')[0].props.onRecognize()
  h.nodes(h.render(), 'Canvas')[0].props.onStrokeChange()
  assert.ok(h.requests[0].signal.aborted)
  resolve({ data: { engine: 'kanji-cnn-v1', score_kind: 'cnn_score', success: true, predictions: [{ kanji: '日', confidence: .9 }] } })
  await pending
  assert.equal(h.nodes(h.render(), 'button').length, 0)
})

test('chat dialog shares CNN workspace, inserts one selected glyph and unmounts workspace when closed', () => {
  let workspace, closed = 0
  const selected = [], exports = {}, common = JSON.parse(readFileSync(new URL('../src/i18n/locales/vi/common.json', import.meta.url), 'utf8'))
  const modules = {
    react: React, 'react/jsx-runtime': runtime,
    'react-i18next': { useTranslation: () => ({ t: key => key.split('.').reduce((node, part) => node[part], common) }) },
    'lucide-react': { X: () => null }, '../../hooks/useDialogFocus': { useDialogFocus() {} },
    './UnknownKanjiLookup': { default: props => { workspace = props; return React.createElement('div', { 'data-workspace': true }) } },
  }
  const source = ts.transpileModule(readFileSync(new URL('../src/components/kanji/HandwritingInputModal.jsx', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX }, fileName: 'Modal.jsx' }).outputText
  vm.runInNewContext(source, { exports, require: name => { assert.ok(name in modules, name); return modules[name] } })
  const props = { open: true, onClose: () => closed++, onSelect: character => selected.push(character) }
  const html = renderToStaticMarkup(React.createElement(exports.default, props))
  assert.match(html, /role="dialog"/); assert.match(html, /aria-modal="true"/)
  assert.deepEqual(selected, []); workspace.onSelect('母')
  assert.deepEqual(selected, ['母']); assert.equal(closed, 1)
  workspace = undefined
  assert.equal(renderToStaticMarkup(React.createElement(exports.default, { ...props, open: false })), '')
  assert.equal(workspace, undefined)
})
