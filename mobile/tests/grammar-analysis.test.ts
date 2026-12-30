import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import React from 'react'
import{act,create,type ReactTestRenderer}from'react-test-renderer'
import ts from 'typescript'
import{resources}from'../src/i18n/resources'
import{createInstance}from'i18next'
const require=createRequire(import.meta.url)
function load<T>(path:string,mocks:Record<string,unknown>):T{const module={exports:{}as unknown};const code=ts.transpileModule(readFileSync(new URL(path,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;new Function('require','module','exports',code)((name:string)=>name in mocks?mocks[name]:require(name),module,module.exports);return module.exports as T}

test('native analysis API keeps old calls and adds bounded progressive stages and reports',async()=>{
 const calls:unknown[][]=[];const{grammarAPI}=load<{grammarAPI:{analyze:(text:string,language:string,stage?:string,signal?:AbortSignal)=>Promise<unknown>;report:(text:string,translation:string)=>Promise<unknown>}}>('../src/api/phase2.ts',{'./phase2Types':{},'./services':{api:{post:async(...args:unknown[])=>{calls.push(args);return{data:{}}}}}})
 await grammarAPI.analyze('水。','vi');assert.equal((calls[0][1]as{stage:string}).stage,'full')
 const signal=new AbortController().signal;await grammarAPI.analyze('水。','en','rules',signal)
 assert.deepEqual(calls[1],['/analysis/grammar',{text:'水。',response_language:'en',stage:'rules'},{signal,timeout:15000}])
 await grammarAPI.report('水。','Wrong.');assert.deepEqual(calls[2],['/analysis/grammar/report',{text:'水。',translation:'Wrong.'}])
})

test('native evidence, warnings and feedback use shared vi/en labels',async()=>{
 Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true})
 for(const language of ['vi','en']){
  const i18n=createInstance();await i18n.init({resources,lng:language,defaultNS:'common'})
  const reports:unknown[][]=[]
  const {AnalysisEvidence}=load<{AnalysisEvidence:React.ComponentType<{analysis:unknown;text:string}>}>('../src/components/grammar/AnalysisEvidence.tsx',{'react-i18next':{useTranslation:()=>({t:(key:string,options={})=>{assert.ok(i18n.exists(key),key);return i18n.t(key,options)}})},'../ui':{AppText:'Text',Button:'Button',Card:'Card',Muted:'Text'},'../../api/phase2':{grammarAPI:{report:async(...args:unknown[])=>{reports.push(args)}}}})
  const analysis={ai_status:'complete',sentence_meaning:'Water.',translation_check:{confidence:'low',issues:['dictionary_mismatch']},difficulty_details:{formula:'x',token_count:1,length_bonus:.01,unknown_tokens:0,factors:[{factor:'vocabulary',rank:1,evidence:[{term:'水',level:'N5'}]}]}}
  let renderer:ReactTestRenderer|undefined
  try{
   await act(async()=>{renderer=create(React.createElement(AnalysisEvidence,{analysis,text:'水。'}))})
   const button=(key:string)=>renderer!.root.find(n=>String(n.type)==='Button'&&n.props.title===i18n.t(key))
   await act(async()=>button('grammarAudit.why').props.onPress());assert.ok(JSON.stringify(renderer!.toJSON()).includes('水 (N5)'))
   await act(async()=>button('grammarAudit.report').props.onPress());assert.deepEqual(reports,[['水。','Water.']]);assert.equal(button('grammarAudit.reported').props.disabled,true)
  }finally{await act(async()=>renderer?.unmount())}
 }
})
