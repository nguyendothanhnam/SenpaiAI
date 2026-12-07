import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import {act,create,type ReactTestRenderer} from 'react-test-renderer'
import ts from 'typescript'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {createInstance} from 'i18next'
import {resources} from '../src/i18n/resources'

const require=createRequire(import.meta.url)
function load<T>(path:string,mocks:Record<string,unknown>):T{
 const code=ts.transpileModule(readFileSync(new URL(path,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText
 const module={exports:{}};new Function('require','module','exports',code)((name:string)=>name in mocks?mocks[name]:require(name),module,module.exports);return module.exports as T
}
Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true})

test('native listening choices wait for usable audio and lock again after media failure',async()=>{
 const i18n=createInstance();await i18n.init({resources,lng:'vi',defaultNS:'common'})
 const {QuestionCard}=load<typeof import('../src/components/questions/QuestionCard')>('../src/components/questions/QuestionCard.tsx',{
  '../KeyboardLayout':{KeyboardInput:'Input'},'react-native':{View:'View'},
  'react-i18next':{useTranslation:(ns:string)=>({t:(key:string,options={})=>i18n.t(key,{ns,...options}),i18n})},
  '../../features/daily/logic':{elapsedAnswerTime:()=>100,toggleToken:()=>[]},'../../theme/ThemeProvider':{useTheme:()=>({colors:{primary:'orange'}})},
  '../ui':{...Object.fromEntries(['AppText','Badge','Button','Card','Muted','Title'].map(key=>[key,key])),styles:{row:{}}},
  '../placement/PlacementAudio':{PlacementAudio:'Audio'},'./AnswerExplanation':{AnswerExplanation:'Explanation'},'../KanjiLookup':{KanjiText:({text}:{text:string})=>text},
 })
 let renderer:ReactTestRenderer|undefined,answered=0
 try{
  await act(async()=>{renderer=create(React.createElement(QuestionCard,{item:{id:477,position:1,item_type:'listening',question_type:'listening_sentence',answered:false,payload:{audio_lesson_id:15,options:['A','B']}},index:0,total:10,busy:false,audioPath:'/daily/items/477/audio',onAnswer:()=>answered++,onNext:()=>undefined}))})
  const buttons=()=>renderer!.root.findAll(n=>String(n.type)==='Button')
  const audio=()=>renderer!.root.find(n=>String(n.type)==='Audio')
  assert.ok(buttons().every(n=>n.props.disabled));assert.equal(audio().props.audioPath,'/daily/items/477/audio')
  await act(async()=>audio().props.onReady(true));assert.ok(buttons().every(n=>!n.props.disabled))
  await act(async()=>buttons()[0].props.onPress());assert.equal(answered,1)
  await act(async()=>audio().props.onReady(false));assert.ok(buttons().every(n=>n.props.disabled))
 }finally{if(renderer)await act(async()=>renderer!.unmount())}
})

test('native library keeps exactly four filter controls and preserves level/type in My documents',async()=>{
 const i18n=createInstance();await i18n.init({resources,lng:'vi',defaultNS:'common'})
 let lastFilters:Record<string,unknown>={}
 const document={id:1,title:'Owned notes',scope:'personal',is_mine:true,can_edit:true,can_delete:true}
 const {LibraryScreen}=load<typeof import('../src/screens/LibraryScreen')>('../src/screens/LibraryScreen.tsx',{
  '../components/KeyboardLayout':{KeyboardLayout:'Layout',KeyboardFlatList:({ListHeaderComponent,renderItem,data}:{ListHeaderComponent:React.ReactNode;renderItem:(value:{item:unknown})=>React.ReactNode;data:unknown[]})=>React.createElement('List',null,ListHeaderComponent,...data.map(item=>renderItem({item})))},
  'react-native':{View:'View',RefreshControl:'RefreshControl',Alert:{alert:()=>undefined}},'expo-router':{router:{push:()=>undefined}},
  'react-query':{useInfiniteQuery:(key:unknown[])=>{lastFilters=key[3] as Record<string,unknown>;return{data:{pages:[{items:[document]}]},refetch:()=>undefined}},useQuery:(key:unknown[])=>({data:key[2]==='categories'?{document_types:['grammar'],jlpt_levels:['N3']}:{total_documents:1,vector_chunks:0},refetch:()=>undefined})},
  'react-i18next':{useTranslation:(ns:string)=>({t:(key:string,options={})=>i18n.t(key,{ns,...options}),i18n})},
  '../api/services':{libraryAPI:{}},'../auth/AuthProvider':{useAuth:()=>({user:{id:1}})},'../i18n/LanguageProvider':{useLanguage:()=>({language:'vi'})},'../theme/ThemeProvider':{useTheme:()=>({colors:{}})},
  '../features/library/logic':{DOCUMENT_TYPES:['grammar'],JLPT_LEVELS:['N5','N4','N3','N2','N1'],nextPageOffset:()=>undefined,uniqueDocuments:()=>[document]},'../utils/getErrorMessage':{getErrorMessage:()=>''},
  '../components/ui':{...Object.fromEntries(['AppText','Badge','Button','Card','ErrorNotice','Muted','Title'].map(key=>[key,key])),styles:{row:{}}},
  '../components/ChoiceSheet':{ChoiceSheet:'Sheet'},'../components/library/DocumentCard':{DocumentCard:'DocumentCard'},'../components/SkeletonList':{SkeletonList:'Skeleton'},
 })
 let renderer:ReactTestRenderer|undefined
 try{
  await act(async()=>{renderer=create(React.createElement(LibraryScreen))})
  const tap=async(title:string)=>act(async()=>renderer!.root.find(n=>String(n.type)==='Button'&&n.props.title===title).props.onPress())
  const choose=async(value:string)=>act(async()=>renderer!.root.find(n=>String(n.type)==='Sheet').props.onSelect(value))
  await tap(i18n.t('library.allLevels'));await choose('N3')
  await tap(i18n.t('library.allTypes'));await choose('grammar')
  await tap(i18n.t('library.scope.all'));await choose('mine')
  assert.equal(lastFilters.jlpt_level,'N3');assert.equal(lastFilters.document_type,'grammar');assert.equal(lastFilters.scope,'mine');assert.equal(lastFilters.query,'')
  assert.equal(renderer!.root.findAll(n=>String(n.type)==='Input').length,0)
  assert.equal(renderer!.root.findAll(n=>String(n.type)==='DocumentCard').length,1)
  const filterTitles=['N3',i18n.t('library.sortOptions.newest'),i18n.t('library.documentTypes.grammar'),i18n.t('library.scope.mine')]
  assert.equal(renderer!.root.findAll(n=>String(n.type)==='Button'&&filterTitles.includes(n.props.title)).length,4)
 }finally{if(renderer)await act(async()=>renderer!.unmount())}
})
