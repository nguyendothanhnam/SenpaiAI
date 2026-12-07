import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'

// Bổ sung các vùng chưa có smoke: auth âm tính, nhắc học + thông báo, Thư viện CRUD,
// Flashcard đám mây (CRUD, review idempotent, cách ly giữa 2 tài khoản), cửa hàng, kanji.
// Chỉ tạo/xóa 2 tài khoản dùng một lần của chính lần chạy này.
if (!process.argv.includes('--create-test-account')) {
  console.error('Thêm --create-test-account để tạo 2 tài khoản thử dùng một lần và tự xóa sau khi chạy.')
  process.exit(1)
}
const base = process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, '')
assert.ok(base, 'Thiếu EXPO_PUBLIC_API_URL')
const suffix = randomBytes(5).toString('hex')
const makeAccount = (tag) => ({ email: `${tag}-${suffix}@example.com`, username: `${tag}_${suffix}`, password: randomBytes(18).toString('hex') })
const A = { ...makeAccount('xa') }
const B = { ...makeAccount('xb') }
let warnings = 0

async function call(account, path, { method = 'GET', body, bearer } = {}) {
  const token = bearer === undefined ? account?.token : bearer
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(60000),
  })
  let data = null
  if (response.status !== 204) { try { data = await response.json() } catch { data = null } }
  return { status: response.status, data }
}
// Bước phụ thuộc AI/vector/model: lỗi chỉ cảnh báo, không làm hỏng cả lượt chạy.
async function soft(name, fn) {
  try { await fn(); console.log(`PASS  ${name}`) } catch (error) { warnings += 1; console.log(`WARN  ${name}: ${error.message.split('\n')[0]}`) }
}
const step = (name) => console.log(`PASS  ${name}`)

async function signUp(account) {
  const created = await call(null, '/auth/register', { method: 'POST', body: account })
  assert.equal(created.status, 201, `Đăng ký ${account.username} không trả về 201`)
  account.id = created.data.id
  const login = await call(null, '/auth/login', { method: 'POST', body: { email: account.email, password: account.password } })
  assert.equal(login.status, 200)
  account.token = login.data.access_token
}

