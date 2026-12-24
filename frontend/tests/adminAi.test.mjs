import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const runtime = { jsx: React.createElement, jsxs: React.createElement, Fragment: React.Fragment }
function load(name, dependencies = {}) {
  const source = readFileSync(new URL('../src/features/adminAi/' + name, import.meta.url), 'utf8')
  const text = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
  }}).outputText
  const exports = {}
  vm.runInNewContext(text, { exports, require: name => {
    if (name === 'react/jsx-runtime') return runtime
    assert.ok(name in dependencies, 'Unexpected dependency ' + name)
    return dependencies[name]
  } })
  return exports
}

const logic = load('logic.ts')
const react = { react: React, 'react-i18next': { useTranslation: () => ({ t: key => key, i18n: { language: 'vi' } }) } }

test('direct admin URLs without an admin session open the dedicated sign-in route', () => {
  const link = ({ to, children }) => React.createElement('a', { href: to }, ...React.Children.toArray(children))
  const blank = () => null
  let currentPath = '/admin/ai'
  const { default: Entry } = load('AdminEntry.tsx', {
    ...react, 'react-router-dom': { Link: link, Navigate: ({ to }) => React.createElement('span', { 'data-route': to }),
      useLocation: () => ({ pathname: currentPath }) },
    'lucide-react': { LogIn: blank, LogOut: blank, ShieldCheck: blank },
    'react-query': { useQueryClient: () => ({}) },
    '../../components/LanguageSwitcher': blank,
    '../../utils/getErrorMessage': {}, './AdminAi': () => { throw new Error('Unauthenticated workspace mounted') },
    './api': { root: '/admin/ai', adminToken: () => null }, './logic': logic, './ui': {},
  })
  const html = () => renderToStaticMarkup(React.createElement(Entry))
  assert.match(html(), /data-route="\/admin\/login"/)
  currentPath = '/admin/ai/audit'
  assert.match(html(), /data-route="\/admin\/login"/)
  currentPath = '/admin/login'
  assert.match(html(), /type="password"/)
  assert.match(html(), /value="admin@senpai\.com"/)
  assert.doesNotMatch(html(), /href="\/today"/)
  assert.equal(logic.adminDestination('//external.example'), '/admin/ai')
})

test('account usage uses a bounded accessible progress and hides the bar for an unlimited plan', () => {
  const { UsageProgress } = load('Users.tsx', {
    ...react, 'react-router-dom': {}, 'react-query': {}, './api': {}, './logic': logic, './ui': {},
  })
  const html = account => renderToStaticMarkup(React.createElement(UsageProgress, { account }))
  assert.match(html({ quota_month_tokens: 120, monthly_limit: 100 }), /<progress[^>]+aria-label="monthProgress"[^>]+value="100"/)
  assert.doesNotMatch(html({ quota_month_tokens: 120, monthly_limit: null }), /<progress/)
})

test('dates use the application timezone and reject a nonexistent local time', () => {
  assert.equal(logic.parseLocalTime('2026-12-23T00:00', 'Asia/Ho_Chi_Minh'), '2026-12-22T17:00:00.000Z')
  assert.equal(logic.parseLocalTime('2026-03-08T02:30', 'America/New_York'), undefined)
  assert.equal(logic.parseLocalTime('2026-02-30T08:00', 'Asia/Ho_Chi_Minh'), undefined)
  assert.equal(logic.dateRange('2026-01-01', '2026-12-31', '2026-12-31'), true)
  assert.equal(logic.dateRange('2026-12-01', '2026-12-31', '2026-12-20'), false)
})

test('chart inserts missing calendar days and validates numeric plan limits', () => {
  const values = logic.dailyValues('2026-01-01', '2026-01-03', [{ day: '2026-01-02', total_tokens: 10 }])
  assert.deepEqual(Array.from(values, row => row.value), [0, 10, 0])
  assert.deepEqual(Array.from(logic.barWidths([0, 5, 10])), [0, 50, 100])
  assert.equal(logic.positiveInteger('0004'), 4)
  assert.equal(logic.positiveInteger(''), null)
  for (const value of ['0', '-1', '1.5', '1e3', '2147483648']) assert.equal(logic.positiveInteger(value), undefined)
})
