import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'

// Chạy toàn bộ luồng kiểm tra tự động theo thứ tự: tĩnh -> backend -> smoke theo chức năng.
// Không tự bật/đổi/khởi động lại backend hay Ollama. Mọi smoke chỉ dùng tài khoản dùng một lần.
//   node --env-file-if-exists=.env scripts/run-test-flow.mjs [--skip-static] [--skip-live] [--ai] [--export] [--only=id,id]
const args = process.argv.slice(2)
const flag = (name) => args.includes(`--${name}`)
const only = (args.find((a) => a.startsWith('--only=')) ?? '').slice(7).split(',').filter(Boolean)
const T = '--create-test-account'
const node = (script, ...extra) => ({ cmd: process.execPath, args: ['--env-file-if-exists=.env', `scripts/${script}`, ...extra], shell: false })
const npm = (...extra) => ({ cmd: 'npm', args: ['run', ...extra], shell: true })

const steps = [
  { id: 'typecheck', group: 'static', label: 'TypeScript', run: npm('typecheck') },
  { id: 'lint', group: 'static', label: 'ESLint', run: npm('lint') },
  { id: 'unit', group: 'static', label: 'Unit test (tests/*.test.ts)', run: npm('test') },
  { id: 'i18n', group: 'static', label: 'i18n vi/en + nhãn UI', run: npm('i18n:check') },
  ...(flag('export') ? [{ id: 'export', group: 'static', label: 'Expo export bundle', run: npm('export:check') }] : []),
  { id: 'health', group: 'gate', label: 'Backend /health', run: node('check-backend.mjs') },
  { id: 'audit', group: 'live', label: 'Audit route ngữ pháp (nguồn + OpenAPI live)', run: node('audit-backend.mjs') },
  { id: 'auth', group: 'live', label: 'Auth, JWT, điểm, nhiệm vụ hôm nay', run: node('smoke-api.mjs', T) },
  { id: 'phase1', group: 'live', label: 'Hằng ngày + Thư viện + URL', run: node('smoke-phase1.mjs', T) },
  { id: 'phase2', group: 'live', label: flag('ai') ? 'Ngữ pháp + Chat (kèm AI)' : 'Ngữ pháp + Chat (không AI)', run: node('smoke-phase2.mjs', T, ...(flag('ai') ? ['--ai'] : [])) },
  { id: 'phase3', group: 'live', label: 'Kanji, hồ sơ, theme, export, reset, xóa tài khoản', run: node('smoke-phase3.mjs', T) },
  { id: 'placement', group: 'live', label: 'Kiểm tra trình độ JLPT đầu vào', run: node('smoke-placement.mjs', T) },
  { id: 'import', group: 'live', label: 'Nhập Excel quiz/flashcard', run: node('smoke-study-import.mjs') },
  { id: 'extra', group: 'live', label: 'Bổ sung: auth âm tính, nhắc học, thư viện CRUD, flashcard đám mây, cửa hàng, kanji', run: node('smoke-extra.mjs', T) },
]

const results = []
let backendUp = null
for (const step of steps) {
  if (only.length && !only.includes(step.id)) continue
  if (step.group === 'static' && flag('skip-static')) { results.push({ ...step, status: 'SKIP', note: '--skip-static' }); continue }
  if ((step.group === 'live' || step.group === 'gate') && flag('skip-live')) { results.push({ ...step, status: 'SKIP', note: '--skip-live' }); continue }
  if (step.group === 'live' && backendUp === false) { results.push({ ...step, status: 'BLOCKED', note: 'backend không phản hồi' }); continue }
  console.log(`\n=== [${step.id}] ${step.label} ===`)
  const started = Date.now()
  const run = spawnSync(step.run.cmd, step.run.args, { stdio: 'inherit', shell: step.run.shell, timeout: 15 * 60 * 1000 })
  const seconds = Math.round((Date.now() - started) / 100) / 10
  const ok = run.status === 0
  if (step.group === 'gate') backendUp = ok
  results.push({ ...step, status: ok ? 'PASS' : 'FAIL', seconds, note: ok ? '' : `mã thoát ${run.status ?? run.signal}` })
}

const icon = { PASS: 'PASS   ', FAIL: 'FAIL   ', SKIP: 'SKIP   ', BLOCKED: 'BLOCKED' }
console.log('\n================ TỔNG KẾT ================')
for (const r of results) console.log(`${icon[r.status]} ${r.id.padEnd(10)} ${r.label}${r.seconds ? ` (${r.seconds}s)` : ''}${r.note ? ` — ${r.note}` : ''}`)
const failed = results.filter((r) => r.status === 'FAIL')
const blocked = results.filter((r) => r.status === 'BLOCKED')
console.log(`\nPASS ${results.filter((r) => r.status === 'PASS').length} · FAIL ${failed.length} · BLOCKED ${blocked.length} · SKIP ${results.filter((r) => r.status === 'SKIP').length}`)
console.log('Chưa gồm: kiểm tra thủ công trên Android/iPhone — xem docs/TEST_FLOW.md (Giai đoạn C).')

mkdirSync('test-reports', { recursive: true })
const stamp = new Date().toISOString().replace(/[:.]/g, '-')
const lines = ['# Báo cáo chạy luồng test tự động', '', `Thời điểm: ${new Date().toISOString()}`, `API: ${process.env.EXPO_PUBLIC_API_URL ?? '(chưa đặt)'}`, '', '| Bước | Chức năng | Kết quả | Ghi chú |', '|---|---|---|---|', ...results.map((r) => `| ${r.id} | ${r.label} | ${r.status} | ${r.note || (r.seconds ? `${r.seconds}s` : '')} |`)]
writeFileSync(`test-reports/flow-${stamp}.md`, `${lines.join('\n')}\n`)
process.exit(failed.length ? 1 : 0)
