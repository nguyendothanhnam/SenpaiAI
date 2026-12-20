import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const browserPath = process.env.SHIRITORI_CHROMIUM
const prefix = '/shiritori-fixture-api'
const levels = ['N5', 'N4', 'N3', 'N2', 'N1']
const first = { id: 'seed', word: 'りんご', reading: 'りんご', meaning_vi: 'Táo', meaning_en: 'Apple', level: 'N5', last: 'ご', verified: true, actor: 'ai' }
const alternative = { ...first, id: 'alternative', word: 'ごみ', reading: 'ごみ', meaning_vi: 'Rác', meaning_en: 'Rubbish', last: 'み', actor: 'player' }
const matchId = '00000000-0000-4000-8000-000000000001'
let active = null
let modelOn = false
const submissions = []
const snapshot = () => active && { ...active, server_time: new Date().toISOString() }

async function fixture(req, res, next) {
  const url = new URL(req.url, 'http://localhost')
  if (!url.pathname.startsWith(prefix)) return next()
  const path = url.pathname.slice(prefix.length)
  const json = data => {
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(data))
  }
  const body = async () => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    return JSON.parse(raw)
  }
  if (path === '/auth/me') return json({
    id: 1, username: 'Learner', email: 'fixture@example.com', is_active: true,
    current_jlpt_level: 'N3', learning_goals: [], ui_language: 'en',
  })
  if (path === '/placement/status') return json({ has_confirmed: true, has_estimated_level: true })
  if (path === '/learning/overview') return json({ skills: { kanji: { evidence: 'insufficient' }, vocab: { evidence: 'insufficient' } } })
  if (path === '/rewards/me') return json({ points_balance: 0, unlocked: { themes: [], backgrounds: [] } })
  if (path === '/minigames/review') return json({ items: [], total: 0 })
  if (path === '/minigames/rewards') return json({ policy: { daily_cap: 100, maximum: 20 }, earned_today: 0, remaining_today: 100, timezone: 'Asia/Ho_Chi_Minh' })
  if (path === '/shiritori/catalog') return json({ enabled: true, turn_seconds: 25, practice_model_check_available: modelOn,
    levels: levels.map((level, index) => ({ level, unlocked: index < 3, available: true, exact_entries: 3 })),
  })
  if (path === '/shiritori/matches/active') return json({ match: active?.phase === 'finished' ? null : snapshot() })
  if (path === '/shiritori/matches' && req.method === 'POST') {
    const { level, difficulty, mode, request_id } = await body()
    assert.match(request_id, /^[a-f\d-]{36}$/)
    active = {
      id: matchId, level, difficulty, mode, phase: 'player', turn: 1, outcome: null, reward: null,
      opens_at: new Date().toISOString(), deadline_at: new Date(Date.now() + 25000).toISOString(),
      required_kana: 'ご', moves: [first], longest_chain: 1, hints_remaining: 3,
      model_check_available: modelOn, last_issue: null,
    }
    return json(snapshot())
  }
  if (path === `/shiritori/matches/${matchId}`) return json(snapshot())
  if (path.endsWith('/hint')) {
    active.hints_remaining--
    return json({ action: { code: 'hint', word: alternative }, match: snapshot() })
  }
  if (path.endsWith('/lookup')) return json({ items: [alternative], restricted: false })
  if (path.endsWith('/review')) return json({ action: { code: 'review_saved' }, match: snapshot() })
  if (path.endsWith('/turns')) {
    const move = await body()
    submissions.push(move)
    if (move.word === 'ごみ' && !move.choice_id) {
      active.last_issue = { code: 'ambiguous_word', input: move.word, choices: [alternative] }
      return json({ action: active.last_issue, match: snapshot() })
    }
    if (move.choice_id === alternative.id) {
      active = { ...active, phase: 'finished', outcome: 'ai_no_word', longest_chain: 2,
        moves: [first, alternative], last_issue: null, reward: { status: 'awarded', coins: 4 },
      }
      return json({ action: { code: 'accepted', accepted: true }, match: snapshot() })
    }
    return json({ action: { code: 'wrong_initial' }, match: snapshot() })
  }
  return json({ items: [], total: 0, unread_count: 0 })
}

