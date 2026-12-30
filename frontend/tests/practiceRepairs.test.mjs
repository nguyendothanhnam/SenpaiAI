import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import React from 'react'
import * as jsx from 'react/jsx-runtime'
import {renderToStaticMarkup} from 'react-dom/server'
import {createInstance} from 'i18next'
import ts from 'typescript'

function load(file,language='vi'){
 const data=JSON.parse(readFileSync(new URL(`../src/i18n/locales/${language}/common.json`,import.meta.url)))
 const i18n=createInstance();i18n.init({lng:language,resources:{[language]:{common:data}},defaultNS:'common',initImmediate:false})
 const modules={react:React,'react/jsx-runtime':jsx,'react-i18next':{useTranslation:()=>({t:(key,options)=>{assert.ok(i18n.exists(key),key);return i18n.t(key,options)}})}}
 const code=ts.transpileModule(readFileSync(new URL(file,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText
 const exports={};vm.runInNewContext(code,{exports,require:name=>{assert.ok(modules[name],name);return modules[name]}});return exports
}
for(const language of ['vi','en'])test(`setup accepts 1–50 and offers quick choices (${language})`,()=>{
 const Setup=load('../src/components/grammar/SessionSetup.tsx',language).default
 const props={level:'N5',patterns:[],jlptLevels:['N5'],count:50,questionTypes:['fill_blank'],mode:'bank'}
 const html=renderToStaticMarkup(React.createElement(Setup,props))
 assert.match(html,/type="number"/);assert.match(html,/min="1" max="50"/)
 assert.doesNotMatch(html,/<button[^>]* disabled=""/)
 const invalid=renderToStaticMarkup(React.createElement(Setup,{...props,count:51}))
 assert.match(invalid,/<button[^>]* disabled=""/)
})
test('shortfall, AI fallback and each rejected question render in both languages',()=>{
 for(const language of ['vi','en']){
  const Report=load('../src/components/grammar/PracticeReport.tsx',language).default
  const html=renderToStaticMarkup(React.createElement(Report,{selection:{requested:5,available:3,shortfall:2,reasons:['bank_exhausted','filtered_pool']},generation:{rejections:[{index:2,code:'missing_answer'},{index:4,code:'duplicate'}]},fallback:true}))
  assert.match(html,/3\/5/);assert.match(html,language==='vi'?/Câu 2: Thiếu đáp án/:/Question 2: Missing correct answer/)
  assert.match(html,language==='vi'?/Câu 4: Nội dung/:/Question 4: Content/)
 }
})
