import assert from 'node:assert/strict'
import test from 'node:test'
import {GrammarSubmission} from '../src/features/phase2/grammarSubmission'
import {lessonDestination} from '../src/features/phase2/lessonDestination'
import type {GrammarAnswer} from '../src/api/phase2Types'
import vi from '../../frontend/src/i18n/locales/vi/common.json'
import en from '../../frontend/src/i18n/locales/en/common.json'

test('previous and resumed graded questions never send a second answer',async()=>{
 let calls=0
 const result:GrammarAnswer={is_correct:false,correct_answer:'は',explanation_vi:'test',examples:[]}
 const submission=new GrammarSubmission(async()=>{calls++;return result})
 await submission.submit(1,'が',100)
 assert.equal(submission.read(1),result)
 assert.equal(await submission.submit(1,'は',100),result)
 assert.equal(calls,1)
 const resumed=new GrammarSubmission(async()=>{throw Error('must not post a reviewed answer')})
 resumed.restore({'1':result})
 assert.equal(resumed.read(1),result)
 assert.equal(await resumed.submit(1,'は',100),result)
})
test('lesson destinations open exact grammar lesson and kanji, hide generic or external links',()=>{
 assert.equal(lessonDestination('/grammar/lessons/42'),'/grammar-lesson/42')
 assert.equal(lessonDestination('/kanji?mode=study&character=%E5%80%92&level=N3'),'/kanji/%E5%80%92')
 assert.equal(lessonDestination('/kanji?mode=study&search=%E6%97%A5&level=N5'),'/kanji/%E6%97%A5')
 for(const link of [null,undefined,'/grammar','/kanji?mode=study','https://evil.test/grammar/lessons/42'])assert.equal(lessonDestination(link),undefined)
})
test('all rejection reasons and practice labels are shared, translated and complete',()=>{
 assert.deepEqual(Object.keys(vi.practiceC).sort(),Object.keys(en.practiceC).sort())
 for(const key of Object.keys(vi.practiceC.reasons) as (keyof typeof vi.practiceC.reasons)[]) {
  assert.ok(vi.practiceC.reasons[key]);assert.ok(en.practiceC.reasons[key])
 }
})
