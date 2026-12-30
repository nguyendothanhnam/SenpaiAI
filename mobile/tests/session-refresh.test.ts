import assert from 'node:assert/strict'
import test from 'node:test'
import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from 'axios'
import { createApiClient } from '../src/api/client'
import { Session } from '../src/auth/session'
import type { TokenStorage } from '../src/storage/types'
import type { User } from '../src/api/types'
import { expiresSoon } from '../src/auth/tokenExpiry'

test('native expiry scheduling decodes JWT without atob and ignores malformed hints', () => {
  const now = 1800000000000
  const token = (exp: unknown) => `a.${Buffer.from(JSON.stringify({exp})).toString('base64url')}.b`
  assert.equal(expiresSoon(token(now/1000+30), now), true)
  assert.equal(expiresSoon(token(now/1000+120), now), false)
  assert.equal(expiresSoon(token('invalid'), now), false)
  assert.equal(expiresSoon('malformed', now), false)
})

const user: User = { id:1,email:'user@example.com',username:'user',is_active:true,current_jlpt_level:'N5',learning_goals:[],exercise_points:0,created_at:'2026-12-05T00:00:00Z' }
function setup(token='old') {
  let access: string|null=token, refresh: string|null='sid.refresh-1', warnings=0
  const storage: TokenStorage={get:async()=>access,set:async value=>{access=value},remove:async()=>{access=null;refresh=null},getRefresh:async()=>refresh,setRefresh:async value=>{refresh=value}}
  const api=createApiClient({baseURL:'http://test/api',storage,onUnauthorized:token=>session.expire(token),onSessionWarning:()=>{warnings++}})
  const session=new Session(api,storage,async()=>{})
  const ok=(config:InternalAxiosRequestConfig,data:unknown=user)=>({status:200,statusText:'OK',config,headers:new AxiosHeaders(),data})
  const fail=(config:InternalAxiosRequestConfig)=>{throw new AxiosError('Unauthorized',undefined,config,undefined,{status:401,statusText:'Error',config,headers:new AxiosHeaders(),data:{}})}
  return {api,session,storage,ok,fail,get warnings(){return warnings}}
}

test('mobile concurrent 401s refresh once and replay with rotated credentials',async()=>{
  const app=setup();let rotations=0
  app.api.defaults.adapter=async config=>{
    if(config.url?.endsWith('/auth/refresh')){rotations++;await new Promise(resolve=>setTimeout(resolve,10));return app.ok(config,{access_token:'new',refresh_token:'sid.refresh-2'})}
    if(config.headers.get('Authorization')==='Bearer old')return app.fail(config)
    return app.ok(config)
  }
  await Promise.all([app.api.get('/library/documents'),app.api.get('/library/stats')])
  assert.equal(rotations,1)
  assert.equal(await app.storage.getRefresh?.(),'sid.refresh-2')
})

test('mobile silently refreshes before expiry and warns on connection failure',async()=>{
  const app=setup(`a.${btoa(JSON.stringify({exp:Date.now()/1000+30}))}.b`)
  app.api.defaults.adapter=async()=>{throw new AxiosError('Network Error','ERR_NETWORK')}
  await app.api.maintainSession()
  assert.equal(app.warnings,1)
  assert.equal(await app.storage.getRefresh?.(),'sid.refresh-1')
})

test('expired authenticated mobile session preserves user and mounted route for reauthentication',async()=>{
  const app=setup()
  app.api.defaults.adapter=async config=>app.ok(config)
  await app.session.restore()
  app.api.defaults.adapter=async config=>app.fail(config)
  await assert.rejects(app.api.get('/library/documents'))
  assert.equal(app.session.getSnapshot().status,'authenticated')
  assert.equal(app.session.getSnapshot().user?.id,1)
  assert.equal(app.session.getSnapshot().expired,true)
  assert.equal(await app.storage.get(),null)
})

test('mobile delayed refresh never overwrites or replays as a different login',async()=>{
  const app=setup();let writes=0
  app.api.defaults.adapter=async config=>{
    if(config.url?.endsWith('/refresh')){
      await app.storage.set('other');await app.storage.setRefresh?.('other-session.refresh')
      return app.ok(config,{access_token:'late',refresh_token:'sid.late'})
    }
    writes++;return app.fail(config)
  }
  await assert.rejects(app.api.put('/library/documents/2',{title:'draft'}))
  assert.equal(writes,1)
  assert.equal(await app.storage.get(),'other')
})

test('mobile login stores the refresh credential without changing the access-token contract',async()=>{
  const app=setup()
  app.api.defaults.adapter=async config=>app.ok(config,config.url==='/auth/login'?{access_token:'new',refresh_token:'new-session.refresh'}:user)
  await app.session.login(user.email,'password')
  assert.equal(await app.storage.get(),'new')
  assert.equal(await app.storage.getRefresh?.(),'new-session.refresh')
  assert.equal(app.session.getSnapshot().status,'authenticated')
})
