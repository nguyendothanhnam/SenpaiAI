import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
import ts from 'typescript'
import React from 'react'
import * as jsx from 'react/jsx-runtime'
import {renderToStaticMarkup} from 'react-dom/server'
import {createInstance} from 'i18next'

for(const language of ['vi','en'])test(`grammar suggestions show all loaded documents and translated states in ${language}`,()=>{
  const i18n=createInstance();i18n.init({lng:language,defaultNS:'common',initImmediate:false,resources:{[language]:{common:JSON.parse(readFileSync(new URL(`../src/i18n/locales/${language}/common.json`,import.meta.url),'utf8'))}}})
  let state={},options,key
  const modules={'react/jsx-runtime':jsx,'react-query':{useInfiniteQuery:(k,fn,o)=>{key=k;options=o;return state}},'react-i18next':{useTranslation:()=>({t:(k,o)=>{assert.ok(i18n.exists(k,o),k);return i18n.t(k,o)}})},'react-router-dom':{useNavigate:()=>()=>{}},'../../services/auth':{useAuth:()=>({user:{id:42}})},'../../services/api':{libraryAPI:{}}}
  const exports={};vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../src/components/library/GrammarLibrarySuggestions.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,require:k=>modules[k]})
  const render=()=>renderToStaticMarkup(React.createElement(exports.default,{text:'私は学生です。',patterns:['は'],language}))
  state={isLoading:true};assert.ok(render().includes(i18n.t('library.loadingDocument')))
  state={isError:true};assert.ok(render().includes(i18n.t('library.workspace.retry')))
  state={data:{pages:[{items:Array.from({length:31},(_,n)=>({id:n+1,title:`Matched grammar ${n}`,scope:n%2?'personal':'system'})),total:31}]}}
  const html=render();assert.equal((html.match(/Matched grammar/g)||[]).length,31);assert.ok(html.includes('h-64'));assert.ok(html.includes('overflow-y-auto'));assert.equal(key[1],42)
  assert.equal(options.getNextPageParam({offset:0,items:Array(24),total:31}),24)
  assert.equal(options.getNextPageParam({offset:24,items:Array(7),total:31}),undefined)
})