try {
  await signUp(A)
  await signUp(B)

  // ---- 1. Auth âm tính ----
  const duplicate = await call(null, '/auth/register', { method: 'POST', body: A })
  assert.equal(duplicate.status, 400, 'Đăng ký trùng email/username phải bị từ chối 400')
  const wrong = await call(null, '/auth/login', { method: 'POST', body: { email: A.email, password: 'sai-mat-khau-123' } })
  assert.equal(wrong.status, 401, 'Sai mật khẩu phải trả 401')
  const anonymous = await call(null, '/auth/me', { bearer: null })
  assert.ok([401, 403].includes(anonymous.status), `Không token phải bị chặn (nhận ${anonymous.status})`)
  step('auth: đăng ký trùng 400, sai mật khẩu 401, không token bị chặn')

  // ---- 2. Nhắc học + thông báo ----
  let r = await call(A, '/reminders/settings')
  assert.equal(r.status, 200)
  for (const key of ['enabled', 'timezone', 'reminder_time', 'days_of_week', 'types', 'quiet_start', 'quiet_end', 'max_per_day']) assert.ok(key in r.data, `Thiếu trường ${key}`)
  r = await call(A, '/reminders/settings', { method: 'PUT', body: { enabled: true, reminder_time: '20:30', days_of_week: [1, 2, 3], max_per_day: 3, types: ['daily_task'] } })
  assert.equal(r.status, 200)
  assert.equal(r.data.reminder_time, '20:30'); assert.deepEqual(r.data.days_of_week, [1, 2, 3]); assert.equal(r.data.max_per_day, 3)
  assert.equal((await call(A, '/reminders/settings')).data.reminder_time, '20:30', 'Cài đặt nhắc học phải được lưu')
  for (const bad of [{ days_of_week: [7] }, { days_of_week: [1, 1] }, { max_per_day: 0 }, { reminder_time: '25:99' }, { enabled: null }]) {
    const rejected = await call(A, '/reminders/settings', { method: 'PUT', body: bad })
    assert.equal(rejected.status, 422, `Dữ liệu ${JSON.stringify(bad)} phải bị từ chối 422 (nhận ${rejected.status})`)
  }
  const badZone = await call(A, '/reminders/settings', { method: 'PUT', body: { timezone: 'Mars/Olympus' } })
  assert.ok([400, 422].includes(badZone.status), 'Múi giờ không hợp lệ phải bị từ chối')
  r = await call(A, '/reminders/suggested-time'); assert.equal(r.status, 200); assert.equal(typeof r.data.sample_count, 'number')
  step('nhắc học: đọc/lưu/kiểm tra dữ liệu sai/múi giờ/giờ gợi ý')
  r = await call(A, '/notifications/?limit=20'); assert.equal(r.status, 200); assert.ok(Array.isArray(r.data))
  r = await call(A, '/notifications/unread-count'); assert.equal(r.status, 200); assert.equal(typeof r.data.unread_count, 'number')
  r = await call(A, '/notifications/read-all', { method: 'POST' }); assert.equal(r.status, 200); assert.equal(typeof r.data.updated, 'number')
  assert.equal((await call(A, '/notifications/999999999/read', { method: 'POST' })).status, 404)
  step('thông báo: danh sách, số chưa đọc, đọc tất cả, id lạ 404')

  // ---- 3. Thư viện CRUD ----
  const title = `Smoke extra ${suffix}`
  const payload = { title, content: 'これは統合テストのための短い文章です。日本語を勉強します。', document_type: 'vocabulary', jlpt_level: 'N5', tags: ['smoke'], source_url: null }
  const categories = await call(A, '/library/categories'); assert.equal(categories.status, 200); assert.ok(Array.isArray(categories.data.document_types))
  const statsBefore = await call(A, '/library/stats'); assert.equal(statsBefore.status, 200); assert.equal(typeof statsBefore.data.total_documents, 'number')
  const created = await call(A, '/library/documents', { method: 'POST', body: payload }); assert.equal(created.status, 201)
  const docId = created.data.id; assert.ok(docId)
  assert.equal((await call(A, `/library/documents/${docId}`)).data.title, title)
  const updated = await call(A, `/library/documents/${docId}`, { method: 'PUT', body: { ...payload, title: `${title} (sửa)` } })
  assert.equal(updated.status, 200); assert.equal(updated.data.title, `${title} (sửa)`)
  const listed = await call(A, '/library/documents?limit=50&scope=mine'); assert.equal(listed.status, 200)
  assert.ok((listed.data.items ?? listed.data.documents ?? []).some((d) => d.id === docId), 'Tài liệu vừa tạo phải có trong danh sách của tôi')
  const bad = await call(A, '/library/documents', { method: 'POST', body: { ...payload, title: '' } })
  assert.ok([400, 422].includes(bad.status), 'Tiêu đề rỗng phải bị từ chối')
  step('thư viện: danh mục, thống kê, tạo/đọc/sửa/liệt kê/validate')
  await soft('thư viện: tìm kiếm ngữ nghĩa (cần ChromaDB)', async () => {
    const s = await call(A, '/library/search', { method: 'POST', body: { query: '日本語', limit: 5, offset: 0 } })
    assert.equal(s.status, 200); assert.ok(Array.isArray(s.data.results))
  })
  // Cách ly: tài khoản B không được sửa/xóa tài liệu riêng của A
  const intruderEdit = await call(B, `/library/documents/${docId}`, { method: 'PUT', body: payload })
  assert.ok([403, 404].includes(intruderEdit.status), `Người khác sửa tài liệu riêng phải bị chặn (nhận ${intruderEdit.status})`)
  const intruderDelete = await call(B, `/library/documents/${docId}`, { method: 'DELETE' })
  assert.ok([403, 404].includes(intruderDelete.status), `Người khác xóa tài liệu riêng phải bị chặn (nhận ${intruderDelete.status})`)
  const visibleToB = await call(B, `/library/documents/${docId}`)
  assert.ok([403, 404].includes(visibleToB.status), `Tài liệu riêng của A không được lộ cho B (nhận ${visibleToB.status})`)
  step('thư viện: cách ly tài liệu riêng giữa 2 tài khoản')
  assert.equal((await call(A, `/library/documents/${docId}`, { method: 'DELETE' })).status, 204)
  assert.equal((await call(A, `/library/documents/${docId}`)).status, 404)
  step('thư viện: xóa và xác nhận 404')

  // ---- 4. Flashcard đám mây ----
  const cards = [['猫', 'con mèo', 'ねこ'], ['犬', 'con chó', 'いぬ'], ['水', 'nước', 'みず'], ['火', 'lửa', 'ひ']].map(([front, back, reading]) => ({ front, back, reading, note: '' }))
  const deckBody = { title: `Deck ${suffix}`, description: 'smoke', jlpt_level: 'N5', topic: 'smoke', cards }
  r = await call(A, '/flashcards', { method: 'POST', body: deckBody }); assert.equal(r.status, 200)
  const deck = r.data; assert.equal(deck.cards.length, 4); assert.ok(deck.cards.every((c) => c.id))
  r = await call(A, '/flashcards?limit=100'); assert.equal(r.status, 200); assert.ok(r.data.items.some((d) => d.id === deck.id))
  r = await call(A, `/flashcards/${deck.id}`); assert.equal(r.status, 200); assert.equal(r.data.title, deckBody.title)
  r = await call(A, `/flashcards/${deck.id}`, { method: 'PUT', body: { ...deckBody, title: `${deckBody.title} v2`, cards: deck.cards.map(({ id, front, back, reading, note }) => ({ id, front, back, reading, note })) } })
  assert.equal(r.status, 200); assert.equal(r.data.title, `${deckBody.title} v2`)
  assert.ok((await call(A, `/flashcards/${deck.id}/cards/${deck.cards[0].id}/star`, { method: 'PUT', body: { starred: true } })).status < 300)
  const badDeck = await call(A, '/flashcards', { method: 'POST', body: { ...deckBody, title: '' } })
  assert.equal(badDeck.status, 422, 'Bộ thẻ không tiêu đề phải bị từ chối 422')
  step('flashcard: tạo/liệt kê/xem/sửa/gắn sao/validate')
  const request_id = `req_${suffix}`
  const review = { request_id, mode: 'flip', duration_seconds: 20, results: deck.cards.map((c, i) => ({ card_id: c.id, correct: i % 2 === 0 })) }
  r = await call(A, '/flashcards/reviews', { method: 'POST', body: review }); assert.equal(r.status, 200); assert.equal(r.data.replayed, false)
  r = await call(A, '/flashcards/reviews', { method: 'POST', body: review }); assert.equal(r.status, 200); assert.equal(r.data.replayed, true)
  r = await call(A, '/flashcards/reviews', { method: 'POST', body: { ...review, duration_seconds: 99 } }); assert.equal(r.status, 409, 'Cùng request_id khác nội dung phải 409')
  r = await call(A, '/flashcards/reviews', { method: 'POST', body: { ...review, request_id: `dup_${suffix}`, results: [review.results[0], review.results[0]] } }); assert.equal(r.status, 422)
  r = await call(A, `/flashcards/stats?deck_id=${deck.id}`); assert.equal(r.status, 200); assert.equal(r.data.total, 4)
  r = await call(A, '/flashcards/queue?limit=50'); assert.equal(r.status, 200); assert.ok(Array.isArray(r.data.items))
  step('flashcard: review idempotent (replay/conflict/trùng thẻ), thống kê, hàng đợi')
  assert.equal((await call(B, `/flashcards/${deck.id}`)).status, 404, 'Bộ thẻ của A không được lộ cho B')
  assert.equal((await call(B, `/flashcards/${deck.id}`, { method: 'DELETE' })).status, 404)
  assert.equal((await call(B, '/flashcards/reviews', { method: 'POST', body: { ...review, request_id: `bx_${suffix}` } })).status, 404, 'B không được ôn thẻ của A')
  step('flashcard: cách ly dữ liệu giữa 2 tài khoản')
  r = await call(A, `/flashcards/${deck.id}/duplicate`, { method: 'POST' }); assert.equal(r.status, 200); assert.notEqual(r.data.id, deck.id)
  assert.equal((await call(A, `/flashcards/${r.data.id}`, { method: 'DELETE' })).status, 204)
  assert.equal((await call(A, `/flashcards/${deck.id}`, { method: 'DELETE' })).status, 204)
  assert.equal((await call(A, `/flashcards/${deck.id}`)).status, 404)
  step('flashcard: nhân bản và xóa')

  // ---- 5. Cửa hàng giao diện ----
  const shop = await call(A, '/rewards/shop'); assert.equal(shop.status, 200)
  assert.ok(shop.data.themes.some((t) => t.id === 'classic' && t.owned), 'Tài khoản mới phải sở hữu theme classic')
  const locked = shop.data.themes.find((t) => !t.owned)
  const before = (await call(A, '/rewards/me')).data.points_balance
  if (locked) {
    const buy = await call(A, '/rewards/shop/purchase', { method: 'POST', body: { item_type: 'theme', item_id: locked.id, equip: true } })
    assert.ok(buy.status >= 400 && buy.status < 500, `Không đủ điểm phải bị từ chối 4xx (nhận ${buy.status})`)
    assert.equal((await call(A, '/rewards/me')).data.points_balance, before, 'Điểm không được đổi khi mua thất bại')
    assert.equal((await call(A, '/rewards/equip', { method: 'PUT', body: { theme_id: locked.id } })).status, 409, 'Không được dùng theme chưa sở hữu')
  }
  step('cửa hàng: classic sở hữu sẵn, mua thiếu điểm bị từ chối, không đổi số dư')

  // ---- 6. Kanji viết tay ----
  const info = await call(A, '/kanji/model-info'); assert.equal(info.status, 200); assert.equal(typeof info.data.classes_count, 'number')
  const supported = await call(A, '/kanji/supported'); assert.equal(supported.status, 200); assert.ok(Array.isArray(supported.data.kanji))
  const noImage = await call(A, '/kanji/recognize', { method: 'POST', body: { strokes: [[{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.9 }]] } })
  assert.equal(noImage.status, 400, 'Thiếu image_data phải bị từ chối 400')
  step('kanji: thông tin model, danh sách hỗ trợ, nhận dạng thiếu ảnh bị từ chối')
  await soft('kanji: nhận dạng với ảnh hợp lệ (cần model PyTorch)', async () => {
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
    const res = await call(A, '/kanji/recognize', { method: 'POST', body: { image_data: png, strokes: [], target_kanji: null, jlpt_level: 'N5' } })
    assert.equal(res.status, 200); assert.ok(Array.isArray(res.data.predictions)); assert.equal(typeof res.data.low_confidence, 'boolean')
  })
} finally {
  for (const account of [A, B]) {
    if (!account.id) continue
    if (!account.token) account.token = (await call(null, '/auth/login', { method: 'POST', body: { email: account.email, password: account.password } })).data?.access_token
    const me = await call(account, '/auth/me')
    if (me.data?.id === account.id && me.data?.username === account.username) {
      const removed = await call(account, '/auth/me', { method: 'DELETE' })
      console.log(removed.status === 204 ? `CLEANUP đã xóa ${account.username}` : `CLEANUP LỖI: cần xóa tay ${account.username} (id ${account.id}), HTTP ${removed.status}`)
      if (removed.status !== 204) process.exitCode = 1
    } else console.log(`CLEANUP bỏ qua ${account.username}: không xác nhận được chủ tài khoản`)
  }
  if (warnings) console.log(`Có ${warnings} cảnh báo (bước phụ thuộc AI/vector/model); xem dòng WARN phía trên.`)
}
