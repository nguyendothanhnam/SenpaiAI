import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'
import React from 'react'
import * as jsx from 'react/jsx-runtime'
import * as icons from 'lucide-react'
import { createInstance } from 'i18next'
import { renderToStaticMarkup } from 'react-dom/server'

test('library labels and scope filters are localized; only personal API permissions show actions', () => {
  for (const language of ['vi','en']) {
    const i18n=createInstance()
    i18n.init({lng:language,defaultNS:'common',initImmediate:false,resources:{[language]:{common:JSON.parse(readFileSync(new URL(`../src/i18n/locales/${language}/common.json`,import.meta.url),'utf8'))}}})
    const base={content:'Notes',document_type:'grammar',tags:[],created_at:'2026-12-05T00:00:00Z'}
    const documents=[{...base,id:1,title:'System document',scope:'system',can_edit:false,can_delete:false},{...base,id:2,title:'My document',scope:'personal',is_mine:true,can_edit:true,can_delete:true},{...base,id:3,title:'Unknown document'}]
    let failed = false
    const motion=new Proxy({}, {get:(_,tag)=>({children,whileHover,initial,animate,exit,...props})=>React.createElement(tag,props,children)})
    const modules={react:React,'react/jsx-runtime':jsx,'react-dom':{createPortal:children=>children},'lucide-react':icons,'framer-motion':{motion,AnimatePresence:({children})=>children},'react-router-dom':{useNavigate:()=>()=>{}},'react-hot-toast':{default:{}},'../services/auth':{useAuth:()=>({user:{id:1}})},'../hooks/useLanguage':{useLanguage:()=>({language})},'../utils/helpers':{formatDate:()=>''},'../services/api':{},'../components/grammar/PracticeReport':{default:()=>null},'../components/library/DocumentFormModal':{default:()=>null},'../components/kanji/KanjiText':{KanjiText:({text})=>text},'react-i18next':{useTranslation:()=>({t:(key,options)=>{assert.ok(i18n.exists(key,options),key);return i18n.t(key,options)}})},'react-query':{useQueryClient:()=>({}),useMutation:()=>({}),useQuery:key=>{
      if(Array.isArray(key)&&key[0]==='libraryDocuments')return failed?{isError:true}:{data:{items:documents,total:documents.length}}
      return {data:undefined,isError:failed}
    }}}
    const exports={}
    const code=ts.transpileModule(readFileSync(new URL('../src/pages/Library.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText
    vm.runInNewContext(code,{exports,require:name=>{assert.ok(name in modules,name);return modules[name]}})
    const html=renderToStaticMarkup(React.createElement(exports.default))
    const filters=html.match(/<div data-library-filters="true"[\s\S]*?<\/div>/)?.[0]
    assert.ok(filters)
    assert.equal((filters.match(/<select/g)||[]).length,4)
    assert.ok(!/<input|<button/.test(filters),'Only four auto-applied select filters remain')
    const stats=html.match(/<div data-library-stats="true"[^>]*>(.*?)<\/div><\/div><\/div>/s)
    assert.ok(stats,'Statistics region is present')
    for(const name of ['totalDocuments','documentTypes','jlptLevels'])assert.ok(html.includes(i18n.t(`library.stats.${name}`)))
    assert.ok(!html.includes(i18n.t('library.stats.vectorChunks')),'Indexed-chunk statistic is removed')
    for(const name of ['totalDocuments','documentTypes','jlptLevels','vectorChunks'])assert.ok(!html.includes(i18n.t(`library.workspace.statsHelp.${name}`)),'Statistic descriptions are removed')
    const cards=html.match(/<article\b.*?<\/article>/gs)
    assert.equal(cards.length,3)
    assert.ok(cards[0].includes(i18n.t('library.badge.system')))
    assert.ok(cards[1].includes(i18n.t('library.badge.personal')))
    const action=key=>new RegExp(`>\\s*${i18n.t(key)}\\s*</button>`)
    assert.ok(!action('library.edit').test(cards[0]))
    assert.ok(!action('library.delete').test(cards[0]))
    assert.ok(action('library.edit').test(cards[1]))
    assert.ok(action('library.delete').test(cards[1]))
    assert.ok(!action('library.edit').test(cards[2]))
    for(const scope of ['all','mine','system'])assert.ok(html.includes(i18n.t(`library.scope.${scope}`)))
    failed=true
    const errorHtml=renderToStaticMarkup(React.createElement(exports.default))
    assert.ok(errorHtml.includes(i18n.t('library.documentsLoadError')))
    assert.ok(errorHtml.includes(i18n.t('library.statsError')))
    assert.ok(!errorHtml.includes(i18n.t('library.noDocuments')),'Failure is not an empty library')
    assert.ok(!errorHtml.includes(i18n.t('library.documentCount',{count:0})),'Failure does not claim zero documents')
    assert.ok(!errorHtml.includes('data-library-stats'),'Failed statistics are not shown as zero')
  }
})
