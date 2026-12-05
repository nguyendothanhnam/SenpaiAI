import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import axios from 'axios/dist/browser/axios.cjs'

export function setup(access = 'old', refresh = 'sid.refresh-1') {
  const values = new Map([['access_token', access], ['refresh_token', refresh]].filter(([,v]) => v))
  const events = []
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key,value) => values.set(key,value), removeItem: key => values.delete(key) }
  const location = { pathname:'/library', search:'?doc_id=2', hash:'#notes' }
  const globals = { localStorage:storage, sessionStorage:storage, window:{ location, dispatchEvent:event => events.push(event.type) }, Event, atob }
  const exports = {}
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../../src/services/sessionTransport.ts', import.meta.url),'utf8'), { compilerOptions:{ module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2020, esModuleInterop:true } }).outputText,
    { ...globals, exports, require:name => { assert.equal(name,'axios'); return axios } })
  const api = axios.create({ baseURL:'http://test/api' })
  const maintain = exports.installSessionTransport(api)
  const fail = (status, config) => { throw new axios.AxiosError('Request failed', undefined, config, undefined, { status, data:{detail:'denied'},headers:{},config }) }
  const ok = (config,data={ok:true}) => ({ status:200, statusText:'OK', config, headers:{}, data })
  return { api, maintain, values, storage, events, location, fail, ok }
}
