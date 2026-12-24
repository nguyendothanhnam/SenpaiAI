import assert from 'node:assert/strict'
import test from 'node:test'
import axios from 'axios/dist/browser/axios.cjs'
import { setup } from './helpers/sessionHarness.mjs'

test('parallel 401s rotate once, retry requests and keep the route', async () => {
  const app = setup()
  let rotations = 0
  app.api.defaults.adapter = async config => {
    if (config.url.endsWith('/auth/refresh')) { rotations++; await new Promise(r=>setTimeout(r,10)); return app.ok(config,{access_token:'new',refresh_token:'sid.refresh-2'}) }
    if (config.headers.Authorization === 'Bearer old') return app.fail(401,config)
    return app.ok(config)
  }
  const responses = await Promise.all([app.api.get('/library/documents'),app.api.get('/library/stats')])
  assert.equal(rotations,1)
  assert.equal(responses.length,2)
  assert.equal(app.values.get('refresh_token'),'sid.refresh-2')
  assert.equal(app.location.pathname,'/library')
  assert.deepEqual(app.events,['senpai-session-renewed'])
})

test('refresh rejection requests inline reauthentication and retains the return URL', async () => {
  const app = setup()
  app.api.defaults.adapter = config => Promise.resolve().then(()=>app.fail(401,config))
  await assert.rejects(app.api.get('/library/documents'))
  assert.equal(app.values.get('senpai-return-to'),'/library?doc_id=2#notes')
  assert.ok(app.events.includes('senpai-session-expired'))
  assert.equal(app.location.pathname,'/library')
})

test('near-expiry credentials renew before sending a write request', async () => {
  const near = `a.${btoa(JSON.stringify({exp:Date.now()/1000+30}))}.b`
  const app = setup(near)
  const order=[]
  app.api.defaults.adapter = async config => {
    order.push(config.url)
    return app.ok(config, config.url.endsWith('/refresh') ? {access_token:'new',refresh_token:'new-r'} : {})
  }
  await app.api.put('/library/documents/2',{title:'draft'})
  assert.deepEqual(order,['http://test/api/auth/refresh','/library/documents/2'])
})

test('network refresh failure warns and retains credentials without replaying a write', async () => {
  const app=setup()
  let writes=0
  app.api.defaults.adapter = async config => {
    if (config.url.endsWith('/refresh')) throw new axios.AxiosError('Network Error','ERR_NETWORK')
    writes++; return app.fail(401,config)
  }
  await assert.rejects(app.api.put('/library/documents/2',{title:'draft'}))
  assert.equal(writes,1)
  assert.equal(app.values.get('refresh_token'),'sid.refresh-1')
  assert.deepEqual(app.events,['senpai-session-warning'])
})

test('a delayed response cannot overwrite a later login or replay its request as another account', async () => {
  const app=setup()
  app.api.defaults.adapter = async config => {
    if (config.url.endsWith('/refresh')) {
      app.values.set('access_token','other-user');app.values.set('refresh_token','other-refresh')
      return app.ok(config,{access_token:'late-old',refresh_token:'late-refresh'})
    }
    return app.fail(401,config)
  }
  await assert.rejects(app.api.get('/library/documents'))
  assert.equal(app.values.get('access_token'),'other-user')
  assert.equal(app.values.get('refresh_token'),'other-refresh')
})

test('the previous learning session for the admin account is cleared without touching the admin session', async () => {
  const app = setup()
  app.values.set('senpai-admin-access', 'separate-session')
  app.api.defaults.adapter = config => Promise.reject(new axios.AxiosError('Forbidden', 'ERR_BAD_REQUEST', config,
    undefined, { status: 403, data: { detail: 'admin_learning_disabled' }, headers: {}, config }))
  await assert.rejects(app.api.get('/auth/me'))
  assert.equal(app.values.has('access_token'), false)
  assert.equal(app.values.has('refresh_token'), false)
  assert.equal(app.values.get('senpai-admin-access'), 'separate-session')
  assert.deepEqual(app.events, ['senpai-learning-signed-out'])
})
