import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'
import React from 'react'
import * as jsx from 'react/jsx-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { createInstance } from 'i18next'
import ts from 'typescript'
import * as icons from 'lucide-react'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

function render(language, data, id, catalog) {
  const translations = JSON.parse(readFileSync(new URL(`../src/i18n/locales/${language}/common.json`, import.meta.url), 'utf8'))
  const i18n = createInstance(); i18n.init({lng:language, resources:{[language]:{common:translations}}, defaultNS:'common', initImmediate:false})
  const modules = {
    react:React, 'react/jsx-runtime':jsx, 'react-dom':{createPortal:child=>child}, 'lucide-react':icons,
    'react-router-dom':{Link:({to,children})=>React.createElement('a',{href:to},children),useParams:()=>({lessonId:id}),useNavigate:()=>()=>{}},
    'react-query':{useQuery:key=>key[0]==='grammarLesson'?{data}:key[0]==='grammarLessonNext'?{data:null}:{data:catalog || (data ? [data] : [])},useMutation:()=>({mutate(){}}),useQueryClient:()=>({invalidateQueries(){}})},
    'react-i18next':{useTranslation:()=>({i18n,t:(key, options)=>{assert.ok(i18n.exists(key),key);return i18n.t(key,options)}})},
    '../services/api':{api:{}}, '../services/auth':{useAuth:()=>({user:{id:1,current_jlpt_level:'N5'}})},
    '../../hooks/useDialogFocus':{useDialogFocus:()=>{}},
    '../../components/kanji/KanjiText':{KanjiText:({text})=>text},
    '../components/layout/GrammarTabs':{default:()=>null}, '../components/kanji/KanjiText':{KanjiText:({text})=>text},
  }
  function load(url) {
    const source=readFileSync(url,'utf8')
    const code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText
    const exports={};vm.runInNewContext(code,{exports,document:{body:{}},require:name=>{
      if(name.endsWith('.css'))return {}
      if(name in modules)return modules[name]
      if(name.endsWith('/KanjiText'))return {KanjiText:({text})=>text}
      assert.ok(name.startsWith('.'),name)
      const target=new URL(name,url)
      const path=['.tsx','.ts'].map(extension=>new URL(target.href+extension)).find(value=>existsSync(fileURLToPath(value)))
      assert.ok(path,name);return load(path)
    }})
    return exports
  }
  return renderToStaticMarkup(React.createElement(load(new URL('../src/pages/GrammarLessons.tsx',import.meta.url)).default))
}

test('empty lesson catalog has localized empty state',()=>{
  for(const lang of ['vi','en']) assert.match(render(lang,null,undefined),lang==='vi'?/Chưa có bài học/:/No lessons match/)
})

