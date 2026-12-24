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
  const jsx = (type, props, key) => React.createElement(type, { ...props, key })
  const { AiPlansPanel } = load('../src/components/AiPlansPanel.tsx', {
    react: React, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: React.Fragment },
    'react-query': { useQuery: () => ({ data }) }, 'react-router-dom': { useLocation: () => ({ hash: '' }) },
    'react-i18next': { useTranslation: () => ({
      i18n: { language }, t: (key, options = {}) => key.split('.').reduce((value, part) => value?.[part], locale)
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
