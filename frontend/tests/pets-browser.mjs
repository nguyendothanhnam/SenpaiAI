// Run with node tests/pets-browser.mjs. Uses a fresh headless Chrome and a local mock API.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const scratch = fileURLToPath(new URL('../../tmp/', import.meta.url))
await mkdir(scratch, { recursive: true })
const output = await mkdtemp(scratch + 'pet-web-')
const chrome = process.env.PET_CHROME_BIN || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find(existsSync)
assert.ok(chrome, 'Set PET_CHROME_BIN to a Chrome or Chromium executable')

const id = 6482
const day = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10)
let pet = null
let balance = 0
let language = 'vi'
let done = false
let lostFeedReply = false
let username = 'Hine'
let goals = ['Ôn 20 từ mới']
let petUnavailable = true
let activeTheme = 'classic'
let resetRequests = 0
let deleteRequests = 0
let studyDashboard = false
const actions = []
const apiRequests = []
const stock = { pumpkin_bites: 1, time_ticket: 1 }
const equipped = {}
const orderRequests = []
const orders = new Map()
const roundStarts = []
const roundFinishes = []
let timedReceipt
let ordersLeft = 5
let loseOrderReply = false
const catalog = [
  { id: 'rice_porridge', kind: 'food', price: 8, min_level: 1, effects: { satiety: 24, happiness: 4 } },
  { id: 'pumpkin_bites', kind: 'food', price: 26, min_level: 3, effects: { satiety: 38, happiness: 8, next_study_exp: 3 } },
  { id: 'ribbon_hat', kind: 'outfit', slot: 'hat', price: 100, min_level: 3 },
  { id: 'study_vest', kind: 'outfit', slot: 'shirt', price: 220, min_level: 5, min_study_days: 7 },
  { id: 'lucky_charm', kind: 'buff', slot: 'charm', price: 30, min_level: 4, effects: { minigame_gold: 2 }, enabled: false },
  { id: 'time_ticket', kind: 'buff', slot: 'timer', price: 24, min_level: 4, effects: { minigame_seconds: 3 } },
]
const shopState = () => ({
  day, points_balance: balance, pet_enabled: !!pet?.enabled, study_days: 1, orders_remaining: ordersLeft, equipped,
  buffs: { pet_exp_percent: 0, minigame_gold: equipped.charm ? 2 : 0, next_study_exp: pet?.foodExp || 0, duration_bonus_seconds: equipped.timer ? 3 : 0 },
  limits: { meals_per_day: 1 },
  items: catalog.map(item => {
    const quantity = stock[item.id] || 0
    const max_stock = item.kind === 'outfit' ? 1 : 20
    const unlocked = pet?.level >= item.min_level && !item.min_study_days
    const enabled = item.enabled ?? true
    return { slot: null, min_study_days: 0, effects: {}, name_vi: item.id, name_ja: 'おやつ', ...item,
      owned: quantity > 0, quantity, max_stock, unlocked, enabled, equipped: equipped[item.slot] === item.id,
      missing_gold: Math.max(0, item.price - balance),
      can_purchase: !!(pet?.enabled && unlocked && enabled && quantity < max_stock && ordersLeft && balance >= item.price),
    }
  }),
})
const policy = { base: 2, per_correct: 1, counted_correct: 5, perfect: 2, maximum: 9, daily_cap: 30 }
const overview = { policy, earned_today: 0, remaining_today: 30, day, timezone: 'Asia/Ho_Chi_Minh' }
const reward = {
  points_awarded: 34, streak: 1,
  breakdown: { base_points: 20, correct_points: 2, perfect_bonus: 10, streak_bonus: 2, streak_milestone_bonus: 0 },
}
const petState = () => ({
  day, server_now: new Date().toISOString(),
  pet: pet ? {
    ...pet, points_balance: balance, can_feed: pet.enabled && !pet.fed_today,
  } : null,
})
const wallet = () => ({
  points_balance: balance, current_streak: done ? 1 : 0, longest_streak: done ? 1 : 0,
  active_theme_id: activeTheme, active_background_id: null, unlocked: { themes: ['classic', 'than-khe', 'sakura'], backgrounds: [] },
})
const snapshot = species => ({
  species, name: null, enabled: true, level: 1, exp: 24, max_exp: 9280,
  level_start_exp: 0, next_level_exp: 40, satiety: 65, max_satiety: 100,
  happiness: 65, max_happiness: 100, mood: 'normal', food_price: 8, food_satiety: 24,
  food_happiness: 4, fed_today: false, study_ready: false, studied_today: false,
  buff_active: false, buff_satiety: 70, buff_happiness: 60, daily_exp: 18, buff_exp: 1,
  adopted_at: new Date().toISOString(), state_updated_at: new Date().toISOString(),
})
const daily = () => ({
  task_id: 123, date: day, status: done ? 'completed' : 'in_progress',
  items: [], progress: { answered_items: 2, total_items: 2, all_answered: true },
  ...(done ? { reward } : {}),
})
const studyMistakes = [
  { id: 'grammar:42', skill: 'grammar', level: 'N4', label: '〜てしまう', wrong_count: 2, last_wrong_at: new Date().toISOString(), needs_review: true, href: '/grammar/practice?level=N4&rule=42' },
  { id: 'listening:8', skill: 'listening', level: 'N4', label: 'Station announcements', wrong_count: 1, last_wrong_at: new Date().toISOString(), needs_review: false, href: '/listening/8' },
]

