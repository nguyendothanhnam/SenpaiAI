import { useCallback, useEffect, useMemo, useReducer, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Pause, Play, RotateCcw, Trophy } from 'lucide-react'
import { allowedLevels, playerLevel } from '../../../../shared-games'
import { loadArcade } from '../../features/minigames/learningStorage'
import { readLevel } from '../../features/gameHub/catalog'
import { bonusRecord, finishLine, isOver, judge, makeDeck, practiceLevels, savePractice, startPractice,
  type PracticeState, type Challenge, type PracticeId } from '../../features/gameHub/practice'
import GameGuide from '../gameHub/GameGuide'
import FishingGame from './FishingGame'
import CatRaceGame from './CatRaceGame'
import SushiGame from './SushiGame'
import { ArcadeBar, ArcadeHUD } from './ArcadeShell'
import './minigames.css'

export interface PlayProps {
  card:Challenge; run:PracticeState; locked:boolean; quantity:number
  onPick:(i:number)=>void; setAmount:(value:number)=>void
}
const games = {fishing:FishingGame,race:CatRaceGame,sushi:SushiGame}
type State = { deck: Challenge[]; run:PracticeState; paused:boolean; quantity:number; now:number; transition:number }
type Input = {type:'start'; deck:Challenge[]} | {type:'pause'|'resume'} | {type:'tick'; delta:number}
  | {type:'pick'; index:number; turn:number} | {type:'quantity'; value:number}

function step(state:State, input:Input):State {
  if(input.type==='start') return {run:startPractice(0),deck:input.deck,paused:false,now:0,quantity:1,transition:0}
  const {run,paused,deck,quantity}=state
  if (!deck.length || isOver(run)) return state
  if(input.type==='pause'||input.type==='resume') return {...state,paused:input.type==='pause'}
  if(paused) return state
  const now = state.now + (input.type==='tick' ? Math.max(0,input.delta) : 0)
  if (run.feedback) {
    if(now < state.transition) return {...state,now}
    return {...state,now,quantity:1,run:{...run,question:run.question+1,feedback:undefined,deadline:now+12000}}
  }
  if(input.type==='quantity') return {...state,quantity:Math.min(5,Math.max(1,input.value))}
  if(input.type==='pick' && input.turn!==run.question) return state
  if(input.type!=='pick' && now<run.deadline) return {...state,now}
  return {...state,now,transition:now+880,run:judge(run,deck[run.question],input.type==='pick'?input.index:-1,quantity,now)}
}

