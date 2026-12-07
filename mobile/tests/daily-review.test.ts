import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { createInstance } from 'i18next'
import { resources } from '../src/i18n/resources'
import type { DailyItem } from '../src/api/types'

const require = createRequire(import.meta.url)
test('Expo reviews saved daily answers without answer controls and supports previous/next/summary in vi/en', async () => {
 Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true})
 const i18n=createInstance();await i18n.init({resources,lng:'vi',defaultNS:'common'})
 const code=ts.transpileModule(readFileSync(new URL('../src/components/daily/DailyReview.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText
 const mocks:Record<string,unknown>={
  'react-native':{View:'View'},'react-i18next':{useTranslation:()=>({t:(key:string,options={})=>i18n.t(key,options),i18n})},
  '../ui':{...Object.fromEntries(['AppText','Button','Card','Muted','Title'].map(key=>[key,key])),styles:{row:{}}},
  '../KanjiLookup':{KanjiText:({text}:{text:string})=>text},'../questions/AnswerExplanation':{AnswerExplanation:'Explanation'},'../placement/PlacementAudio':{PlacementAudio:'Audio'},
 }
 const module={exports:{} as {DailyReview:typeof import('../src/components/daily/DailyReview').DailyReview}}
 new Function('require','module','exports',code)((name:string)=>name in mocks?mocks[name]:require(name),module,module.exports)
 let renderer:ReactTestRenderer|undefined,previous=0,next=0,closed=0
 const item:DailyItem={id:1,position:1,answered:true,item_type:'grammar',question_type:'reorder',payload:{level:'N3',prompt:'映画を見る。',tokens:['映画を','見る']},user_answer:['見る','映画を'],correct_answer:['映画を','見る'],is_correct:false,explanation:'見ることがあります。'}
 try {
  for(const language of ['vi','en']){
   await i18n.changeLanguage(language)
   const props={item,index:1,total:3,onPrevious:()=>previous++,onNext:()=>next++,onClose:()=>closed++}
   await act(async()=>{renderer=create(React.createElement(module.exports.DailyReview,props))})
   const text=JSON.stringify(renderer!.toJSON());assert.ok(text.includes('見る映画を')&&text.includes('映画を見る'))
   const buttons=()=>renderer!.root.findAll(node=>String(node.type)==='Button')
   assert.equal(buttons().length,2)
   await act(async()=>{buttons()[0].props.onPress();buttons()[1].props.onPress()})
   await act(async()=>renderer!.update(React.createElement(module.exports.DailyReview,{...props,index:2})))
   await act(async()=>buttons()[1].props.onPress())
   await act(async()=>renderer!.unmount());renderer=undefined
  }
  assert.equal(previous,2);assert.equal(next,2);assert.equal(closed,2)
 } finally {if(renderer)await act(async()=>renderer!.unmount())}
})
