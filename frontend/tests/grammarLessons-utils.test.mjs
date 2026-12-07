import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
const exports = {}
vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../src/utils/grammarLessons.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, { exports })
const { filterGrammar, grammarPage, pageNumbers, romanization } = exports
const items = Array.from({ length: 13 }, (_, index) => ({ id: index + 1, pattern: 'ことだ', title: 'ことだ (koto da)', meaning: 'Nên ôn tập', jlpt_level: index < 9 ? 'N5' : 'N4', status: index % 2 ? 'mastered' : 'studied' }))
test('search supports Japanese, romaji, Vietnamese accents and combined filters', () => {
  for (const query of ['ことだ', 'KOTO DA', 'nen on tap', 'Nên ôn tập']) assert.equal(filterGrammar(items, '', '', query).length, 13)
  assert.equal(filterGrammar(items, 'N4', 'mastered', 'on tap').length, 2)
  assert.equal(filterGrammar(items, 'N3', '', '').length, 0)
  assert.equal(filterGrammar(items, '', '', 'missing').length, 0)
})
test('all supported page sizes preserve every lesson exactly once', () => {
  const catalog=Array.from({length:47},(_,id)=>({id}))
  for (const size of [10,15,20]) {
    const ids = Array.from({ length: Math.ceil(catalog.length / size) }, (_, index) => grammarPage(catalog, index + 1, size).items).flat().map(item => item.id)
    assert.equal(ids.join(','), catalog.map(item => item.id).join(','))
  }
})
test('pagination clamps after filtering or progress removes the last item', () => {
  const last = grammarPage(items.slice(0, 6), 3, 6)
  assert.equal(last.page, 1); assert.equal(last.start, 1); assert.equal(last.end, 6)
  const empty = grammarPage([], 7, 5)
  assert.equal(empty.page, 1); assert.equal(empty.start, 0); assert.equal(empty.end, 0)
})
test('page navigation stays bounded for large catalogs', () => {
  assert.equal(pageNumbers(80, 100).join(','), '1,79,80,81,100')
  assert.equal(pageNumbers(1, 1).join(','), '1')
})
test('romanization uses supplied source text and does not invent readings', () => {
  assert.equal(romanization('〜ことだ (koto da)'), 'koto da')
  assert.equal(romanization('ことだ'), '')
  assert.equal(romanization('ことだ (日本語)'), '')
})