export default function PracticeArcade({game,account,preferred}:{game:PracticeId;account:number;preferred?:string|null}) {
  const {t}=useTranslation('common')
  const [query]=useSearchParams()
  const personalBest = useMemo(()=>bonusRecord(account,game).high,[account,game])
  const [help,setHelp]=useState(false)
  const [saveError,setSaveError]=useState(false)
  const levels=practiceLevels(game).filter(level=>allowedLevels(preferred || undefined).includes(level))
  const [level,setLevel]=useState(()=>levels.find(entry=>entry===readLevel(query.toString())) || levels[levels.length-1])
  const xp = useMemo(()=>loadArcade(account).store.progress.xp,[account])
  const [{run,deck,paused,quantity,now},dispatch]=useReducer(step,{run:startPractice(0),deck:[],paused:false,quantity:1,now:0,transition:0})
  const finished = isOver(run)
  const active=!!deck.length && !finished
  const card=deck[run.question]
  const Game = games[game]
  const closeHelp = useCallback(()=>setHelp(false),[])
  function start() {
    if(!level || !levels.includes(level)) return
    setSaveError(false)
    dispatch({type:'start',deck:makeDeck(game,level)})
  }
  useEffect(()=>{
    if(!finished || !level) return
    try { savePractice(account,game,level,run) } catch {setSaveError(true)}
  },[account,game,finished,level,run])
  useEffect(()=>{
    if(!active || paused) return
    let last=performance.now()
    const tick=window.setInterval(()=>{
      const at=performance.now()
      dispatch({type:'tick',delta:at-last})
      last=at
    },50)
    const pause=()=>dispatch({type:'pause'})
    const blur=()=>{ if(document.hidden) pause() }
    const key=(event:KeyboardEvent)=>{
      if(event.repeat || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return
      if(event.key==='Escape') pause()
      if(/^[1-4]$/.test(event.key)) dispatch({type:'pick',index:Number(event.key)-1,turn:run.question})
    }
    document.addEventListener('visibilitychange',blur)
    window.addEventListener('blur',pause)
    window.addEventListener('keydown',key)
    return ()=>{
      window.clearInterval(tick)
      document.removeEventListener('visibilitychange',blur)
      window.removeEventListener('blur',pause)
      window.removeEventListener('keydown',key)
    }
  },[active,paused,run.question])
  const title=t(`playroom.${game}.name`)
  return <div className="mg-shell play-shell" data-kanji-lookup-blocked={active || undefined}>
    <ArcadeBar title={title} badge={t('arcadeLearning.player',{level:playerLevel(xp).level,xp})}
      help={()=>{dispatch({type:'pause'});setHelp(true)}}/>
    {help && <GameGuide gameId={game} name={title} onClose={closeHelp}/>}
    <div className="mg-panel play-extra">
      {active && <ArcadeHUD score={run.score} lives={run.lives} chain={run.chain} remaining
        ms={run.deadline-now} controls={<button type="button" className="mg-btn" onClick={()=>dispatch({type:paused?'resume':'pause'})}>
          {paused ? <Play size={16}/> : <Pause size={16}/>}{t(paused?'minigames.resume':'minigames.pause')}</button>}/>}
      {level && card && <div className="play-progress"><span>{level}</span>
        <progress value={run.correct} max={finishLine} aria-label={t('arcadeLearning.progressLabel')}/>
        <span>{run.correct}/{finishLine}</span></div>}
      {paused ? <div className="mg-paused"><h2>{t('minigames.paused')}</h2>
        <button type="button" className="mg-btn mg-btn-primary" onClick={()=>dispatch({type:'resume'})}>{t('minigames.resume')}</button></div> :
        !card ? <div className="play-start">
          <h2>{t(`playroom.${game}.description`)}</h2>
          <p>{t('playroom.rules',{count:finishLine})}</p>
          <label className="mg-field">{t('minigames.level')}
            <select value={level || ''} onChange={e=>setLevel(levels.find(row=>row===e.target.value) ?? levels[0])}>
              {levels.map(row=><option key={row}>{row}</option>)}
            </select>
          </label>
          <button className="mg-btn mg-btn-primary" disabled={!level} onClick={start}><Play size={16}/>{t('minigames.start')}</button>
        </div> : <>
          <div className="play-hourglass"><span style={{transform:`scaleX(${Math.max(0,(run.deadline-now)/12000)})`}}/></div>
          <Game card={card} run={run} quantity={quantity} locked={!!run.feedback}
            onPick={index=>dispatch({type:'pick',index,turn:run.question})} setAmount={value=>dispatch({type:'quantity',value})}/>
          <p role="status" className="play-result" data-hit={run.feedback?.success}>
            {run.feedback && (run.feedback.success ? t('playroom.hit',{points:run.feedback.gain}) :
              t('playroom.miss',{answer:card.options[card.correct],count:card.count}))}
          </p>
          {finished && <footer className="play-finish">
            <Trophy size={30}/><strong>{t(run.correct===finishLine?'playroom.win':'minigames.finished')}</strong>
            <b>{t('arcade.score',{score:run.score})}</b>
            <button type="button" className="mg-btn mg-btn-primary" onClick={start}><RotateCcw size={17}/>{t('minigames.replay')}</button>
          </footer>}
        </>}
      <div className="play-caption">{t('playroom.local')} · {t('minigames.best')} {Math.max(run.score,personalBest)}</div>
      {saveError && <p role="alert">{t('minigames.storageError')}</p>}
    </div>
  </div>
}
