import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import {act,create,type ReactTestRenderer} from 'react-test-renderer'
import {QueryClient,QueryClientProvider} from 'react-query'
import {createInstance} from 'i18next'
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'
import ts from 'typescript'
import {resources} from '../src/i18n/resources'
import type {KanjiStudyReview} from '../src/api/kanjiStudy'
const require=createRequire(import.meta.url)
Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true})

test('native detail saves a confirmed review, restores it after remount and isolates another account',async()=>{
 const i18n=createInstance();await i18n.init({resources,lng:'vi',defaultNS:'common'})
 let account=1,fail=false
 const saved=new Map<number,KanjiStudyReview[]>()
 const data={kanji:'倒',jlpt:'N3',meaning_vi:'đổ, ngã',onyomi:['トウ'],kunyomi:['たおれる'],examples:[]}
 const mocks:Record<string,unknown>={
  'react-native':{FlatList:({ListHeaderComponent}:{ListHeaderComponent:React.ReactNode})=>React.createElement('List',null,ListHeaderComponent),View:'View'},
  'expo-router':{router:{push(){}},useLocalSearchParams:()=>({character:'倒'})},
  'react-i18next':{useTranslation:(ns:string)=>({i18n,t:(key:string,options={})=>i18n.t(key,{ns,...options})})},
  'react-native-safe-area-context':{useSafeAreaInsets:()=>({bottom:0})},'../api/phase3':{kanjiAPI:{detail:async()=>data}},
  '../components/SkeletonList':{SkeletonList:'Skeleton'},'../components/ui':{...Object.fromEntries(['AppText','Button','Card','ErrorNotice','Muted','Title'].map(n=>[n,n])),styles:{screen:{}}},
  '../theme/ThemeProvider':{useTheme:()=>({colors:{}})},'../utils/getErrorMessage':{getErrorMessage:()=>''},'../auth/AuthProvider':{useAuth:()=>({user:{id:account}})},
  '../api/kanjiStudy':{kanjiStudyAPI:{get:async()=>({items:saved.get(account)||[],total:(saved.get(account)||[]).length}),review:async(character:string)=>{
   if(fail)throw Error('offline')
   const row:KanjiStudyReview={character,level:'N3',method:'review',reviewed_at:'2026-12-06T00:00:00Z'}
   saved.set(account,[row]);return row
  }}},
 }
 const code=ts.transpileModule(readFileSync(new URL('../src/screens/KanjiDetailScreen.tsx',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText
 const module={exports:{} as typeof import('../src/screens/KanjiDetailScreen')};new Function('require','module','exports',code)((name:string)=>name in mocks?mocks[name]:require(name),module,module.exports)
 let renderer:ReactTestRenderer|undefined,client:QueryClient|undefined
 const pause=()=>new Promise<void>(r=>setTimeout(r,40))
 const mount=async()=>{client=new QueryClient({defaultOptions:{queries:{retry:false,cacheTime:0},mutations:{retry:false}}});await act(async()=>{renderer=create(React.createElement(QueryClientProvider,{client:client!},React.createElement(module.exports.KanjiDetailScreen)));await pause()});await act(pause)}
 const dispose=async()=>{if(renderer)await act(async()=>renderer!.unmount());client?.clear();renderer=undefined}
 const button=()=>renderer!.root.find(n=>String(n.type)==='Button'&&[i18n.t('kanjiStudy.markReviewed'),i18n.t('kanjiStudy.reviewedBadge'),i18n.t('kanjiStudy.saving')].includes(n.props.title))
 try{
  await mount();assert.equal(saved.size,0)
  fail=true;await act(async()=>{button().props.onPress();await pause()});assert.equal(saved.size,0)
  assert.equal(renderer!.root.find(n=>String(n.type)==='ErrorNotice').props.message,i18n.t('kanjiStudy.saveError'))
  fail=false;await act(async()=>{renderer!.root.find(n=>String(n.type)==='ErrorNotice').props.retry();await pause()});await act(pause)
  assert.equal(button().props.title,i18n.t('kanjiStudy.reviewedBadge'));assert.equal(button().props.disabled,true)
  await dispose();await mount();assert.equal(button().props.title,i18n.t('kanjiStudy.reviewedBadge'))
  await dispose();account=2;await mount();assert.equal(button().props.title,i18n.t('kanjiStudy.markReviewed'));assert.equal(button().props.disabled,false)
 }finally{await dispose()}
})
