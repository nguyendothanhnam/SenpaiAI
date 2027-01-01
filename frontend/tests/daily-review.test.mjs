import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

const server=await createServer({server:{middlewareMode:true,hmr:false},appType:'custom',ssr:{noExternal:['axios']},resolve:{alias:[{find:/^axios$/,replacement:fileURLToPath(new URL('../node_modules/axios/dist/esm/axios.js',import.meta.url))}]}})
try {
 const {default:i18n}=await server.ssrLoadModule('/src/i18n/index.ts')
 const {default:Review}=await server.ssrLoadModule('/src/components/daily/DailyReview.tsx')
 const {default:Question}=await server.ssrLoadModule('/src/components/daily/DailyQuestion.tsx')
 const {KanjiText}=await server.ssrLoadModule('/src/components/kanji/KanjiText.tsx')
 for(const language of ['vi','en']){
  await i18n.changeLanguage(language)
  const passage = {id:499,item_type:'vocab',question_type:'reading_comprehension',
   payload:{prompt:'月曜日です。何曜日ですか。',options:['月曜日','火曜日']}}
  for (const component of [Question,Review]) {
   const html=renderToStaticMarkup(React.createElement(component,{item:passage,index:0,total:10,busy:false,onAnswer(){},onNext(){}}))
   assert.ok(html.includes(i18n.t('daily.types.reading')) && html.includes('何曜日'))
  }
  const listening=renderToStaticMarkup(React.createElement(Question,{item:{id:477,item_type:'listening',question_type:'listening_sentence',payload:{prompt_key:'practiceC.listenPrompt',audio_lesson_id:15,options:['A','B']}},index:0,total:10,busy:false,onAnswer(){},onNext(){}}))
  assert.ok(listening.includes(i18n.t('practiceC.listenPrompt')))
  assert.equal(renderToStaticMarkup(React.createElement(KanjiText,{})),'')
  for(const type of ['grammar','kanji','vocab','flashcard','listening']){
   const item={id:1,answered:true,item_type:type,question_type:'reorder',payload:{level:'N3',prompt:'映画を見る。',tokens:['映画を','見る'],options:['映画','音楽']},user_answer:['見る','映画を'],correct_answer:['映画を','見る'],is_correct:false,explanation:'見ることがあります。'}
   const html=renderToStaticMarkup(React.createElement(Review,{item,index:0,total:2,onPrevious(){},onNext(){},onClose(){}}))
   assert.ok(html.includes('見る映画を'));assert.ok(html.includes('映画を見る'))
   assert.ok(html.includes(i18n.t('dailyReview.yourAnswer')));assert.ok(html.includes('disabled=""'))
   assert.ok(!/<input|<textarea|<form/.test(html),'Review has no answer input or submit form')
   assert.ok(!html.includes('dailyReview.'))
  }
 }
 console.log('Daily review: vi/en, all five item types, saved reorder answers, correct answers and read-only navigation passed.')
}finally{await server.close()}
