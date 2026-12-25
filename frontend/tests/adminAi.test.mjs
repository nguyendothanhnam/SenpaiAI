import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import React from 'react'
import * as runtime from 'react/jsx-runtime'
import { useForm } from 'react-hook-form'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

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

test('admin routes use the shared login form with a fixed account and no registration', () => {
  const link = ({ to, children }) => React.createElement('a', { href: to }, ...React.Children.toArray(children))
  const blank = () => null
  const { default: Login } = load('../../pages/Login.tsx', {
    ...react, 'react-router-dom': { useNavigate: () => blank }, 'react-hook-form': { useForm },
    'lucide-react': { Eye: blank, EyeOff: blank, Loader2: blank },
    'framer-motion': { AnimatePresence: ({ children }) => children, motion: { form: 'form' } },
    '../services/api': {}, '../services/auth': { useAuth: () => ({}) }, '../utils/helpers': {},
    'react-hot-toast': {}, '../components/LanguageSwitcher': blank, '../utils/getErrorMessage': {},
  })
  let currentPath = '/admin/ai'
  const { default: Entry } = load('AdminEntry.tsx', {
    ...react, 'react-router-dom': { Link: link, Navigate: ({ to }) => React.createElement('span', { 'data-route': to }),
      useLocation: () => ({ pathname: currentPath }) },
    'lucide-react': { LogOut: blank, ShieldCheck: blank },
    'react-query': { useQueryClient: () => ({}) },
    '../../components/LanguageSwitcher': blank,
    '../../pages/Login': Login,
    '../../utils/getErrorMessage': {}, './AdminAi': () => { throw new Error('Unauthenticated workspace mounted') },
    './api': { root: '/admin/ai', adminToken: () => null }, './logic': logic, './ui': {},
  })
  const html = () => renderToStaticMarkup(React.createElement(Entry))
  assert.match(html(), /data-route="\/admin\/login"/)
  currentPath = '/admin/ai/audit'
  assert.match(html(), /data-route="\/admin\/login"/)
  currentPath = '/admin/login'
  const signIn = html()
  assert.match(signIn, /SenpaiAI/)
  assert.match(signIn, /adminAi:adminSignIn/)
  assert.match(signIn, /id="login-password"[^>]*autoComplete="current-password"[^>]*type="password"/i)
  assert.match(signIn, /aria-label="showPassword"/)
  assert.match(signIn, /id="login-email"[^>]*readonly[^>]*value="admin@senpai\.com"/i)
  assert.doesNotMatch(signIn, /signUpTab|register-form|href="\/today"/)
  assert.equal(logic.adminDestination('//external.example'), '/admin/ai')
})

test('account usage uses a bounded accessible progress and hides the bar for an unlimited plan', () => {
  const { UsageProgress } = load('Users.tsx', {
    './AccountLifecycle': {}, 'lucide-react': {}, './DashboardCards': {},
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

test('lifecycle actions keep AI access separate and require a prior lock or soft deletion for purge', () => {
  for (const state of ['active', 'locked', 'deleted']) assert.equal(logic.accountOperations(state, true).length, 0)
  const active = logic.accountOperations('active', false)
  assert.ok(active.includes('lock') && active.includes('export') && active.includes('reset-password'))
  assert.ok(!active.includes('purge') && !active.includes('unlock'))
  assert.ok(logic.accountOperations('locked', false).includes('purge'))
  assert.deepEqual([...logic.accountOperations('deleted', false)], ['purge'])
})

test('Gold price and ordering fields reject fractions, negatives, overflow, blanks and prices outside policy', () => {
  assert.equal(logic.shopNumber('0',0,1000),0)
  assert.equal(logic.shopNumber('1000',0,1000),1000)
  assert.equal(logic.shopNumber('0',25,1000),undefined)
  for (const raw of ['','  ','0.5','-1','1e2','1001','9007199254740993']) {
    assert.equal(logic.shopNumber(raw,0,1000),undefined)
  }
  assert.ok(logic.largePriceChange(500,250))
  assert.ok(logic.largePriceChange(500,750))
  assert.ok(logic.largePriceChange(0,20))
  assert.ok(!logic.largePriceChange(0,0))
  assert.ok(!logic.largePriceChange(500,545))
})

test('quick report filters count today and respect month and leap-year boundaries', () => {
  assert.equal(logic.reportPeriod('week', '2026-01-03').start, '2025-12-28')
  assert.equal(logic.reportPeriod('month', '2024-03-01').start, '2024-02-01')
  assert.equal(logic.reportPeriod('current', '2024-02-29').start, '2024-02-01')
  assert.equal(logic.reportPeriod('current', '2024-02-29').end, '2024-02-29')
})

const icon = () => null
const icons = new Proxy({}, { get: () => icon })
const cards = load('DashboardCards.tsx', { ...react, 'lucide-react': icons })
const ui = load('ui.tsx', {
  ...react, 'react-query': {}, './logic': logic, './DashboardCards': cards, 'lucide-react': icons,
  '../dialogs/queue': {}, '../../utils/getErrorMessage': { getErrorMessage: () => 'Offline' },
})
const html = (Component, props) => renderToStaticMarkup(React.createElement(Component, props))

test('loading, empty and error states suppress pagination and expose a retry on failure', () => {
  const empty = html(ui.State, { query: {}, empty: true })
  assert.match(empty, /role="status"/)
  assert.match(html(ui.State, { query: { isError: true, refetch: () => {} } }), /role="alert".*retry/s)
  assert.equal(html(ui.Pager, { page: 0, next: false }), '')
  assert.equal(html(ui.Pager, { page: 1 }), '')
  assert.match(html(ui.Pager, { page: 1, next: false }), /previous/)
})

test('audit values stay collapsed until requested and daily chart renders missing days as zero', () => {
  const row = { id: 1, created_at: '2026-01-01', actor_id: 2, target_id: 3, before: { note: 'old-value' }, after: { note: 'new-value' } }
  const log = html(cards.LogDiffRow, { row, when: row.created_at, action: 'Change' })
  assert.match(log, /aria-expanded="false"/)
  assert.doesNotMatch(log, /old-value|new-value/)
  const chart = html(ui.Timeline, { title: 'Daily', start: '2026-01-01', end: '2026-01-03', rows: [] })
  assert.equal((chart.match(/ · 0"/g) || []).length, 3)
  assert.match(chart, /showDailyValues/)
})
