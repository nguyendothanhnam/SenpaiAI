import assert from 'node:assert/strict'
import test from 'node:test'
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'
const require=createRequire(import.meta.url),g=require('../../tmp/minigames-tests/index.js')

test('all nine games can create same-level N5/N4 boards in every difficulty and input mode',()=>{
 for(const level of ['N5','N4'])for(const game of g.GAMES)for(const difficulty of ['easy','normal','hard'])for(const mode of ['reading','meaning'])for(const alphabet of ['hiragana','katakana'])for(let seed=1;seed<=8;seed++){
  assert.equal(g.availability(game,level,difficulty,mode,alphabet).enabled,true,`${game} ${level} ${difficulty} ${mode} ${alphabet}`)
  const round=g.createRound(game,level,difficulty,seed,mode,alphabet)
  assert.equal(round.session.status,'playing');assert.equal(round.session.level,level)
  if(round.cipher)assert.equal(round.cipher.word.level,level)
  if(round.shiritori){assert.equal(round.shiritori.current.level,level);assert.equal(round.shiritori.choices.length,4);assert.ok(round.shiritori.choices.every(word=>word.level===level))}
  if(round.workshop)assert.equal(round.workshop.target.level,level)
  if(round.battle)assert.ok(round.battle.pairs.every(word=>word.level===level))
 }
})

test('new word data carry pinned provenance, kana readings, Vietnamese meanings and stable unique ids',()=>{
 const data=JSON.parse(readFileSync(new URL('../vocabulary-n5-n4.json',import.meta.url),'utf8'))
 assert.equal(data.revision,'c42fd9fa3777bfc1775446f7c418d549dfd6e4cf')
 assert.equal(data.license,'CC BY-SA 4.0');assert.equal(data.words.length,145)
 assert.equal(new Set(data.words.map(word=>word.id)).size,145)
 for(const word of data.words){assert.match(word.reading,/^[ぁ-ゖァ-ヺー]+$/u);assert.ok(word.meaning.trim());assert.equal(g.wordsFor(word.level).find(item=>item.id===word.id)?.word,word.word)}
 assert.equal(g.wordsFor('N3').length,367)
})

test('N5/N4 cipher and workshop play through to completion using their own vocabulary',()=>{
 for(const level of ['N5','N4']){
  let cipher=g.createRound('cipher',level,'hard',4)
  for(let n=0;n<10;n++)cipher=g.reduceRound(cipher,{type:'answer',value:cipher.cipher.plain.join('')})
  assert.equal(cipher.session.reason,'completed');assert.equal(cipher.session.correct,10)
  let round=g.createRound('workshop',level,'normal',5)
  for(let n=0;n<8;n++){
   const board=round.workshop,used=new Set()
   for(const char of board.target.word){const card=board.cards.find(c=>c.kanji===char&&!used.has(c.id));used.add(card.id);round=g.reduceRound(round,{type:'tile',id:card.id})}
   round=g.reduceRound(round,{type:'answer',value:'',questionId:String(board.questionId)})
  }
  assert.equal(round.session.reason,'completed');assert.equal(round.workshop.discovered.length,8)
 }
})
