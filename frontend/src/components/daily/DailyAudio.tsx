import {useEffect,useState} from 'react'
import {useTranslation} from 'react-i18next'
import {dailyAPI,listeningAPI} from '../../services/api'
export function DailyAudio({id,itemId,onReady}:{id:number;itemId?:number;onReady?:(ready:boolean)=>void}) {
 const {t}=useTranslation('common'),[url,setUrl]=useState(''),[error,setError]=useState(false),[retry,setRetry]=useState(0)
 useEffect(()=>{let alive=true,local='';setUrl('');setError(false);onReady?.(false);void (itemId ? dailyAPI.getAudio(itemId) : listeningAPI.getAudio(id)).then(({data})=>{if(alive){local=URL.createObjectURL(data);setUrl(local)}}).catch(()=>{if(alive)setError(true)});return()=>{alive=false;if(local)URL.revokeObjectURL(local)}},[id,itemId,retry,onReady])
 return <div className="space-y-2">{url&&<audio key={url} controls preload="auto" src={url} className="w-full" aria-label={t('practiceC.listenPrompt')} onCanPlay={()=>{setError(false);onReady?.(true)}} onError={()=>{setError(true);onReady?.(false)}}/>}<p role={error?'alert':'status'}>{t(error?'mediaFilters.audioError':url?'mediaFilters.audioHint':'mediaFilters.audioLoading')}</p>{error&&<button type="button" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-elevated)] px-3 py-2 text-sm font-semibold text-[color:var(--text)] disabled:opacity-50" onClick={()=>setRetry(value=>value+1)}>{t('grammarLessons.retry')}</button>}</div>
}
