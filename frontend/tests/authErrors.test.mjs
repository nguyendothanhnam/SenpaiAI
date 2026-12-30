import assert from 'node:assert/strict'
import test from 'node:test'
import { setup } from './helpers/sessionHarness.mjs'

for (const url of ['/auth/login', '/auth/login/', 'http://localhost:8000/api/auth/login?lang=vi', '/auth/register']) {
  test(`invalid credentials at ${url} reach the form without reloading`, async () => {
    const app=setup()
    app.api.defaults.adapter=async config=>app.fail(401,config)
    await assert.rejects(app.api.post(url,{email:'missing@example.com',password:'wrong'}))
    assert.equal(app.location.pathname,'/library')
    assert.equal(app.values.get('access_token'),'old')
    assert.deepEqual(app.events,[])
  })
}
test('expired legacy access requests reauthentication without unmounting the page',async()=>{
  const app=setup('old',null)
  app.api.defaults.adapter=async config=>app.fail(401,config)
  await assert.rejects(app.api.get('/auth/me'))
  assert.deepEqual(app.events,['senpai-session-expired'])
  assert.equal(app.location.pathname,'/library')
})
test('server failures retain credentials without session notices',async()=>{
  const app=setup()
  app.api.defaults.adapter=async config=>app.fail(500,config)
  await assert.rejects(app.api.get('/auth/me'))
  assert.equal(app.values.get('access_token'),'old')
  assert.deepEqual(app.events,[])
})
