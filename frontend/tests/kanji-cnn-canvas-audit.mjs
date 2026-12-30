// Executes the actual pure Canvas functions in Chromium; no account or live DB.
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import http from 'node:http'
import path from 'node:path'
import { createHash } from 'node:crypto'

const [input, output, chrome, sourceOverride] = process.argv.slice(2)
if (!chrome) throw Error('Usage: node tests/kanji-cnn-canvas-audit.mjs fixtures.json output-dir chrome.exe')
const source = await readFile(sourceOverride || new URL('../src/components/kanji/KanjiCanvas.jsx', import.meta.url), 'utf8')
const pure = source.slice(source.indexOf('const CANVAS_WIDTH'), source.indexOf('const KanjiCanvas ='))
const fixtures = JSON.parse(await readFile(input, 'utf8'))
const server = http.createServer((req, res) => { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><canvas id="visible" width="720" height="720"></canvas>') })
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
await mkdir(output, { recursive: true })
const browser = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', `--user-data-dir=${path.resolve(output, 'chrome-profile')}`, 'about:blank'], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] })
let socket
try {
  const endpoint = await new Promise((resolve, reject) => {
    let log = ''
    const timer = setTimeout(() => reject(Error('Chromium startup timed out')), 20000)
    browser.on('error', reject)
    browser.stderr.on('data', chunk => { log += chunk; const m = log.match(/DevTools listening on (ws:\/\/[^\s]+)/); if (m) { clearTimeout(timer); resolve(m[1]) } })
  })
  const origin = new URL(endpoint).origin.replace('ws:', 'http:')
  const pages = await fetch(origin + '/json', { signal: AbortSignal.timeout(20000) }).then(r => r.json())
  socket = new WebSocket(pages.find(p => p.type === 'page').webSocketDebuggerUrl)
  await new Promise(resolve => socket.addEventListener('open', resolve, { once: true }))
  let id = 0; const pending = new Map()
  socket.addEventListener('message', e => { const d = JSON.parse(e.data); if (d.id) { const p = pending.get(d.id); pending.delete(d.id); d.error ? p.reject(Error(JSON.stringify(d.error))) : p.resolve(d.result) } })
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const n = ++id, timer = setTimeout(() => { pending.delete(n); reject(Error('CDP timeout: '+method)) }, 20000)
    pending.set(n, { resolve: r => { clearTimeout(timer); resolve(r) }, reject: e => { clearTimeout(timer); reject(e) } })
    socket.send(JSON.stringify({ id: n, method, params }))
  })
  const js = async expression => { const r = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw Error(JSON.stringify(r.exceptionDetails)); return r.result.value }
  await call('Page.navigate', { url: `http://127.0.0.1:${server.address().port}` })
  await js('new Promise(resolve => document.readyState === "complete" ? resolve() : window.addEventListener("load", resolve, {once:true}))')
  // Candidate is the same code with just export stroke width scaled with geometry.
  const candidate = pure.replace('const BASE_LINE_WIDTH = 18', 'const BASE_LINE_WIDTH = 18 * exportScale')
  const baseline = `(strokes)=>{${pure};return createRecognitionImage(strokes)}`
  const scaled = `(strokes)=>{const b=strokes.flat();const span=Math.max(1,Math.max(...b.map(p=>p.x))-Math.min(...b.map(p=>p.x)),Math.max(...b.map(p=>p.y))-Math.min(...b.map(p=>p.y)));const exportScale=256*(1-2*.13)/span;${candidate};return createRecognitionImage(strokes)}`
  await js(`window.renderBaseline=${baseline};window.renderScaled=${scaled};true`)
  const rows = []
  for (const fixture of fixtures) {
    const rendered = await js(`(()=>{const s=${JSON.stringify(fixture.strokes)};return {baseline:renderBaseline(s),scaled:renderScaled(s)}})()`)
    const row = { ...fixture }; delete row.strokes
    for (const [name, data] of Object.entries(rendered)) {
      const bytes = Buffer.from(data.split(',')[1], 'base64')
      const filename = fixture.id + '-' + name + '.png'
      await writeFile(path.join(output, filename), bytes)
      row[name] = filename; row[name + '_sha256'] = createHash('sha256').update(bytes).digest('hex')
    }
    rows.push(row)
  }
  await writeFile(path.join(output, 'manifest.json'), JSON.stringify({ source_sha256: createHash('sha256').update(source).digest('hex'), browser: await call('Browser.getVersion'), rows }, null, 2))
  console.log(JSON.stringify({ samples: rows.length, manifest: path.join(output, 'manifest.json') }))
} finally { socket?.close(); browser.kill(); server.close() }
