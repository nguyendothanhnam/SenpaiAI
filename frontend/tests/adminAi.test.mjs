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
    if (name === './useAuditText') return load('useAuditText.tsx', dependencies)
    if (name === '../aiPackageLabels') return load('../aiPackageLabels.ts')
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
  const { UsageProgress } = load('UserProfileHeader.tsx', {
    './AccountLifecycle': {}, 'lucide-react': {}, ...react, './logic': logic, './ui': {},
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

test('purge confirmation binds the visible login and account number, never an email or erased username', () => {
  const account = { id: 48, username: 'learner_13', status: 'locked' }
  assert.equal(logic.purgeTag(account), 'learner_13#48')
  assert.notEqual(logic.purgeTag({ ...account, id: 49 }), logic.purgeTag(account))
  assert.notEqual(logic.purgeTag({ ...account, username: 'renamed' }), logic.purgeTag(account))
  assert.equal(logic.purgeTag({ ...account, status: 'deleted' }), '#48')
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
const audit = load('audit.ts')
const cardModules = {
  ...react, 'lucide-react': icons, './audit': audit, '../../services/api': {}, './ui': { dateTime: value => value }, './api': { root: '/admin/ai' },
  'react-router-dom': { Link: ({ to, children }) => React.createElement('a', { href: to }, children) },
}
const cards = load('DashboardCards.tsx', cardModules)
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
  const row = { action: 'account_locked', id: 1, created_at: '2026-01-01', actor_id: 2, target_id: 3, before: { operation_id: 'old-value' }, after: { operation_id: 'new-value' } }
  const log = html(cards.LogDiffRow, { row, when: row.created_at, action: 'Change' })
  assert.match(log, /aria-expanded="false"/)
  assert.doesNotMatch(log, /old-value|new-value/)
  const chart = html(ui.Timeline, { title: 'Daily', start: '2026-01-01', end: '2026-01-03', rows: [] })
  assert.equal((chart.match(/ · 0"/g) || []).length, 3)
  assert.match(chart, /showDailyValues/)
})

test('every audit event has a translated description, values and accessible details', () => {
  for (const language of ['vi', 'en']) {
    const locale = JSON.parse(readFileSync(new URL('../src/i18n/locales/' + language + '/admin-ai.json', import.meta.url)))
    const t = (key, options = {}) => key.split('.').reduce((obj, name) => obj?.[name], locale) ?? options.defaultValue ?? key
    const translated = load('DashboardCards.tsx', {
      ...cardModules, 'react-i18next': { useTranslation: () => ({ t, i18n: { language } }) },
    })
    const row = {
      id: 'event', created_at: '2026-02-03', actor: { id: 4, username: 'Linh', email: 'l***@e***' },
      target: { id: 3, deleted: true }, kind: 'user', before: { status: 'active', role: 'user' },
      after: { state: { status: 'locked', role: 'user' }, operation_id: 'hidden-operation', reason: 'duplicate request' },
    }
    for (const action of Object.keys(locale.auditEvents)) {
      const entry = { ...row, action }
      const verb = locale.history.verbs[action]
      assert.ok(verb, action)
      const htmlRow = html(translated.LogDiffRow, { row: entry, when: row.created_at })
      assert.ok(htmlRow.includes(action === 'account_ai_lock_changed' ? locale.history.unlockAI : verb), action)
      assert.ok(htmlRow.includes('l***@e***') && htmlRow.includes('/users/4'))
      assert.ok(htmlRow.includes('duplicate request') && !htmlRow.includes('hidden-operation'))
      const help = audit.auditExplanation({ ...entry, before: null })
      assert.ok(locale.history.help[help], action)
    }
    const locked = { ...row, action: 'account_locked' }
    const markup = html(translated.LogDiffRow, { row: locked, when: row.created_at })
    assert.ok(markup.includes(locale.history.values.locked))
    assert.deepEqual(Array.from(audit.auditChanges(locked), d => d.key), ['status'])
    assert.equal(audit.auditChanges({ ...locked, action: 'account_sessions_revoked', before: null }).length, 0)
    assert.equal(audit.auditChanges({ ...locked, action: 'account_exported', before: null }).length, 0)
    const changed = audit.auditChanges({ before: { configuration: { daily_tokens: 12 } },
      after: { configuration: { daily_tokens: 15 } } })
    assert.equal(changed[0].key, 'configuration.daily_tokens')
    assert.equal(changed[0].old, 12)
    assert.equal(changed[0].next, 15)
  }
})


test('audit comparisons follow the shape written for each action', () => {
  const catalog = JSON.parse(readFileSync(new URL('../src/i18n/locales/en/admin-ai.json', import.meta.url)))
  function check(action, before, after, expected) {
    assert.ok(catalog.history.verbs[action], action)
    const changes = audit.auditChanges({ action, before, after })
    assert.deepEqual(Array.from(changes, entry => entry.key).sort(), expected.sort(), action)
  }
  const state = { status: 'active', public: false, role: 'user', must_change: false }
  const request = { operation_id: 'request', reason: 'because', state }
  check('account_created', null, { ...request, package: 'free' }, [...Object.keys(state), 'package_code'])
  check('account_locked', state, { ...request, count: 2, public: true, state: { ...state, public: true, status: 'locked' } },
    ['status', 'public'])
  check('account_unlocked', { ...state, status: 'locked', until: '2026-01-01' }, request, ['status', 'until'])
  check('account_password_reset', state, { ...request, state: { ...state, must_change: true } }, ['must_change'])
  for (const action of ['account_sessions_revoked', 'account_exported']) check(action, null, request, [])
  for (const action of ['account_auto_unlock', 'account_password_changed']) check(action, null, { reason: 'event' }, [])
  for (const action of ['account_soft_delete', 'account_purge']) check(action, state, { state: 'deleted' }, ['status'])
  for (const action of ['account_role_changed', 'account_access_changed']) check(action, state, { ...state, role: 'admin' }, ['role'])
  check('account_ai_lock_changed', { ai_locked: false }, { ai_locked: true }, ['ai_locked'])
  check('admin_account_deleted', { role: 'admin' }, null, ['role'])
  check('gold_shop_changed', { price: 10, for_sale: true }, { price: 20, for_sale: true }, ['price'])
  check('ai_emergency_changed', { disabled: true }, { disabled: false }, ['disabled'])
  check('ai_quota_mode_changed', { mode: 'off' }, { mode: 'observe' }, ['mode'])
  check('ai_default_changed', { package_code: 'free' }, { package_code: 'standard' }, ['package_code'])
  check('ai_package_created', null, { name: 'Standard' }, ['name'])
  check('ai_package_changed', { enabled: false }, { enabled: true }, ['enabled'])
  check('ai_package_assigned', null, { package_code: 'pro', id: 8 }, ['package_code'])
  check('ai_draft_created', null, { number: 1 }, ['number'])
  check('ai_draft_changed', { notes: 'a' }, { notes: 'b' }, ['notes'])
  for (const action of ['ai_version_superseded', 'ai_version_activated', 'ai_version_retired', 'ai_schedule_rejected'])
    check(action, { state: 'active', number: 2 }, { state: 'retired', number: 2 }, ['state'])
  check('ai_version_scheduled', { effective_at: null }, { effective_at: '2030-01-01' }, ['effective_at'])
  check('ai_override_set', { value: 5 }, { value: 8 }, ['value'])
  check('ai_override_removed', { kind: 'daily_tokens', value: 8 }, { reason: 'end' }, ['kind', 'value'])
  check('ai_offer_activation', { offer: { price_vnd: 25 }, state: 'active' }, { offer: { price_vnd: 50 }, state: 'draft' }, ['offer.price_vnd'])
  check('ai_order_cancel', { state: 'created' }, { state: 'cancelled' }, ['state'])
  check('ai_subscription_granted', null, { order: 'A' }, ['order'])
  check('ai_subscription_revoked', { order: 'A', state: 'active', starts_at: '2026-01-01' },
    { order: 'A', state: 'revoked' }, ['state'])
  check('ai_refund_requested', { order: 'A' }, { order: 'A', amount: 25 }, ['amount'])
  check('ai_refund_result', { refunded: 0 }, { refunded: 25 }, ['refunded'])
  check('ai_refund_timeout', { state: 'pending' }, { order: 'A', state: 'review' }, ['state'])
  check('audit_exported', null, { count: 56, reason: 'test' }, [])
  check('audit_cleanup', null, { removed: 75 }, ['removed'])
})


test('quick audit search uses visible labels, masked emails and operation IDs without searching raw snapshots', () => {
  const row = {
    id:'log-453', action:'account_locked', kind:'user',
    actor:{id:3, username:'An', email:'a***@s***'},
    target:{id:4, username:'Trần Đạt', email:'d***@g***'},
    before:{old_note:'technical-only'},
    after:{operation_id:'id-778',status:'locked',reason:'login violation'},
  }
  const labels = ['Khóa đăng nhập', 'Vi phạm đăng nhập']
  for (const text of ['AN','a***@S','tran dat','id-778','Log-453','khoa dang nhap','  vi pham  ']) {
    assert.equal(audit.matchesAudit(row, text, labels),true,text)
  }
  assert.equal(audit.matchesAudit(row, 'technical-only', labels),false)
  assert.equal(audit.matchesAudit(row, 'an@company.vn', labels),false)
  assert.equal(audit.matchesAudit({...row, actor:null, target:{deleted:true,id:5}},
    'system', ['System']),true)
  assert.equal(audit.matchesAudit({ ...row, package_code:'ai-standard' },'standard',[]),true)
})

test('audit badge colour follows the recorded action and direction of a lock', () => {
  const tone = (action, after={}) => audit.auditTone({action,after})
  for (const key of ['account_created','ai_package_created','ai_version_activated']) assert.equal(tone(key),'positive')
  for (const key of ['account_locked','account_sessions_revoked','account_purge']) assert.equal(tone(key),'danger')
  assert.equal(tone('account_ai_lock_changed',{ai_locked:true}),'danger')
  assert.equal(tone('account_ai_lock_changed',{ai_locked:false}),'positive')
  assert.equal(tone('account_role_changed'),'permission')
  assert.equal(tone('ai_package_changed'),'update')
  assert.equal(tone('legacy_action'),'update')
})

test('audit table omits snapshots, JSON and full operation IDs until a row is selected', () => {
  const log = load('AuditLog.tsx', {...cardModules, './DashboardCards':cards, './ui':ui, './audit-log.css':{}})
  const row = {
    id:'log-1',action:'account_locked',created_at:'2026-12-26T12:52:00Z',kind:'user',
    before:{status:'active'},after:{operation_id:'op-in-drawer',reason:'Repeated sign-in failures',state:{status:'locked'}},
    actor:{id:3,username:'Mai',email:'m***@t***'},target:{id:4, username:'Khanh'},
  }
  const content = html(log.AuditLogTable,{rows:[row],timezone:'Asia/Ho_Chi_Minh',search:''})
  assert.equal((content.match(/<tr class="audit-event"/g)||[]).length,1)
  assert.equal((content.match(/<td/g)||[]).length,6)
  assert.match(content,/19:52<span> · 26\/12\/2026/)
  assert.match(content,/aria-haspopup="dialog"/)
  assert.doesNotMatch(content,/audit-diff|op-in-drawer|<pre|<dialog/)
  const changes = html(cards.DiffTable,{row})
  assert.match(changes,/<del>/)
  assert.match(changes,/audit-next/)
  const details = html(cards.JsonViewer,{row})
  assert.ok(details.includes('op-in-drawer') && details.includes('account_locked'))
})
