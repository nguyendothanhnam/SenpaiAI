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
Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true})
function load<T>(path:string,mocks:Record<string,unknown>):T{
 const code=ts.transpileModule(readFileSync(new URL(path,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText
 const module={exports:{}};new Function('require','module','exports',code)((name:string)=>name in mocks?mocks[name]:require(name),module,module.exports);return module.exports as T
}

test('native grammar pagination is fixed at 20 despite stored sizes and remembers page per account',async()=>{
 const storage=new Map([['grammar-patterns-page:1',JSON.stringify({page:3,size:10})]])
 const {useRememberedPage}=load<typeof import('../src/features/phase2/useRememberedPage')>('../src/features/phase2/useRememberedPage.ts',{
  react:React,'@react-native-async-storage/async-storage':{getItem:async(key:string)=>storage.get(key)||null,setItem:async(key:string,value:string)=>{storage.set(key,value)}},
 })
 let value:ReturnType<typeof useRememberedPage>|undefined,renderer:ReactTestRenderer|undefined
 function Probe({id}:{id:number}){value=useRememberedPage(id);return null}
 try{
  await act(async()=>{renderer=create(React.createElement(Probe,{id:1}))})
  assert.equal(value!.size,20);assert.equal(value!.page,3)
  await act(async()=>{value!.setPage(2)})
  assert.deepEqual(JSON.parse(storage.get('grammar-patterns-page:1')!),{version:3,page:2})
  await act(async()=>renderer!.update(React.createElement(Probe,{id:2})))
  assert.equal(value!.size,20);assert.equal(value!.page,1)
  await act(async()=>renderer!.update(React.createElement(Probe,{id:1})))
  assert.equal(value!.size,20);assert.equal(value!.page,2)
 }finally{if(renderer)await act(async()=>renderer!.unmount())}
})

test('native lesson requests the selected content language and changes query cache when language changes',async()=>{
 const i18n=createInstance();await i18n.init({resources,lng:'vi',defaultNS:'common'})
 const requests:{language:string}[]=[],keys:unknown[][]=[]
 const {GrammarLessonScreen}=load<typeof import('../src/screens/GrammarLessonScreen')>('../src/screens/GrammarLessonScreen.tsx',{
  'expo-router':{useLocalSearchParams:()=>({id:'7'})},'react-query':{useQuery:(key:unknown[],fn:()=>Promise<unknown>)=>{keys.push(key);void fn();return{data:{title:'ことだ',pattern:'ことだ',formation:'',meaning:'Nên ôn tập.',usage_notes:'',jlpt_level:'N5',examples:[{ja:'復習することだ。',vi:'Nên ôn tập.',en:'You should review.'}],common_errors:[],comparisons:[]}}}},
  'react-i18next':{useTranslation:()=>({i18n,t:(key:string)=>i18n.t(key)})},'../api/services':{api:{get:async(_url:string,config:{params:{language:string}})=>{requests.push(config.params);return{data:{}}}}},
  '../components/ui':Object.fromEntries(['AppText','Card','ErrorNotice','Muted','Screen','Title'].map(key=>[key,key])),
  '../components/SkeletonList':{SkeletonList:'Skeleton'},'../utils/getErrorMessage':{getErrorMessage:()=>''},
 })
 let renderer:ReactTestRenderer|undefined
 try{
  await act(async()=>{renderer=create(React.createElement(GrammarLessonScreen))})
  assert.match(JSON.stringify(renderer!.toJSON()),/Nên ôn tập/);assert.doesNotMatch(JSON.stringify(renderer!.toJSON()),/You should review/)
  await act(async()=>{await i18n.changeLanguage('en');renderer!.update(React.createElement(GrammarLessonScreen))})
  assert.match(JSON.stringify(renderer!.toJSON()),/You should review/)
  assert.deepEqual(requests.map(r=>r.language),['vi','en']);assert.notDeepEqual(keys[0],keys[1])
 }finally{if(renderer)await act(async()=>renderer!.unmount())}
})