async function mock(req, res) {
  const path = req.url.split('?')[0].replace(/^\/api(?=\/)/, '')
  apiRequests.push(`${req.method} ${path}`)
  const json = (value, status = 200) => {
    res.writeHead(status, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(value))
  }
  const body = async () => {
    let value = ''
    for await (const chunk of req) value += chunk
    return JSON.parse(value || '{}')
  }
  if (path === '/auth/me') {
    if (req.method === 'PUT') {
      const update = await body()
      language = update.ui_language || language
      username = update.username || username
      goals = update.learning_goals || goals
    }
    if (req.method === 'DELETE') { deleteRequests++; res.writeHead(204); return res.end() }
    return json({ id, username, current_jlpt_level: 'N4', email: 'web-pet@example.test', learning_goals: goals, created_at: '2026-01-10T00:00:00Z', ui_language: language })
  }
  if (path === '/auth/me/reset-progress' && req.method === 'POST') {
    resetRequests++
    await delay(130)
    return json({ message: 'Progress reset successfully' })
  }
  if (path === '/auth/me/export/download') return json({ users: [{ id, username }] })
  if (path === '/placement/status') return json({ has_confirmed: true, has_estimated_level: true })
  if (path === '/placement/profile/summary') return json({
    current_estimated_level: 'N4', source: 'assessment', last_assessed_at: '2026-11-27T03:00:00Z', skill_scores: {},
    history: [
      { id: 3, mode: 'confirmation', selected_level: 'N4', estimated_level: 'N4', total_score: 20, completed_at: '2026-11-27T03:00:00Z', confirmed_at: '2026-11-27T03:10:00Z' },
      { id: 2, mode: 'adaptive', selected_level: null, estimated_level: null, total_score: null, completed_at: '2026-11-26T03:00:00Z', confirmed_at: null, is_demo: true },
    ],
  })
  if (path === '/rewards/me') return json(wallet())
  if (path === '/rewards/shop') return json({ themes: [], backgrounds: [] })
  if (path === '/notifications/unread-count') return json({ count: 0 })
  if (path === '/notifications') return json([])
  if (path === '/daily/history') return json([{ date: day, points_awarded: 34, correct_count: 2, total_items: 2 }])
  if (path === '/daily/today') return json(studyDashboard ? {
    ...daily(), status: 'in_progress',
    progress: { answered_items: 1, total_items: 2, all_answered: false },
    items: [
      { id: 1, position: 1, item_type: 'vocab', question_type: 'multiple_choice', payload: {}, answered: true },
      { id: 2, position: 2, item_type: 'kanji', question_type: 'multiple_choice', payload: { kanji: '月', prompt: 'Resume fixture question', options: ['つき', 'ひ'] }, answered: false },
    ],
  } : daily())
  if (path === '/flashcards/stats') return json({ due_today: 5 })
  if (path === '/learning/overview') return json({ actions: [], weekly_goal: { completed_days: 2, study_days: 4, completed_lessons: 3, lessons: 6 } })
  if (path === '/learning/mistakes') {
    const params = new URL(req.url, 'http://fixture.test').searchParams
    const limit = Number(params.get('limit') || 12)
    const skill = params.get('skill')
    const items = studyMistakes.filter(row => (!skill || row.skill === skill) && (params.get('pending') !== 'true' || row.needs_review))
    return json({ items: items.slice(0, limit), total: items.length, has_more: items.length > limit, coverage: { partial: false } })
  }
  if (path === '/daily/complete' && req.method === 'POST') {
    done = true
    balance += reward.points_awarded
    Object.assign(pet, { level: 2, exp: 42, level_start_exp: 40, next_level_exp: 100, studied_today: true })
    return json({ ...reward, balance })
  }
  if (path === `/pets/${id}`) {
    if (petUnavailable) return json({ detail: 'Fixture pet service unavailable' }, 503)
    await delay(180)
    return json(petState())
  }
  if (path === `/pets/${id}/shop`) return json(shopState())
  if ([`/pets/${id}/purchases`, `/pets/${id}/feed`].includes(path) && req.method === 'POST') {
    const payload = await body()
    const key = req.headers['idempotency-key']
    assert.match(key, /^[0-9a-f-]{36}$/)
    orderRequests.push({ path, key, payload })
    const earlier = orders.get(key)
    if (earlier) return json({ ...earlier, replayed: true })
    const item = shopState().items.find(entry => entry.id === payload.item_id)
    if (path.endsWith('purchases')) {
      assert.equal(payload.expected_price, item.price)
      if (!item.can_purchase) return json({ detail: { code: 'insufficient_points' } }, 400)
      balance -= item.price
      stock[item.id] = item.quantity + 1
      ordersLeft--
    } else {
      assert.equal(payload.day, day)
      if (pet.fed_today) return json({ detail: { code: 'pet_already_fed' } }, 409)
      stock[item.id] = item.quantity - 1
      Object.assign(pet, { fed_today: true, foodExp: item.effects.next_study_exp, satiety: 100 })
    }
    const result = { ...petState(), points_balance: balance, quantity: stock[item.id] }
    orders.set(key, result)
    await delay(120)
    if (loseOrderReply) { loseOrderReply = false; return json({ detail: 'lost reply' }, 503) }
    return json(result)
  }
  if (path.startsWith(`/pets/${id}/equipment/`) && req.method === 'PUT') {
    const { item_id } = await body()
    const slot = path.split('/').at(-1)
    if (item_id) equipped[slot] = item_id
    else delete equipped[slot]
    return json(shopState())
  }
  if (path === '/minigames/rewards/rounds' && req.method === 'POST') {
    const opts = await body()
    roundStarts.push(opts)
    if (opts.mode === 'timed_practice') {
      assert.equal(opts.use_pet_buffs, true)
      if (timedReceipt) return json(timedReceipt)
      assert.equal(equipped.timer, 'time_ticket')
      delete equipped.timer
      stock.time_ticket--
      timedReceipt = { ...overview, id: 'timed-one', client_id: opts.client_id, mode: opts.mode,
        deadline_at: new Date(Date.now() + 8500).toISOString(), duration_bonus_seconds: 3 }
      return json({ detail: 'lost reply' }, 503)
    }
    return json({ ...overview, id: 'gold-one', client_id: opts.client_id, pet_gold_bonus_max: 2 })
  }
  if (path === '/minigames/rewards/rounds/timed-one/finish' && req.method === 'POST') {
    const payload = await body()
    roundFinishes.push(payload)
    assert.equal(payload.client_id, timedReceipt.client_id)
    assert.equal(payload.reason, 'exhausted')
    return json({ ...overview, ...timedReceipt, receipt: timedReceipt.id, status: 'expired', coins: 0, balance, breakdown: {} })
  }
  if (path === `/pets/${id}/actions` && req.method === 'POST') {
    const action = await body()
    actions.push(action)
    await delay(150)
    switch (action.action) {
      case 'adopt':
        pet = { ...snapshot(action.species), name: action.name }
        break
      case 'rename':
        if (action.name.length > 24) return json({ detail: { code: 'pet_invalid_name' } }, 422)
        pet.name = action.name
        break
      case 'feed':
        if (balance < 8) return json({ detail: { code: 'insufficient_points' } }, 400)
        if (!pet.fed_today) {
          balance -= 8
          Object.assign(pet, { fed_today: true, satiety: 89, happiness: 69, mood: 'happy' })
        }
        if (lostFeedReply) {
          lostFeedReply = false
          return json({ detail: { code: 'unavailable' } }, 503)
        }
        break
      case 'set_enabled':
        pet.enabled = action.enabled
        break
      default:
        return json({ detail: { code: 'unsupported' } }, 400)
    }
    return json(petState())
  }
  return json({ detail: 'Fixture route unavailable' }, 404)
}