const config = {
  define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify(prefix) },
  ssr: { noExternal: ['axios'] },
  resolve: { alias: [{ find: /^axios$/, replacement: fileURLToPath(new URL('../node_modules/axios/dist/esm/axios.js', import.meta.url)) }] },
  server: { host: '127.0.0.1', port: 0, hmr: false, middlewareMode: !browserPath },
  plugins: [{ name: 'shiritori-fixture', configureServer: server => { server.middlewares.use(fixture) } }],
}
const server = await createServer(config)
let browser
let socket
try {
  const { secondsRemaining, syncDelay } = await server.ssrLoadModule('/src/services/shiritori.ts')
  const match = { phase: 'player', deadline_at: '2026-12-20T09:00:25Z', server_time: '2026-12-20T09:00:00Z' }
  assert.equal(secondsRemaining(match, 100, 100), 25)
  assert.equal(secondsRemaining(match, 100, 1340), 24)
  assert.equal(secondsRemaining(match, 100, 25100), 0)
  assert.equal(syncDelay(match), 25080)
  assert.equal(syncDelay({ ...match, phase: 'thinking', opens_at: '2026-12-20T09:00:00.700Z' }), 780)
  const { FREE_SHIRITORI, filterGames, GAMES_DATA } = await server.ssrLoadModule('/src/features/gameHub/catalog.ts')
  assert.ok(GAMES_DATA.some(game => game.to === '/games/shiritori'))
  assert.equal(FREE_SHIRITORI.to, '/games/shiritori-free')
  const [vi, en] = await Promise.all(['vi', 'en'].map(async lang =>
    JSON.parse(await readFile(new URL(`../src/i18n/locales/${lang}/common.json`, import.meta.url), 'utf8'))))
  for (const lang of [vi, en]) {
    assert.equal(filterGames([FREE_SHIRITORI], 'vocabulary', lang.freeShiritori.title, key =>
      key.split('.').reduce((value, part) => value[part], lang))[0], FREE_SHIRITORI)
    assert.ok(lang.gameGuides[FREE_SHIRITORI.id].steps['3'])
  }
  for (const key of Object.keys(en.freeShiritori)) {
    if (typeof en.freeShiritori[key] === 'string') {
      const vars = value => value.match(/{{\w+}}/g) ?? []
      assert.deepEqual(vars(vi.freeShiritori[key]), vars(en.freeShiritori[key]), key)
    } else {
      assert.deepEqual(Object.keys(vi.freeShiritori[key]), Object.keys(en.freeShiritori[key]))
    }
  }
  console.log('Shiritori clock, catalog, and VI/EN translations passed.')

  if (browserPath) {
    await server.listen()
    const profile = await mkdtemp(fileURLToPath(new URL('../../tmp/shiritori-browser-', import.meta.url)))
    browser = spawn(browserPath, [
      '--headless=new', '--no-first-run', '--disable-gpu', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
    ], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] })
    const endpoint = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error('Chromium startup timed out')), 15000)
      browser.once('error', error => { clearTimeout(timeout); reject(error) })
      browser.stderr.on('data', chunk => {
        const url = chunk.toString().match(/DevTools listening on (ws:\/\/\S+)/)?.[1]
        if (url) { clearTimeout(timeout); resolve(url) }
      })
    })
    const pages = await fetch(new URL(endpoint).origin.replace('ws:', 'http:') + '/json').then(res => res.json())
    socket = new WebSocket(pages.find(page => page.type === 'page').webSocketDebuggerUrl)
    await new Promise(resolve => socket.addEventListener('open', resolve, { once: true }))
    let id = 0
    const callbacks = new Map()
    socket.addEventListener('message', event => {
      const data = JSON.parse(event.data)
      if (data.id) {
        callbacks.get(data.id)?.(data)
        callbacks.delete(data.id)
      }
    })
    const call = (method, params = {}) => new Promise((resolve, reject) => {
      const current = ++id
      const timer = setTimeout(() => reject(Error(method)), 15000)
      callbacks.set(current, result => {
        clearTimeout(timer)
        if (result.error) reject(Error(JSON.stringify(result.error)))
        else resolve(result.result)
      })
      socket.send(JSON.stringify({ id: current, method, params }))
    })
    const js = async expression => {
      const value = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
      if (value.exceptionDetails) throw Error(value.exceptionDetails.exception?.description)
      return value.result.value
    }
    const wait = expression => js(`(async () => {
      for (let i = 0; i < 120; i++) { if (${expression}) return; await new Promise(resolve => setTimeout(resolve, 70)) }
      throw Error(${JSON.stringify(expression)} + '\\n' + document.body.innerText.slice(0, 1000))
    })()`)
    await call('Page.enable')
    await call('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('access_token', 'fixture');
      localStorage.setItem('senpai-ai-language', 'en');
      localStorage.setItem('senpai-ai-theme-v2', JSON.stringify({ mode: 'system' }));` })
    const url = server.resolvedUrls.local[0]
    await call('Page.navigate', { url: url + 'games' })
    await wait("document.querySelector('a[href=\"/games/shiritori-free\"]')")
    await js("document.querySelector('.game-hub details summary').click()")
    await js("document.querySelector('.game-hub input[type=checkbox]').click()")
    await wait("!document.querySelector('a[href=\"/games/shiritori-free\"]')")
    await js("document.querySelector('.game-hub input[type=checkbox]').click()")
    await wait("document.querySelector('a[href=\"/games/shiritori-free\"]')")
    await js("document.querySelector('a[href=\"/games/shiritori-free\"]').click()")
    await wait("document.querySelectorAll('.shiritori-shell select').length === 2")
    assert.deepEqual(await js("Array.from(document.querySelector('.shiritori-shell select').options, o => o.disabled)"),
      [false, false, false, true, true])
    modelOn = true
    await call('Page.reload')
    await wait("document.querySelectorAll('.shiritori-shell select').length === 3")
    await js("document.querySelector('.shiritori-shell form button[type=submit]').click()")
    await wait("document.querySelector('.shiritori-turn mark')?.textContent === 'ご'")
    await call('Page.reload')
    await wait("document.querySelector('.shiritori-turn mark')?.textContent === 'ご'")
    await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 900, deviceScaleFactor: 1, mobile: false })
    const capture = async name => {
      const { data } = await call('Page.captureScreenshot', { format: 'png' })
      await writeFile(new URL(`../../tmp/${name}.png`, import.meta.url), Buffer.from(data, 'base64'))
    }
    await capture('shiritori-playing-390')
    await js("document.querySelector('.shiritori-tools button').click()")
    await wait("document.querySelector('.shiritori-tools').textContent.includes('2 left')")
    await js(`(() => {
      const input = document.getElementById('shiritori-entry');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'ごみ');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }));
      input.form.requestSubmit();
      input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
    })()`)
    assert.equal(submissions.length, 0)
    await js("document.querySelector('.shiritori-entry').requestSubmit()")
    await wait("document.querySelector('.shiritori-choices button')")
    assert.equal(await js("document.activeElement === document.querySelector('.shiritori-choices button')"), true)
    await js("document.querySelector('.shiritori-choices button').click()")
    await wait("document.querySelector('#shiritori-finish')")
    assert.equal(submissions.length, 2)
    assert.ok(await js("document.querySelector('.shiritori-composer').textContent.includes('4 coins')"))
    await js("document.querySelector('.shiritori-reference summary').click()")
    await js(`(() => {
      const input = document.getElementById('shiritori-lookup');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'ごみ');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`)
    await js("document.querySelector('.shiritori-lookup-form').requestSubmit()")
    await wait("document.querySelector('.shiritori-results li')")
    for (const width of [320, 390, 1280]) {
      await call('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false })
      for (const theme of ['light', 'dark']) {
        await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }, { name: 'prefers-reduced-motion', value: 'reduce' }] })
        await wait(`document.documentElement.classList.contains('dark') === ${theme === 'dark'}`)
        assert.equal(await js("document.querySelector('.shiritori-shell').scrollWidth <= document.querySelector('.shiritori-shell').clientWidth"), true)
        if (width === 320) await capture(`shiritori-${theme}-320`)
      }
    }
    console.log('Shiritori browser flow, IME, reload, lookup, and light/dark layouts passed.')
  }
} finally {
  socket?.close()
  browser?.kill()
  await server.close()
}
