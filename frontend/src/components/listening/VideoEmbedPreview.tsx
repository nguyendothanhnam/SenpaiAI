import {useEffect,useRef,useState} from 'react'
import {useTranslation} from 'react-i18next'
import {loadYoutube,mountYoutubeFrame,type Player} from './youtube'
import {youtubeErrorKey} from '../../utils/listeningPresentation'

export default function VideoEmbedPreview({id,onBlocked}:{id:string;onBlocked:(blocked:boolean)=>void}) {
 const {t}=useTranslation('common'),container=useRef<HTMLDivElement>(null)
 const [status,setStatus]=useState<'idle'|'loading'|'ready'|'failed'>('idle'),[error,setError]=useState(''),[attempt,setAttempt]=useState(0)
 const [started,setStarted]=useState(false)
 useEffect(()=>{
  if(!started)return
  let alive=true,player:Player|undefined
  setStatus('loading');setError('')
  const timeout=window.setTimeout(()=>{if(alive){setStatus('failed');setError('videoLesson.playerError')}},15000)
  void loadYoutube().then(YT=>{
   if(!alive||!container.current)return
   const frame=mountYoutubeFrame(container.current,id,t('listening.ui.videoPreview'))
   player=new YT.Player(frame,{events:{onReady:()=>{if(alive){window.clearTimeout(timeout);setStatus('ready');onBlocked(false)}},onError:(event:{data:number})=>{
    if(alive){window.clearTimeout(timeout);setStatus('failed');setError(youtubeErrorKey(event.data));onBlocked([2,100,101,150].includes(event.data))}
   }}})
  }).catch(()=>{if(alive){window.clearTimeout(timeout);setStatus('failed');setError('videoLesson.playerError')}})
  return()=>{alive=false;window.clearTimeout(timeout);player?.destroy()}
 },[id,attempt,started,t,onBlocked])
 return <div className="space-y-3">
  {status==='idle'?<button type="button" className="listening-secondary w-full" onClick={()=>{setStatus('loading');setStarted(true)}}>{t('videoLesson.checkPlayback')}</button>:<div ref={container} className="aspect-video min-h-[200px] w-full overflow-hidden rounded-xl bg-[color:var(--bg-elevated)]"/>}
  {status==='loading'&&<p role="status" className="listening-notice">{t('videoLesson.playerLoading')}</p>}
  {status==='failed'&&<><p role="alert" className="listening-notice">{t(error)}</p><button type="button" className="listening-secondary" onClick={()=>{setAttempt(value=>value+1)}}>{t('listening.retry')}</button></>}
 </div>
}