test('catalog always shows 20 lessons with no size selector or extra pagination row',()=>{
  const catalog=Array.from({length:47},(_,n)=>({id:n+1,grammar_rule_id:n+1,title:'ことだ',pattern:'ことだ',jlpt_level:'N5',status:'not_started',meaning:'Nên ôn tập mỗi ngày.'}))
  for(const lang of ['vi','en']){
    const html=render(lang,null,undefined,catalog)
    assert.equal((html.match(/class="grammar-card grammar-glass /g)||[]).length,20)
    assert.match(html,/class="grammar-cards is-grid"/)
    assert.doesNotMatch(html,/grammar-view|is-list/)
    const footer=html.slice(html.indexOf('<footer'))
    assert.doesNotMatch(footer,/<select|<label|role="status"|grammar-target-page/)
    assert.match(footer,/<nav/)
    assert.doesNotMatch(html,/grammarReview\./)
  }
})

test('page jump input occupies an ellipsis gap between numbered page buttons',()=>{
  const catalog=Array.from({length:139},(_,n)=>({id:n+1,grammar_rule_id:n+1,title:'ことだ',pattern:'ことだ',jlpt_level:'N5',status:'not_started',meaning:'Nên ôn tập.'}))
  for(const lang of ['vi','en']){
    const html=render(lang,null,undefined,catalog)
    const footer=html.slice(html.indexOf('<footer'),html.indexOf('</footer>'))
    assert.match(footer,/<form class="grammar-page-jump"><input[^>]*inputmode="numeric"/i)
    assert.match(html,/placeholder="…"/)
    assert.match(html,lang==='vi'?/Nhập trang từ 1 đến 7/:/Enter a page from 1 to 7/)
  }
})

test('Vietnamese detail displays localized explanation and example while retaining English for English UI',()=>{
  const lesson={id:9,grammar_rule_id:5,title:'ことだ',pattern:'ことだ',jlpt_level:'N5',status:'not_started',meaning:'Nên ôn tập.',usage_notes:'Lời khuyên.',examples:[{ja:'復習することだ。',vi:'Nên ôn tập.',en:'You should review.'}],common_errors:[],comparisons:[],quick_questions:[],translation_method:'offline_machine',content_language:'vi'}
  const html=render('vi',lesson,'9')
  assert.match(html,/Nên ôn tập\./)
  assert.doesNotMatch(html,/You should review/)
  assert.match(html,/Bản dịch tiếng Việt tự động/)
  assert.match(render('en',lesson,'9'),/You should review\./)
})

test('lesson displays supplied ruby, missing fields and filtered practice link',()=>{
  const lesson={id:7,grammar_rule_id:4,title:'Example',pattern:'日本',jlpt_level:'N5',status:'not_started',formation:'A は B',meaning:'Meaning',usage_notes:'',examples:[{ja:'日本',vi:'Japan',tokens:[{text:'日本',reading:'にほん'}]}],common_errors:[],comparisons:[],quick_questions:[{id:3,prompt:'Question',question_type:'fill_blank'}]}
  for(const lang of ['vi','en']){
    const html=render(lang,lesson,'7')
    assert.match(html,/<ruby>日本<rt>にほん<\/rt><\/ruby>/)
    assert.match(html,/rule=4/)
    assert.match(html,lang==='vi'?/Chưa có nội dung/:/No content available/)
    assert.match(html,lang==='vi'?/Bắt đầu kiểm tra nhanh/:/Start quick check/)
  }
})

test('source lessons retain English examples, romanization and license links in both UI languages',()=>{
  const lesson={id:8,grammar_rule_id:5,title:'〜ことだ',pattern:'〜ことだ',jlpt_level:'N3',status:'not_started',formation:'Verb + ことだ',meaning:'should',usage_notes:'Original English notes',examples:[{ja:'毎日復習することだ。',en:'You should review every day.',romaji:'Mainichi fukushuu suru koto da.'}],common_errors:[],comparisons:[],quick_questions:[],content_language:'en',sources:[{name:'OpenJLPT v0.2.0',url:'https://github.com/evanclan/OpenJLPT/releases/tag/v0.2.0',license:'CC BY-SA 4.0',license_url:'https://creativecommons.org/licenses/by-sa/4.0/',notice_url:'https://github.com/evanclan/OpenJLPT/blob/v0.2.0/NOTICE.md'}]}
  for(const lang of ['vi','en']){
    const html=render(lang,lesson,'8')
    assert.match(html,/You should review every day\./)
    assert.match(html,/Mainichi fukushuu suru koto da\./)
    assert.match(html,/https:\/\/creativecommons.org\/licenses\/by-sa\/4.0\//)
    assert.match(html,/NOTICE.md/)
    assert.match(html,lang==='vi'?/giải thích và bản dịch ví dụ tiếng Anh/:/English explanations/)
  }
  const translated={...lesson,examples:[{ja:'毎日復習することだ。',vi:'Nên ôn tập hằng ngày.',en:'You should review every day.'}]}
  assert.match(render('vi',translated,'8'),/Nên ôn tập hằng ngày\./)
  assert.match(render('en',translated,'8'),/You should review every day\./)
})
