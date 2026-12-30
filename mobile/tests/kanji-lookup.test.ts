import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import {act,create,type ReactTestRenderer} from 'react-test-renderer'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import ts from 'typescript'
const require=createRequire(import.meta.url)
function load<T>(path:string,mocks:Record<string,unknown>):T{const source=readFileSync(new URL(path,import.meta.url),'utf8');const module={exports:{} as unknown};const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;new Function('require','module','exports',code)((key:string)=>key in mocks?mocks[key]:require(key),module,module.exports);return module.exports as T}

test('native unknown lookup combines reading, bounded stroke count and visible component without kanji input',async()=>{
 Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true})
 const {KanjiLookupFilters}=load<{KanjiLookupFilters:React.ComponentType<{value:Record<string,unknown>;onChange:(value:Record<string,unknown>)=>void}>}>('../src/components/KanjiLookupFilters.tsx',{
  'react-native':{View:'View',ScrollView:'ScrollView'},'react-query':{useQuery:()=>({data:{components:[{value:'氵',count:12}]}})},
  'react-i18next':{useTranslation:()=>({t:(key:string)=>key})},'./KeyboardLayout':{KeyboardInput:'Input'},
  './ui':{AppText:'Text',Button:'Button',Muted:'Text',styles:{row:{},field:{}}},'../theme/ThemeProvider':{useTheme:()=>({colors:{}})},'../api/phase3':{kanjiAPI:{filters:()=>{}}},
 })
 let value:Record<string,unknown>={search_mode:'meaning'}
 function Host(){const [state,setState]=React.useState(value);value=state;return React.createElement(KanjiLookupFilters,{value:state,onChange:setState})}
 let renderer:ReactTestRenderer|undefined
 try{
  await act(async()=>{renderer=create(React.createElement(Host))})
  const button=(title:string)=>renderer!.root.find(node=>String(node.type)==='Button'&&node.props.title===title)
  await act(async()=>button('kanjiSearch.reading').props.onPress());assert.equal(value.search_mode,'reading')
  await act(async()=>renderer!.root.find(node=>String(node.type)==='Input').props.onChangeText('99'));assert.equal(value.stroke_count,50)
  await act(async()=>button('氵 · 12').props.onPress());assert.equal(value.component,'氵');assert.equal(value.search_mode,'reading');assert.equal(value.stroke_count,50)
  await act(async()=>renderer!.root.find(node=>String(node.type)==='Input').props.onChangeText(''));assert.equal(value.stroke_count,undefined)
  await act(async()=>button('氵 · 12').props.onPress());assert.equal(value.component,undefined)
 }finally{await act(async()=>renderer?.unmount())}
})

test('native list and writing APIs retain legacy signatures and forward optional lookup filters',async()=>{
 const calls:unknown[][]=[];const api={get:async(...args:unknown[])=>{calls.push(args);return{data:{items:[]}}},post:async(...args:unknown[])=>{calls.push(args);return{data:{predictions:[]}}}}
 const {kanjiAPI}=load<{kanjiAPI:{list:(...args:unknown[])=>Promise<unknown>}}>('../src/api/phase3.ts',{'./services':{api},'./shop':{shopAPI:{}}})
 await kanjiAPI.list('N5','みず',0,24,{search_mode:'reading',stroke_count:4,component:'氵'})
 assert.deepEqual(calls.at(-1),['/kanji/list',{params:{jlpt:'N5',search:'みず',offset:0,limit:24,search_mode:'reading',stroke_count:4,component:'氵'}}])
 await kanjiAPI.list('N4');const config=calls.at(-1)![1] as {params:Record<string,unknown>};assert.equal(config.params.jlpt,'N4');assert.equal(config.params.search_mode,undefined)
 const {writingAPI}=load<{writingAPI:{recognize:(payload:unknown,signal:AbortSignal)=>Promise<unknown>}}>('../src/api/kanjiWriting.ts',{'./services':{api}}),signal=new AbortController().signal
 const legacy={image_data:'old',target_kanji:'水',strokes:[]};await writingAPI.recognize(legacy,signal);assert.deepEqual(calls.at(-1)![1],legacy)
 const lookup={image_data:'new',lookup_mode:true,expected_strokes:4,jlpt_level:'N5',strokes:[]};await writingAPI.recognize(lookup,signal);assert.deepEqual(calls.at(-1),['/kanji/recognize',lookup,{signal,timeout:20000}]);assert.equal((calls.at(-1)![1] as Record<string,unknown>).target_kanji,undefined)
})