process.env.VITE_API_BASE_URL = '/api'
const server = await createServer({
  root, define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/api') },
  server: { host: '127.0.0.1', port: 0, hmr: false },
  plugins: [{ name: 'pet-api-fixture', configureServer(vite) {
    vite.middlewares.use('/pet-browser-bootstrap', (_, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(`<!doctype html><script>
        localStorage.setItem('access_token', 'fixture-session-token');
        localStorage.setItem('senpai-ai-language', 'vi');
        location.replace('/profile');
      </script>`)
    })
    vite.middlewares.use('/api', (req, res) => void mock(req, res).catch(error => {
      console.error(error)
      if (!res.headersSent) res.writeHead(500)
      res.end()
    }))
  } }],
})
let browser, socket, call
try {
  await server.listen()
  const base = `http://127.0.0.1:${server.httpServer.address().port}`
  browser = spawn(chrome, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--disable-background-networking',
    '--remote-debugging-port=0', `--user-data-dir=${output}/chrome`, 'about:blank',
  ], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] })
  let browserLog = ''
  browser.stderr.on('data', chunk => { browserLog = (browserLog + chunk).slice(-4000) })

  let debugPort
  for (let attempt = 0; attempt < 100 && !debugPort; attempt += 1) {
    assert.equal(browser.exitCode, null, 'Chrome exited before remote debugging was available')
    debugPort = await readFile(output + '/chrome/DevToolsActivePort', 'utf8').then(text => text.split(/\r?\n/)[0], () => null)
    if (!debugPort) await delay(100)
  }
  assert.ok(debugPort, 'Headless Chrome did not open its debug port')
  let debugPage
  let connectionError
  for (let attempt = 0; attempt < 30 && !debugPage; attempt += 1) {
    try {
      const pages = await fetch(`http://127.0.0.1:${debugPort}/json`).then(response => response.json())
      debugPage = pages.find(target => target.type === 'page')
    } catch (error) { connectionError = error.cause || error }
    if (!debugPage) await delay(100)
  }
  assert.ok(debugPage, `Chrome debugging endpoint unavailable (${connectionError || 'no tab'}).\n${browserLog}`)
  socket = new WebSocket(debugPage.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true })
    socket.addEventListener('error', reject, { once: true })
  })
  let sequence = 0
  const waiting = new Map()
  const exceptions = []
  socket.addEventListener('message', event => {
    const result = JSON.parse(event.data)
    if (result.method === 'Runtime.exceptionThrown') exceptions.push(result.params.exceptionDetails.text)
    if (result.id) {
      const promise = waiting.get(result.id)
      waiting.delete(result.id)
      if (result.error) promise.reject(new Error(result.error.message))
      else promise.resolve(result.result)
    }
  })
  call = (method, params = {}) => new Promise((resolve, reject) => {
    const key = ++sequence
    waiting.set(key, { resolve, reject })
    socket.send(JSON.stringify({ id: key, method, params }))
  })
  const evaluate = async expression => {
    const response = await call('Runtime.evaluate', { expression, returnByValue: true })
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text)
    return response.result.value
  }
  const wait = async expression => {
    for (let i = 0; i < 200; i += 1) {
    if (await evaluate(`Boolean(${expression})`)) return
      await delay(50)
    }
    throw new Error(`Timed out: ${expression}\n${await evaluate('document.body.innerText.slice(0, 1800)')}\nAPI: ${apiRequests.join(', ')}`)
  }
  const selector = (tag, text) => `[...document.querySelectorAll(${JSON.stringify(tag)})].find(el => el.textContent.trim() === ${JSON.stringify(text)})`
  const nameVisible = name => `!!${selector('[aria-labelledby="pet-page-title"] h2', name)}`
  const click = async (tag, text) => {
    const target = selector(tag, text)
    await wait(`!!${target} && !${target}.disabled`)
    await evaluate(`${target}.click()`)
  }
  const fill = (selector, value) => evaluate(`(() => {
    const input = document.querySelector(${JSON.stringify(selector)})
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)})
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  const media = (scheme, motion) => call('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-color-scheme', value: scheme }, { name: 'prefers-reduced-motion', value: motion }],
  })
  const viewport = (width, height) => call('Emulation.setDeviceMetricsOverride', {
    width, height, mobile: width < 600, deviceScaleFactor: 1,
  })
  const verifyWidth = async width => {
    await wait(`innerWidth === ${width}`)
    assert.ok(await evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth && Math.abs(visualViewport.scale - 1) < 0.01"))
  }
  const screenshot = async name => {
    const result = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
    await writeFile(`${output}/${name}.png`, Buffer.from(result.data, 'base64'))
  }

  await call('Runtime.enable')
  await call('Page.enable')
  await viewport(1280, 900)
  await media('light', 'no-preference')
  await call('Page.navigate', { url: base + '/pet-browser-bootstrap' })
  await wait("document.querySelector('#profile-pet-title')?.textContent === 'Linh thú học tập'")
  await wait("document.querySelector('main [role=alert]')?.textContent.includes('Hiện không thể kết nối với dịch vụ linh thú')")
  assert.ok(await evaluate(`document.querySelector('main h1').textContent === 'Hine' && !!document.querySelector('main a[href="/pets"]')`))
  assert.ok(await evaluate("document.querySelectorAll('main [role=tab]').length === 4 && document.querySelectorAll('main [role=tabpanel]:not([hidden])').length === 1"))
  await wait("document.querySelectorAll('main table time').length === 30")
  await screenshot('profile-orange-desktop-outage')
  petUnavailable = false
  await click('main button', 'Thử lại')
  await wait("[...document.querySelectorAll('main button')].some(button => button.textContent.includes('Đang thử lại') && button.disabled)")
  await wait("!document.querySelector('main [role=alert]')")
  await evaluate("document.querySelector('#profile-tab-overview').focus()")
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight' })
  await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight' })
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight' })
  await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight' })
  await wait("document.activeElement?.id === 'profile-tab-account' && document.activeElement.ariaSelected === 'true'")
  assert.ok(await evaluate("document.querySelector('#profile-email').readOnly && document.querySelector('#profile-jlpt').readOnly"))
  assert.ok(await evaluate("!document.querySelector('main [role=tabpanel]:not([hidden])').innerText.includes('Đăng xuất')"))
  const goalKpi = () => evaluate("[...document.querySelectorAll('main header dt')].find(el => el.textContent === 'Mục tiêu học tập').nextElementSibling.textContent")
  assert.equal(await goalKpi(), '1')
  await fill('#profile-new-goal', 'Luyện nghe N4')
  await click('main button', 'Thêm')
  assert.equal(await goalKpi(), '2')
  await evaluate("document.querySelector('main fieldset input[type=checkbox]').click()")
  await fill('#profile-username', 'HineJP')
  await click('main button', 'Lưu thay đổi')
  await wait("document.querySelector('main h1').textContent === 'HineJP'")
  assert.deepEqual(goals, ['Ôn 20 từ mới', 'Luyện nghe N4'])
  await evaluate(`document.querySelector('main [aria-label="Xóa mục tiêu Luyện nghe N4"]').click()`)
  assert.equal(await goalKpi(), '1')
  await click('main button', 'Lưu thay đổi')
  await wait("!document.querySelector('main button[type=submit]').disabled")
  assert.deepEqual(goals, ['Ôn 20 từ mới'])
  await call('Page.reload')
  await click('main [role=tab]', 'Tài khoản & Cài đặt')
  assert.ok(await evaluate("document.querySelector('main fieldset input[type=checkbox]').checked"))
  assert.equal(await goalKpi(), '1')

  await click('main button', 'Xuất dữ liệu học tập')
  await wait("document.querySelector('[role=dialog] select') === document.activeElement")
  await click('[role=dialog] button', 'Xác nhận và tải tệp')
  await wait("document.querySelector('[role=dialog] [role=status]').textContent.includes('Đã tải tệp')")
  assert.ok(apiRequests.includes('GET /auth/me/export/download'))
  await click('[role=dialog] button', 'Đóng')

  await click('main button', 'Đặt lại tiến độ')
  await wait("document.querySelector('[role=alertdialog] [data-autofocus]') === document.activeElement")
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape' })
  await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape' })
  await wait("!document.querySelector('[role=alertdialog]')")
  assert.equal(resetRequests, 0)
  await click('main button', 'Đặt lại tiến độ')
  const confirmReset = selector('[role=alertdialog] button', 'Đặt lại tiến độ')
  await wait(`!!${confirmReset}`)
  await evaluate(`(() => { const button = ${confirmReset}; button.click(); button.click() })()`)
  await wait("!document.querySelector('[role=alertdialog]')")
  assert.equal(resetRequests, 1)

  await click('main [role=tab]', 'Lịch sử kiểm tra')
  await wait("document.querySelector('#profile-panel-history ol')?.innerText.includes('20/100')")
  assert.ok(await evaluate("document.querySelector('#profile-panel-history ol').innerText.includes('Chưa xác nhận')"))
  assert.ok(await evaluate("document.querySelector('#profile-panel-history').innerText.includes('bài kiểm tra đã xác nhận')"))
  assert.ok(await evaluate(`!!document.querySelector('#profile-panel-history a[href="/placement"]')`))
  await screenshot('profile-orange-desktop-history')
  await click('main [role=tab]', 'Tổng quan')
  await click('a[href="/pets"]', 'Chọn linh thú')
  await wait("!!document.querySelector('#pet-adopt-name')")
  await screenshot('empty-light')
  await evaluate("document.querySelector('input[value=dog]').click()")
  await wait("!!document.querySelector('svg.pet-avatar[data-species=dog]')")
  await fill('#pet-adopt-name', 'Mochi')
  await click('button', 'Nhận nuôi cún')
  await wait(nameVisible('Mochi'))
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.pet-character')).animationName"), 'pet-breath')
  const selectStage = async stage => {
    await evaluate(`document.querySelector('[data-preview-stage="${stage}"]').click()`)
    await wait(`!!document.querySelector('.pet-stage svg[data-stage="${stage}"]')`)
    assert.ok(await evaluate(`document.querySelector('[data-preview-stage="${stage}"]').getAttribute('aria-pressed') === 'true'`))
  }
  for (const [stage, seconds] of [['baby', '2.65s'], ['adult', '3.7s'], ['elder', '5.6s']]) {
    await selectStage(stage)
    assert.equal(await evaluate("getComputedStyle(document.querySelector('.pet-character')).animationDuration"), seconds)
    assert.equal(await evaluate("document.querySelectorAll('.pet-stage [data-evolution=collar]').length"), Number(stage === 'adult'))
    assert.equal(await evaluate("document.querySelectorAll('.pet-stage [data-evolution=spectacles]').length"), Number(stage === 'elder'))
    assert.ok(await evaluate("document.body.innerText.includes('Còn 14 cấp nữa để tiến hóa thành Trưởng thành')"))
    assert.equal(pet.level, 1)
    await screenshot('shiba-' + stage)
  }
  await click('button', 'Về linh thú của tôi')
  await wait("!!document.querySelector('.pet-stage svg[data-species=dog][data-stage=baby]')")

  for (const scene of ['sakura', 'tatami', 'bamboo']) {
    await evaluate(`(() => { const scene = document.querySelector('select.pet-shop-button'); scene.value = '${scene}'; scene.dispatchEvent(new Event('change', { bubbles: true })) })()`)
    await wait(`document.querySelector('.pet-stage')?.dataset.scene === '${scene}'`)
  }
  await click('button', 'Ngủ nghỉ')
  await wait("!!document.querySelector('.pet-stage[data-sleeping=true] .pet-avatar[data-animation=sleeping]')")
  await click('button', 'Đánh thức')
  await evaluate(`document.querySelector('.pet-pet-target').click()`)
  await wait("!!document.querySelector('.pet-avatar[data-animation=happy] .pet-hearts') && document.querySelector('.pet-stage-speech [lang=ja]')?.textContent === 'うれしい！'")
  await screenshot('shiba-bamboo-happy')
  await click('button', 'Mèo')
  await wait("!!document.querySelector('.pet-avatar[data-species=cat]')")
  assert.equal(pet.species, 'dog')
  for (const stage of ['adult','elder','baby']) {
    await selectStage(stage)
    assert.ok(await evaluate(`!!document.querySelector('.pet-stage svg[data-species=cat][data-stage="${stage}"]')`))
    await screenshot('cat-' + stage)
  }
  assert.deepEqual(actions.map(action => action.action), ['adopt'])
  await click('button', 'Cún Shiba Inu')
  assert.ok(await evaluate(`${selector('button', 'Mua cháo · 8 Vàng')}.disabled`))
  assert.ok(await evaluate("document.body.innerText.includes('Bạn chưa có đủ Vàng để cho linh thú ăn.')"))
  assert.equal(actions.filter(action => action.action === 'feed').length, 0)
  await click('button', 'Đổi tên')
  await fill('#pet-edit-name', '星'.repeat(25))
  await click('button', 'Lưu tên')
  await wait("document.querySelector('[role=alert]')?.textContent.includes('24 ký tự')")
  await fill('#pet-edit-name', 'Hana')
  await click('button', 'Lưu tên')
  await wait(nameVisible('Hana'))

  balance = 24
  stock.rice_porridge = 2
  await click('button', 'Làm mới')
  const bagMeal = "document.querySelector('[data-feed-item=rice_porridge]')"
  await wait(`!!${bagMeal} && !${bagMeal}.disabled`)
  await evaluate('(() => { const b = '+bagMeal+'; b.click(); b.click() })()')
  await wait('!!'+bagMeal+' && '+bagMeal+'.disabled && '+bagMeal+'.textContent.includes("1")')
  assert.equal(stock.rice_porridge, 1)
  assert.equal(balance, 24)
  assert.equal(actions.filter(action => action.action === 'feed').length, 0)
  assert.equal(orderRequests.filter(row => row.path.endsWith('/feed')).length, 1)
  pet.fed_today = false
  await click('button', 'Làm mới')
  const feedButton = selector('button', 'Mua cháo · 8 Vàng')
  await wait(`!!${feedButton} && !${feedButton}.disabled`)
  // Two events in one browser task, before React can update disabled state.
  await evaluate(`(() => { const meal = ${feedButton}; meal.click(); meal.click() })()`)
  await wait("document.body.innerText.includes('Đã cho ăn hôm nay') && document.body.innerText.includes('16 Vàng')")
  assert.deepEqual(actions.filter(action => action.action === 'feed'), [{ action: 'feed', day }])
  assert.equal(balance, 16)
  assert.equal(stock.rice_porridge, 1)
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.pet-character')).animationName"), 'pet-nibble')
  await media('dark', 'reduce')
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.pet-character')).animationName"), 'none')
  await evaluate(`document.querySelector('button[aria-label="Chuyển sang giao diện tối"]').click()`)
  await wait("document.documentElement.classList.contains('dark')")
  await viewport(320, 850)
  await verifyWidth(320)
  await screenshot('fed-320-dark-reduced')

  pet.fed_today = false
  lostFeedReply = true
  await click('button', 'Làm mới')
  await click('button', 'Mua cháo · 8 Vàng')
  await wait("document.body.innerText.includes('Đã cho ăn hôm nay') && document.body.innerText.includes('8 Vàng')")
  assert.equal(actions.filter(action => action.action === 'feed').length, 2, 'No POST retry after a lost response')

  await click('a[href="/daily"]', 'Nhiệm vụ hằng ngày')
  const page = await readFile(new URL('../src/i18n/locales/vi/common.json', import.meta.url), 'utf8')
  await click('button', JSON.parse(page).daily.viewSummary)
  await wait("document.body.innerText.includes('Hana đã lên cấp 2!') && document.body.innerText.includes('+34 Vàng')")
  assert.equal(pet.level, 2)

  await call('Page.navigate', { url: base + '/pets' })
  await wait(nameVisible('Hana'))
  await click('button', 'Tạm dừng linh thú')
  await wait("document.body.innerText.includes('Chỉ số đang được giữ nguyên.')")
  assert.equal(await evaluate(`!!${selector('button', 'Đổi tên')}`), false)
  await click('a[href="/profile"]', 'Về hồ sơ')
  await wait("location.pathname === '/profile'")
  assert.equal(await evaluate("!!document.querySelector('#profile-pet-title')"), false)
  await call('Page.navigate', { url: base + '/pets' })
  await click('button', 'Tiếp tục nuôi linh thú')
  await wait("document.body.innerText.includes('Linh thú đã hoạt động trở lại.')")

  language = 'en'
  pet = { ...pet, species: 'cat', mood: 'sleeping' }
  await evaluate(`document.querySelector('button[aria-label="Chuyển sang giao diện sáng"]').click()`)
  await media('light', 'no-preference')
  await viewport(1280, 950)
  await call('Page.reload')
  await wait("document.querySelector('#pet-page-title')?.textContent === 'Companion' && !!document.querySelector('svg.pet-avatar[data-species=cat][data-animation=sleeping]')")
  await wait("!document.documentElement.classList.contains('dark')")
  assert.ok(await evaluate("document.body.innerText.includes('Balance · 42 Gold')"))
  assert.ok(await evaluate("document.body.innerText.includes('Asleep')"))
  await verifyWidth(1280)
  await screenshot('cat-desktop-light-en')
  await viewport(390, 850)
  await verifyWidth(390)
  await screenshot('cat-phone-light-en')

  delete stock.rice_porridge
  pet.level = 3
  await click('a[href="/pets/shop"]', 'Companion shop')
  await wait("document.querySelector('#pet-shop-title')?.textContent === 'Companion shop' && document.body.innerText.includes('You need 58 Gold more.')")
  assert.ok(await evaluate("document.querySelector('[aria-label=\"Buy Ribbon hat for 100 Gold\"]').disabled"))
  await verifyWidth(390)
  await screenshot('shop-390-light')
  await verifyWidth(390)
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.pet-shop-items')).gridTemplateColumns.split(' ').length"), 1)
  await viewport(1440, 950)
  await verifyWidth(1440)
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.pet-shop-preview')).position"), 'sticky')
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.pet-shop-items')).gridTemplateColumns.split(' ').length"), 2)
  await click('button', 'Charms & bonuses')
  assert.ok(await evaluate("document.querySelector('.pet-shop-items').innerText.includes('Coming soon') && !document.querySelector('.pet-shop-items').innerText.includes('Ribbon hat')"))
  await click('button', 'Outfits')
  assert.ok(await evaluate("document.querySelector('.pet-shop-items').innerText.includes('Rare') && !document.querySelector('.pet-shop-items').innerText.includes('Rice porridge')"))
  await screenshot('shop-desktop-outfits')

  balance = 160
  pet.level = 4
  pet.fed_today = false
  await call('Page.reload')
  const hat = "document.querySelector('[aria-label=\"Buy Ribbon hat for 100 Gold\"]')"
  await wait(`!!${hat} && !${hat}.disabled`)
  await click('button[aria-label="Preview Ribbon hat"]', 'Preview')
  await click('button[aria-label="Preview Study vest"]', 'Preview')
  await wait("!!document.querySelector('svg [data-accessory=hat][data-item=ribbon_hat]') && !!document.querySelector('svg [data-accessory=shirt][data-item=study_vest]')")
  await screenshot('shop-live-layering')
  await click('button', 'Clear preview')
  assert.equal(await evaluate("document.querySelectorAll('.pet-stage [data-accessory]').length"), 0)
  await evaluate(`${hat}.click(); ${hat}.click()`)
  await wait("!!document.querySelector('[role=alertdialog]')")
  await click('[role=alertdialog] button', 'Cancel')
  assert.equal(orderRequests.filter(row => row.path.endsWith('/purchases')).length, 0)

  loseOrderReply = true
  await wait(`!${hat}.disabled`)
  await evaluate(`${hat}.click()`)
  const confirm = selector('[role=alertdialog] button', 'Confirm purchase')
  await wait(`!!${confirm}`)
  await evaluate(`(() => { const button = ${confirm}; button.click(); button.click() })()`)
  await wait("document.querySelector('[role=alert]')?.textContent.includes('could not be confirmed')")
  assert.equal(balance, 60)
  assert.equal(orderRequests.filter(row => row.path.endsWith('/purchases')).length, 1)
  assert.equal(stock.ribbon_hat, 1)
  await call('Page.reload')
  await click('button', 'Retry request')
  await wait("document.body.innerText.includes('Purchase confirmed.') && document.body.innerText.includes('60 Gold')")
  const purchases = orderRequests.filter(row => row.path.endsWith('/purchases'))
  assert.deepEqual(purchases[0], purchases[1])
  assert.equal(balance, 60)
  assert.equal(stock.ribbon_hat, 1)

  await wait("!!document.querySelector('button[aria-label=\"Inventory · 3 item types\"]')")
  await evaluate(`document.querySelector('button[aria-label="Inventory · 3 item types"]').click()`)
  await click('button[aria-label="Equip Ribbon hat"]', 'Wear')
  await wait("!!document.querySelector('svg [data-accessory=hat]') && !!document.querySelector('[aria-label=\"Unequip Ribbon hat\"]')")
  assert.equal(equipped.hat, 'ribbon_hat')
  await evaluate(`document.querySelector('button[aria-label="Switch to dark theme"]').click()`)
  await media('dark', 'reduce')
  await wait("document.documentElement.classList.contains('dark')")
  await viewport(320, 850)
  await verifyWidth(320)
  await wait("document.querySelector('.pet-shop-preview [data-accessory=hat]')")
  assert.ok(await evaluate("document.querySelector('.pet-stage').getBoundingClientRect().right < document.querySelector('.pet-shop-preview').getBoundingClientRect().right"))
  await screenshot('inventory-320-dark')
  await click('button[aria-label="Unequip Ribbon hat"]', 'Unequip')
  await wait("!document.querySelector('svg [data-accessory=hat]') && !!document.querySelector('[aria-label=\"Equip Ribbon hat\"]')")
  assert.equal(equipped.hat, undefined)
  await click('button[aria-label="Activate Extra-time ticket"]', 'Activate')
  await wait("document.body.innerText.includes('Activated for an eligible round.') && document.body.innerText.includes('Ready for an eligible round')")
  assert.equal(equipped.timer, 'time_ticket')
  assert.equal(stock.time_ticket, 1, 'Activation equips the ticket; the server spends it when opening a round')
  const feedStock = "document.querySelector('[aria-label=\"Feed 1 Pumpkin bites from bag\"]')"
  await wait(`!!${feedStock} && !${feedStock}.disabled`)
  await evaluate(`(() => { const button = ${feedStock}; button.click(); button.click() })()`)
  await wait("document.body.innerText.includes('+3 companion EXP next eligible study activity today')")
  await wait("!!document.querySelector('svg.pet-avatar[data-animation=eating]')")
  assert.equal(orderRequests.filter(request => request.path.endsWith('/feed')).length, 2)
  assert.equal(stock.pumpkin_bites, 0)
  assert.equal(balance, 60)
  await click('a[href="/pets"]', 'Back to companion')
  await wait("document.body.innerText.includes('Active bonuses') && document.body.innerText.includes('+3 companion EXP next eligible study activity today')")
  await click('button', 'Pause companion')
  await click('a[href="/pets/shop"]', 'Companion shop')
  await wait("document.body.innerText.includes('Resume to earn EXP') && document.querySelector('[aria-label=\"Buy Rice porridge for 8 Gold\"]')?.disabled")

  pet.enabled = true
  await call('Page.navigate', { url: base + '/games/falling' })
  const enCommon = JSON.parse(await readFile(new URL('../src/i18n/locales/en/common.json', import.meta.url), 'utf8'))
  await click('[role=dialog] button', enCommon.gameHelp.understood)
  await click('button', enCommon.arcadeLearning.modes.free)
  await wait("document.body.innerText.includes('Timed practice with the equipped ticket')")
  await evaluate("[...document.querySelectorAll('label')].find(el => el.textContent.includes('Timed practice with the equipped ticket')).querySelector('input').click()")
  await click('button', enCommon.minigames.start)
  await wait("document.querySelector('[role=alert]')?.textContent.includes('confirm the timed practice round')")
  assert.equal(roundStarts.length, 1)
  assert.equal(await evaluate("!!document.querySelector('[role=timer]')"), false)
  const beforePractice = await evaluate(`JSON.stringify(Object.entries(localStorage).filter(([key]) => key.startsWith('senpaiai.arcade.') || key.includes('minigames')).sort())`)
  await click('button', 'Retry request')
  await wait("!!document.querySelector('[role=timer]') && document.body.innerText.includes('+3 seconds in timed practice')")
  assert.deepEqual(roundStarts[0], roundStarts[1])
  assert.equal(stock.time_ticket, 0)
  if (await evaluate(`!!${selector('button', enCommon.minigames.pause)}`)) await click('button', enCommon.minigames.pause)
  await wait("document.body.innerText.includes('The time for this practice round has ended.')")
  assert.equal(roundFinishes.length, 1)
  assert.equal(await evaluate(`JSON.stringify(Object.entries(localStorage).filter(([key]) => key.startsWith('senpaiai.arcade.') || key.includes('minigames')).sort())`), beforePractice)

  activeTheme = 'than-khe'
  await call('Page.navigate', { url: base + '/pets' })
  await wait("document.documentElement.dataset.theme === 'than-khe' && !!document.querySelector('.pet-stage')")
  await verifyWidth(320)
  await screenshot('pet-green-mobile')
  await call('Page.navigate', { url: base + '/profile' })
  await wait("document.documentElement.dataset.theme === 'than-khe' && document.querySelectorAll('#profile-panel-overview progress').length === 2")
  await verifyWidth(320)
  await screenshot('profile-green-mobile-overview')
  await click('main [role=tab]', 'Account & settings')
  await verifyWidth(320)
  await screenshot('profile-green-mobile-account')
  activeTheme = 'sakura'
  await viewport(1440, 950)
  await call('Page.reload')
  await wait("document.documentElement.dataset.theme === 'sakura' && !!document.querySelector('main [role=tab]')")
  await evaluate(`document.querySelector('button[aria-label="Switch to light theme"]').click()`)
  await wait("!document.documentElement.classList.contains('dark')")
  await evaluate("document.getElementById('profile-tab-overview').click()")
  await wait("document.querySelectorAll('#profile-panel-overview progress').length === 2")
  await wait(`[...document.querySelectorAll('main header dl dd')].some(el => el.textContent.trim() === '${done ? '1 day' : '0 days'}')`)
  await verifyWidth(1440)
  await screenshot('profile-pink-desktop-overview')
  await click('main a[href="/pets"]', 'Open companion page')
  await wait("document.documentElement.dataset.theme === 'sakura' && !!document.querySelector('.pet-stage')")
  await evaluate(`(() => { const select = document.querySelector('select.pet-shop-button'); select.value = 'sakura'; select.dispatchEvent(new Event('change', { bubbles: true })) })()`)
  await wait("document.querySelector('.pet-stage')?.dataset.scene === 'sakura'")
  await verifyWidth(1440)
  await screenshot('pet-pink-sakura-night')
  await click('a[href="/pets/shop"]', 'Companion shop')
  await wait("document.documentElement.dataset.theme === 'sakura' && !!document.querySelector('.pet-shop-items')")
  await screenshot('shop-pink-desktop')
  studyDashboard = true
  await call('Page.navigate', { url: base + '/' })
  await wait("location.pathname === '/today' && document.querySelector('main h1')?.textContent === 'Study Today'")
  await wait("document.querySelector('main').innerText.includes('5 cards are due.') && !!document.querySelector('main a[href=\"/daily?resume=1\"]')")
  assert.equal(await evaluate("document.querySelectorAll('#today-plan + ul > li').length"), 3)
  await screenshot('today-sakura-desktop')
  await click('main a[href="/daily?resume=1"]', 'Continue your task')
  await wait("location.pathname === '/daily' && location.search === '' && document.querySelector('main').innerText.includes('Resume fixture question')")
  await viewport(320, 900)
  await call('Page.navigate', { url: base + '/mistakes?pending=1' })
  await wait("document.querySelector('main h1')?.textContent.includes('Mistake Notebook') && document.querySelector('main').innerText.includes('〜てしまう')")
  assert.equal(await evaluate("document.querySelector('main').innerText.includes('Station announcements')"), false)
  await evaluate("document.querySelector('main input[type=checkbox]').click()")
  await wait("document.querySelector('main').innerText.includes('Station announcements')")
  await click('main button', 'Listening')
  await wait("location.search.includes('skill=listening') && !!document.querySelector('main a[href=\"/listening/8\"]')")
  assert.equal(await evaluate("document.querySelector('main').innerText.includes('〜てしまう')"), false)
  await verifyWidth(320)
  await screenshot('mistakes-sakura-mobile')
  await call('Page.navigate', { url: base + '/profile' })
  await click('main [role=tab]', 'Account & settings')
  await click('main button', 'Delete account')
  await wait("!!document.querySelector('[role=alertdialog]')")
  assert.equal(deleteRequests, 0)
  await click('[role=alertdialog] button', 'Delete account')
  await wait("location.pathname === '/login'")
  assert.equal(deleteRequests, 1)
  assert.deepEqual(exceptions, [])
  console.log('Browser checks passed: Study Today, daily resume, Mistake Notebook filters, profile, SVG companions, shop transactions and responsive themes.')
  console.log(`Screenshots: ${output}`)
} finally {
  if (socket?.readyState === WebSocket.OPEN) {
    await Promise.race([call('Browser.close').catch(() => undefined), delay(800)])
    socket.close()
  }
  if (browser && browser.exitCode === null) browser.kill()
  await server.close()
}
