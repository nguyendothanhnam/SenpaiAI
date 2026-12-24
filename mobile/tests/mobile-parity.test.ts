import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { createInstance } from 'i18next'
import { resources } from '../src/i18n/resources'
import * as appDates from '../src/utils/date'
import { aiPolicyNotice } from '../../shared-games/ai-plans'
const require=createRequire(import.meta.url)
test('listening submits selected IDs with revision, hides transcripts and renders the server score in vi/en',async()=>{
 Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true})
 const i18n=createInstance();await i18n.init({resources,lng:'vi',defaultNS:'mobile'})
 const calls:unknown[][]=[]
 const mocks:Record<string,unknown>={
 'react-native':{Linking:{}},'expo-router':{useLocalSearchParams:()=>({id:'7'})},
 'react-query':{useQuery:(key:unknown[])=>({data:key[0]==='listening-lesson'?{id:7,title:'練習',source:'seed',jlpt_level:'N2',segments:[{ja:'secret',start_ms:0,end_ms:1000}]}:key[0]==='listening-exercises'?{revision:'server-v2',questions:[{id:'q',mode:'comprehension',segment_index:0,options:[{id:'a',text:'選択A'},{id:'b',text:'選択B'}]}]}:[],refetch:async()=>({})}),useMutation:(fn:()=>Promise<unknown>,options:{onSuccess?:(v:unknown)=>void;onSettled?:()=>void})=>({mutate:()=>void fn().then(options.onSuccess).finally(options.onSettled),reset(){}}),useQueryClient:()=>({invalidateQueries:async()=>undefined})},
 'react-i18next':{useTranslation:()=>({t:(key:string,opts={})=>i18n.t(key,opts),i18n})},
 '../api/listening':{listeningAPI:{submit:async(...args:unknown[])=>{calls.push(args);return {score:50,results:[{question_id:'q',expected:'正解'}]}}}},'../auth/AuthProvider':{useAuth:()=>({user:{id:3}})},
 '../components/placement/PlacementAudio':{PlacementAudio:'Audio'},'../components/KeyboardLayout':{KeyboardInput:'Input'},
 '../components/SelectionBar':{SegmentedTabs:'Tabs'},
 '../components/ui':{...Object.fromEntries(['AppText','Button','Card','ErrorNotice','Loading','Muted','Screen','Title'].map(k=>[k,k])),styles:{field:{}}},'../utils/getErrorMessage':{getErrorMessage:()=>''}}
 const code=ts.transpileModule(readFileSync(new URL('../src/screens/ListeningLessonScreen.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText
 const module={exports:{} as {ListeningLessonScreen:React.ComponentType}}
 new Function('require','module','exports',code)((name:string)=>name in mocks?mocks[name]:require(name),module,module.exports)
 for(const language of ['vi','en']){
 await i18n.changeLanguage(language);let renderer:ReactTestRenderer
 await act(async()=>{renderer=create(React.createElement(module.exports.ListeningLessonScreen))})
 const buttons=()=>renderer!.root.findAll(node=>String(node.type)==='Button')
 const tabs=()=>renderer!.root.find(node=>String(node.type)==='Tabs')
 assert.deepEqual(tabs().props.options.map((option:{value:string})=>option.value),['transcript','comprehension','dictation','cloze'])
 assert.equal(renderer!.root.find(node=>String(node.type)==='Audio').props.compact,true)
 assert.equal(buttons().find(b=>b.props.title===i18n.t('parity.submit'))?.props.disabled,true)
 await act(async()=>buttons().find(b=>b.props.title==='選択B')!.props.onPress())
 await act(async()=>tabs().props.onSelect('transcript'))
 assert.match(JSON.stringify(renderer!.toJSON()),/secret/)
 await act(async()=>tabs().props.onSelect('transcript'))
 assert.equal(tabs().props.value,'comprehension')
 await act(async()=>buttons().find(b=>b.props.title===i18n.t('parity.submit'))!.props.onPress())
 assert.equal(calls.at(-1)?.[0],7);assert.equal(calls.at(-1)?.[2],'server-v2');assert.deepEqual(calls.at(-1)?.[3],{q:'b'})
 assert.ok(renderer!.root.findAll(node=>String(node.type)==='Title').some(node=>node.children.join('')==='50%'));assert.doesNotMatch(JSON.stringify(renderer!.toJSON()),/secret/)
 await act(async()=>renderer!.unmount())
 }
})

test('learning actions map to native screens and reject interview/external links',async()=>{
 const {nativeLearningRoute}=await import('../src/features/learning/routes')
 assert.equal(nativeLearningRoute('/listening?level=N1'),'/listening')
 assert.equal(nativeLearningRoute('/grammar/practice'),'/grammar')
 assert.equal(nativeLearningRoute('/interview'),null)
 assert.equal(nativeLearningRoute('//example.com'),null)
 assert.equal(nativeLearningRoute('https://example.com'),null)
})

test('learning overview groups seven server-local daily statuses and keeps five skill filters', async () => {
 Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true})
 const i18n=createInstance();await i18n.init({resources,lng:'en',defaultNS:'common'})
 const skillNames=['vocab','grammar','kanji','listening','conversation']
 const data={
  as_of:'2026-12-19T18:00:00Z',weekly_goal:{study_days:4,lessons:10,completed_days:1,completed_lessons:2},
  roadmap:{levels:[]},coverage:{partial:false},actions:[],has_activity:true,trend:[],
  skills:Object.fromEntries(skillNames.map(skill=>[skill,{score:null,samples:0,sample_days:0}])),
 }
 const mocks:Record<string,unknown>={
  'react-native':{View:'View',StyleSheet:{create:(styles:unknown)=>styles,hairlineWidth:1}},
  'expo-router':{router:{}},'../features/learning/routes':{nativeLearningRoute:()=>undefined},
  'react-query':{
   useQuery:(key:string[])=>({data:key[0]==='daily-history'?[{date:'2026-12-20',correct_count:3,total_items:4}]:key[2]==='overview'?data:undefined}),
   useMutation:()=>({}),useQueryClient:()=>({}),
  },
  'react-i18next':{useTranslation:()=>({i18n,t:i18n.t.bind(i18n)})},
  '../api/learning':{learningAPI:{}},'../api/services':{dailyAPI:{}},'../auth/AuthProvider':{useAuth:()=>({user:{id:1}})},
  '../theme/ThemeProvider':{useTheme:()=>({colors:{}})},'../utils/date':appDates,'../utils/getErrorMessage':{getErrorMessage:()=>''},
  '../components/InfoBottomSheet':{InfoBottomSheet:'Info'},'../components/SelectionBar':{SegmentedTabs:'Tabs',HorizontalFilterChips:'Chips'},
  '../components/KeyboardLayout':{KeyboardInput:'Input'},
  '../components/ui':{...Object.fromEntries(['AppText','Button','Card','ErrorNotice','Loading','Muted','Progress','Screen','Title'].map(key=>[key,key])),styles:{row:{},field:{}}},
 }
 const code=ts.transpileModule(readFileSync(new URL('../src/screens/LearningScreen.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText
 const module={exports:{} as typeof import('../src/screens/LearningScreen')}
 new Function('require','module','exports',code)((name:string)=>name in mocks?mocks[name]:require(name),module,module.exports)
 let renderer:ReactTestRenderer|undefined
 try{
  await act(async()=>{renderer=create(React.createElement(module.exports.LearningScreen))})
  const root=renderer!.root
  const tabs=root.find(node=>String(node.type)==='Tabs')
  assert.deepEqual(tabs.props.options.map((option:{value:string})=>option.value),['overview','roadmap','skills','reports'])
  const activity=root.findAll(node=>String(node.type)==='Card').find(card=>card.findAll(node=>node.props.children==='Activity in the last 7 days').length)
  assert.ok(activity)
  const rows=activity.findAll(node=>String(node.type)==='View'&&node.props.accessible)
  assert.equal(rows.length,7)
  assert.match(rows[0].props.accessibilityLabel,/3\/4 correct/)
  assert.match(rows[6].props.accessibilityLabel,/Task not completed/)
  await act(async()=>tabs.props.onSelect('skills'))
  assert.deepEqual(root.find(node=>String(node.type)==='Chips').props.options.map((option:{value:string})=>option.value),skillNames)
 }finally{if(renderer)await act(async()=>renderer!.unmount())}
})

test('compact listening player replays from the segment start, tracks segment progress and reloads', async () => {
 Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true})
 const i18n=createInstance();await i18n.init({resources,lng:'vi',defaultNS:'mobile'})
 const status={isLoaded:true,duration:12,currentTime:3,playing:false}
 const seeks:number[]=[]
 let downloads=0,plays=0,pauses=0
 const player={seekTo:async(seconds:number)=>{seeks.push(seconds)},play:()=>{plays++},pause:()=>{pauses++}}
 const mocks:Record<string,unknown>={
  'react-native':{View:'View',StyleSheet:{create:(value:unknown)=>value},AppState:{addEventListener:()=>({remove(){}})}},
  'expo-audio':{useAudioPlayer:()=>player,useAudioPlayerStatus:()=>status,setAudioModeAsync:async()=>undefined},
  'expo-file-system/legacy':{cacheDirectory:'cache/',createDownloadResumable:()=>({
   downloadAsync:async()=>{downloads++;return{status:200}},cancelAsync:async()=>undefined,
  }),deleteAsync:async()=>undefined},
  'react-i18next':{useTranslation:(ns:string)=>({t:(key:string)=>i18n.t(key,{ns}),i18n})},
  '../../api/services':{api:{get:async()=>undefined},session:{getSnapshot:()=>({user:{id:1}})}},
  '../../storage/secureToken':{secureToken:{get:async()=> 'session'}},'../../config/env':{apiConfiguration:{url:'https://example.com'}},
  '../../features/placement/model':{},'../../theme/ThemeProvider':{useTheme:()=>({colors:{}})},
  '../ui':Object.fromEntries(['AppText','Button','ErrorNotice','IconButton','Progress'].map(key=>[key,key])),
  '../../utils/getErrorMessage':{getErrorMessage:()=>''},
 }
 const code=ts.transpileModule(readFileSync(new URL('../src/components/placement/PlacementAudio.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText
 const module={exports:{} as typeof import('../src/components/placement/PlacementAudio')}
 new Function('require','module','exports',code)((name:string)=>name in mocks?mocks[name]:require(name),module,module.exports)
 const element=()=>React.createElement(module.exports.PlacementAudio,{compact:true,attemptId:1,audioPath:'/clip',disabled:false,
  question:{key:'q',skill:'listening',level:'N5',question_type:'mcq',prompt:'',start_ms:2000,end_ms:6000},
 })
 let renderer:ReactTestRenderer|undefined
 try{
  await act(async()=>{renderer=create(element())})
  const root=renderer!.root
  const button=(icon:string)=>root.find(node=>String(node.type)==='IconButton'&&node.props.icon===icon)
  assert.equal(root.find(node=>String(node.type)==='Progress').props.current,25)
  await act(async()=>button('play').props.onPress())
  assert.deepEqual(seeks,[2]);assert.equal(plays,1)
  status.playing=true;status.currentTime=6
  await act(async()=>renderer!.update(element()))
  assert.equal(root.find(node=>String(node.type)==='Progress').props.current,100)
  assert.equal(pauses,1)
  await act(async()=>button('reload-outline').props.onPress())
  assert.equal(downloads,2)
 }finally{if(renderer)await act(async()=>renderer!.unmount())}
})

test('voice requests permission only on record, prevents rapid duplicate starts and stops when backgrounded',async()=>{
 Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true})
 const i18n=createInstance();await i18n.init({resources,lng:'en',defaultNS:'mobile'})
 let granted=false,permissions=0,records=0,stops=0,onAppState:(value:string)=>void=()=>undefined
 const voiceErrors: Array<(error: unknown) => void> = []
 const recorder={isRecording:false,uri:null,prepareToRecordAsync:async()=>undefined,record:()=>{records++;recorder.isRecording=true},stop:async()=>{stops++;recorder.isRecording=false}}
 const mocks:Record<string,unknown>={
 'react-native':{AppState:{addEventListener:(_name:string,fn:(state:string)=>void)=>{onAppState=fn;return {remove(){}}}}},
 'expo-router':{router:{},useLocalSearchParams:()=>({id:'session-id'})},
 'react-query':{useQuery:()=>({data:{items:[]}}),useMutation:(_:unknown, options:{onError?:(error:unknown)=>void})=>{
   if(options.onError)voiceErrors.push(options.onError)
   return {}
 },useQueryClient:()=>({})},
 'expo-audio':{RecordingPresets:{HIGH_QUALITY:{}},requestRecordingPermissionsAsync:async()=>{permissions++;return {granted}},setAudioModeAsync:async()=>undefined,useAudioRecorder:()=>recorder,useAudioRecorderState:()=>({isRecording:false})},
 'expo-speech':{stop:async()=>undefined},'expo-file-system/legacy':{},
 '../../../shared-games/ai-plans':{aiPolicyNotice},
 'react-i18next':{useTranslation:()=>({t:(key:string,opts={})=>i18n.t(key,opts),i18n})},'../api/services':{api:{}},'../auth/AuthProvider':{useAuth:()=>({user:{id:3}})},
 '../components/KeyboardLayout':{KeyboardInput:'Input'},'../components/ui':{...Object.fromEntries(['AppText','Button','Card','ErrorNotice','Muted','Screen','Title'].map(k=>[k,k])),styles:{field:{}}},'../utils/getErrorMessage':{getErrorMessage:()=>i18n.t('parity.microphoneDenied')},
 }
 const code=ts.transpileModule(readFileSync(new URL('../src/screens/VoiceScreen.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText
 const module={exports:{} as {VoiceScreen:React.ComponentType}}
 new Function('require','module','exports',code)((name:string)=>name in mocks?mocks[name]:require(name),module,module.exports)
 let renderer:ReactTestRenderer
 await act(async()=>{renderer=create(React.createElement(module.exports.VoiceScreen))})
 assert.equal(permissions,0)
 const record=()=>renderer!.root.findAll(node=>String(node.type)==='Button').find(b=>b.props.title===i18n.t('parity.record'))!
 await act(async()=>record().props.onPress());assert.equal(records,0);assert.equal(permissions,1)
 granted=true
 await act(async()=>{record().props.onPress();record().props.onPress()})
 assert.equal(records,1)
 await act(async()=>onAppState('background'));assert.equal(stops,1)
 const quotaError={response:{data:{detail:{code:'ai_token_quota_exhausted'}}}}
 await act(async()=>voiceErrors.at(-1)!(quotaError))
 assert.equal(record().props.disabled,false)
 assert.deepEqual(aiPolicyNotice(quotaError.response),{code:'ai_token_quota_exhausted',fallback:false})
 assert.equal(aiPolicyNotice({data:{detail:{code:'unknown_provider_error'}}}),undefined)
 await act(async()=>renderer!.unmount())
})
