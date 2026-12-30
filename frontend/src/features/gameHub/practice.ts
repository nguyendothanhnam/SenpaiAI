import { kanjiFor, wordsFor, LEVELS, type Level } from '../../../../shared-games'

export const practiceIds = ['fishing','race','sushi'] as const
export type PracticeId = typeof practiceIds[number]
export const isPractice = (id?: string): id is PracticeId => practiceIds.some(name => name === id)
export const finishLine = 8
export const menu = [
  {name:'まぐろ',color:'#d63e37',lines:'#ffa798'},
  {name:'サーモン',color:'#ff8b39',lines:'#fff2c4'},
  {name:'たまご',color:'#ffcc44',lines:'#885932'},
  {name:'えび',color:'#f6dfc3',lines:'#ef5931'},
] as const
const counter = ['','一皿','二皿','三皿','四皿','五皿']
// One unambiguous completion per sentence. The race also draws from the level's word bank.
const syntax: Record<Level,string[][]> = {
  N5:[['水を飲み＿＿。','ます','です','から','の'],['これは私＿＿本です。','の','を','で','へ'],['毎朝、学校＿＿行きます。','へ','を','が','はず']],
  N4:[['雨が降り＿＿です。','そう','たいの','たら','まで'],['日本に行った＿＿があります。','こと','ように','つもりで','ばかりに'],['ご飯を食べる＿＿、手を洗います。','前に','ながら','そうに','すぎる']],
  N3:[['急いだ＿＿、間に合わなかった。','のに','ために','そうな','ながら'],['練習を重ねる＿＿、上達した。','につれて','にとって','ばかりに','おかげの'],['天気予報＿＿、明日は雨だそうです。','によると','に対して','にとって','に限って']],
  N2:[['実物を見ない＿＿、判断できません。','ことには','かのように','あまりに','ようではない'],['努力の＿＿、合格した。','末に','ものなら','ばかりに','わけでは'],['経験の有無を＿＿、応募できます。','問わず','きっかけに','こめて','頼りがち']],
  N1:[['理由のいかん＿＿、返品は認めません。','を問わず','をものに','のほかに','にかわり'],['彼は涙＿＿この話を聞くことができなかった。','なしには','まみれを','ずくめに','がてらに'],['事と次第＿＿、計画を見直す必要もある。','によっては','に応じた','といえない','きりだ']],
}
export interface Challenge { prompt:string; options:string[]; correct:number; count:number; grammar:boolean }

function shuffle<T>(source: readonly T[], rng:()=>number) {
  const rows = [...source]
  for (let n=rows.length-1;n>0;n--) {
    const other = Math.floor(rng()*(n+1))
    ;[rows[n], rows[other]] = [rows[other],rows[n]]
  }
  return rows
}

const banks = new Map<string, {label:string;answer:string}[]>()
function bank(game:PracticeId, level:Level) {
  const key = game+level
  const saved = banks.get(key)
  if (saved) return saved
  const records = game === 'fishing'
    ? kanjiFor(level).map(row=>({label:row.id,answer:row.meaning.trim()}))
    : wordsFor(level).map(row=>({label:row.word,answer:row.meaning?.trim() ?? ''}))
  const unique = records.filter((row,i)=> row.answer && records.findIndex(other=>other.label===row.label || other.answer===row.answer)===i)
  banks.set(key,unique)
  return unique
}
export function practiceLevels(game:PracticeId) {
  return LEVELS.filter(level => game === 'sushi' || bank(game,level).length >= finishLine)
}

export function makeDeck(game:PracticeId, level:Level, rng=Math.random):Challenge[] {
  const cards = game==='sushi' ? [] : shuffle(bank(game,level),rng)
  const forms = shuffle(syntax[level],rng)
  const dishes = shuffle(menu.flatMap((_,index)=>counter.slice(1).map((amount,i)=>({index,amount,count:i+1}))),rng)
  return Array.from({length:finishLine+3},(_,index)=>{
    if (game==='sushi') {
      const {index:id,amount,count} = dishes[index]
      const options = shuffle(menu.map(row=>row.name),rng)
      return {prompt:`${menu[id].name}を${amount}お願いします。`,
        options, correct:options.indexOf(menu[id].name), count, grammar:false}
    }
    if (!cards.length) throw Error('unavailable_level')
    if (game==='race' && index%3===1) {
      const [prompt,...formsForRow]=forms[Math.floor(index/3)%forms.length]
      const options=shuffle(formsForRow,rng)
      return {prompt,options,correct:options.indexOf(formsForRow[0]),count:1,grammar:true}
    }
    const target = cards[index%cards.length]
    const rows = shuffle([target,...shuffle(cards.filter(row=>row!==target),rng).slice(0,3)],rng)
    const fish = game === 'fishing'
    return { prompt:fish ? target.answer : target.label,
      options:rows.map(row=>fish ? row.label : row.answer), correct:rows.indexOf(target), count:1, grammar:false }
  })
}
export type PracticeState = {
  question:number; score:number; chain:number; lives:number; correct:number
  deadline:number; started:number; feedback?:{picked:number;success:boolean;gain:number}
}
export function startPractice(now:number):PracticeState {
  return {question:0,score:0,chain:0,lives:3,correct:0,deadline:now+12000,started:now}
}
export const isOver = (run:PracticeState) => run.lives===0 || run.correct>=finishLine

// Resolve a tap and the clock against the same deadline. Feedback locks the question until the next turn.
export function judge(run:PracticeState, card:Challenge, picked:number, quantity:number, now:number):PracticeState {
  if (run.feedback || isOver(run)) return run
  const success = now < run.deadline && picked === card.correct && quantity === card.count
  const gain = success ? 100 + Math.ceil((run.deadline-now)/300)*2 + Math.min(10,run.chain)*5 : 0
  return {...run, chain:success ? run.chain+1 : 0, lives:run.lives-Number(!success),
    score:run.score+gain, correct:run.correct+Number(success), feedback:{picked,success,gain}}
}

function storageKey(account:number,id:PracticeId,level:Level) {return `practice:v1:${account}:${id}:${level}`}
function read(account:number,id:PracticeId,level:Level) {
  try {
    const value=JSON.parse(localStorage.getItem(storageKey(account,id,level)) || '{}')
    return {best:Number.isSafeInteger(value.best) && value.best>0 ? value.best : 0, won:value.won===true}
  } catch {return {best:0,won:false}}
}
export function savePractice(account:number,id:PracticeId,level:Level,run:PracticeState) {
  if (!isOver(run)) return
  const old=read(account,id,level)
  localStorage.setItem(storageKey(account,id,level), JSON.stringify({best:Math.max(old.best,run.score),won:old.won || run.correct>=finishLine}))
}
export function bonusRecord(account:number|undefined,id:PracticeId) {
  const levels=practiceLevels(id)
  const entries=account ? levels.map(level=>read(account,id,level)) : []
  return { high:Math.max(0,...entries.map(x=>x.best)),completed:entries.filter(x=>x.won).length,total:levels.length }
}
