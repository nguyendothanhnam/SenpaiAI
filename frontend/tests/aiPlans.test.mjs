import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

function load(path, modules = {}) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8')
  const compiled = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
  }}).outputText
  const exports = {}
  vm.runInNewContext(compiled, { exports, require: name => {
    assert.ok(name in modules, name)
    return modules[name]
  } })
  return exports
}

const logic = load('../../shared-games/ai-plans.ts')
const reset = '2099-05-02T00:00:00+07:00'
const plan = {
  package: { code: 'standard', name: 'Standard', description: '' },
  version: 2, allowed_features: ['chat', 'speech_transcription'], limits: { daily_tokens: 100, monthly_tokens: null },
  usage: { today_tokens: 12, month_tokens: 120 }, quota_usage: { today_tokens: 85, month_tokens: 120 },
  enforcement_mode: 'enforce', ai_locked: false, timezone: 'Asia/Ho_Chi_Minh',
  reset_at: { day: reset, month: '2099-06-01T00:00:00+07:00' },
  quota_alerts: [{ period: 'day', level: 'near', reset_at: reset }],
}

function render(data, language) {
  const locale = JSON.parse(readFileSync(new URL('../src/i18n/locales/' + language + '/settings.json', import.meta.url), 'utf8'))
  const payments = JSON.parse(readFileSync(new URL('../src/i18n/locales/' + language + '/payments.json', import.meta.url), 'utf8'))
  const jsx = (type, props, key) => React.createElement(type, { ...props, key })
  const { AiPlansPanel } = load('../src/components/AiPlansPanel.tsx', {
    '../features/aiPackageLabels': load('../src/features/aiPackageLabels.ts'),
    'lucide-react': new Proxy({}, { get: () => () => null }),
    react: React, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: React.Fragment },
    'react-query': { useQuery: () => ({ data }) }, 'react-router-dom': { useLocation: () => ({ hash: '' }) },
    'react-i18next': { useTranslation: () => ({
      i18n: { language }, t: (key, options = {}) => key.split('.').reduce((value, part) => value?.[part], options.ns === 'payments' ? payments : locale)
        ?.replace(/\{\{(\w+)\}\}/g, (_, name) => options[name]) ?? key,
    }) },
    '../../../shared-games/ai-plans': logic, '../services/api': {}, '../utils/getErrorMessage': {},
  })
  return renderToStaticMarkup(React.createElement(AiPlansPanel, { userId: 7 }))
}

test('web plan renders accounting progress, plan version, allowed features and timezone in vi/en', () => {
  for (const language of ['vi', 'en']) {
    const html = render(plan, language)
    assert.match(html, /<progress[^>]+value="85"[^>]+max="100"/)
    assert.equal((html.match(/<progress/g) ?? []).length, 1)
    assert.match(html, /Standard.*2/)
    assert.match(html, /April|May|thg|[0-9]\/[0-9]/i)
    assert.doesNotMatch(html, /aiPlans\./)
    assert.match(html, /<details[^>]*class="plan-token-info">/)
    assert.match(html, /<summary>/)
    assert.ok(html.includes('plan-track'))
    assert.match(html, />85<\/strong>/)
  }
})

test('only server warnings are shown and expired or disabled enforcement warnings are ignored', () => {
  const month = { period: 'month', level: 'exhausted', reset_at: plan.reset_at.month }
  assert.equal(logic.firstQuotaAlert({ ...plan, quota_alerts: [...plan.quota_alerts, month] }).period, 'month')
  assert.equal(logic.firstQuotaAlert({ ...plan, enforcement_mode: 'observe' }), undefined)
  assert.equal(logic.firstQuotaAlert({ ...plan, quota_alerts: [] }), undefined)
  assert.equal(logic.firstQuotaAlert(plan, Date.parse(reset)), undefined)
  assert.equal(logic.usageProgress(140, 100), 100)
  assert.equal(logic.planPeriods({ ...plan, quota_usage: undefined })[0].used, 12)
})

test('safe quota errors and changed usage use the correct refresh signals', () => {
  const error = { data: { detail: { code: 'ai_token_quota_exhausted', reset_at: reset, debug: 'private' } } }
  const notice = logic.aiPolicyNotice(error)
  assert.equal(notice.resetAt, reset)
  assert.equal(logic.shouldRefreshAiPlan(error, notice), true)
  assert.equal(logic.shouldRefreshAiPlan({ headers: { 'x-ai-usage-changed': '1' } }), true)
  assert.equal(logic.shouldRefreshAiPlan({ headers: {} }), false)
  assert.equal(logic.aiPolicyNotice({ data: { detail: { code: 'unknown' } } }), undefined)
  assert.ok(logic.isAiUsageSurface('/conversation/2'))
  assert.ok(!logic.isAiUsageSurface('/settings'))
})

test('usage panel displays only granted AI features across three groups in both languages', () => {
  for (const lang of ['vi','en']) {
    const settings = JSON.parse(readFileSync(new URL('../src/i18n/locales/'+lang+'/settings.json',import.meta.url),'utf8')).aiPlans
    const all = Object.keys(settings.features)
    const rendered = render({...plan,allowed_features:all},lang)
    const escape = value => renderToStaticMarkup(React.createElement(React.Fragment,null,value))
    for (const label of Object.values(settings.groups)) assert.ok(rendered.includes(escape(label)), label)
    for (const feature of all) assert.ok(rendered.includes(escape(settings.features[feature])), feature)
    assert.equal((rendered.match(/<li /g) ?? []).length, all.length)
    assert.equal((render({...plan,allowed_features:[]},lang).includes(settings.noFeatures)),true)
    assert.equal((render(plan,lang).match(/<li /g) ?? []).length, 2)
    const unlimited = render({...plan, limits:{daily_tokens:null,monthly_tokens:null}},lang)
    assert.doesNotMatch(unlimited, /<progress/)
    assert.equal((unlimited.match(/class="plan-track"/g) ?? []).length, 2)
  }
})


test('preserved policies use published day/month markers without changing effective limits', () => {
  const saved = { ...plan, limits:{ daily_tokens:null, monthly_tokens:null }, legacy_policy:true,
    published_limits:{ daily_tokens:20000, monthly_tokens:300000, requests_per_minute:6 }, enforcement_mode:'observe', quota_alerts:[] }
  assert.deepEqual(Array.from(logic.planPeriods(saved),v=>v.limit),[20000,300000])
  for (const lang of ['vi','en']) {
    const labels=JSON.parse(readFileSync(new URL('../src/i18n/locales/'+lang+'/settings.json',import.meta.url),'utf8')).aiPlans
    const page=render(saved,lang)
    const limits=JSON.parse(readFileSync(new URL('../src/i18n/locales/'+lang+'/payments.json',import.meta.url),'utf8')).compare
    assert.ok(page.includes(limits.requests_per_minute))
    assert.ok(page.includes(labels.legacy))
    assert.ok(page.includes(labels.modeObserve))
    assert.ok(page.includes(labels.reference))
    assert.ok(!page.includes(labels.unlimitedTokens))
    assert.equal((page.match(/<progress/g)||[]).length,2)
    const effective={...saved,limits:{ daily_tokens:1000, monthly_tokens:10000 }}
    assert.deepEqual(Array.from(logic.planPeriods(effective),p=>p.limit),[1000,10000])
  }
})
