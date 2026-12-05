import {useEffect,useState} from 'react'
import {useTranslation} from 'react-i18next'
import {listeningAPI} from '../../services/api'
export function DailyAudio({id}:{id:number}) {
 const {t}=useTranslation('common'),[url,setUrl]=useState(''),[error,setError]=useState(false),[retry,setRetry]=useState(0)
 useEffect(()=>{let alive=true,local='';setUrl('');setError(false);void listeningAPI.getAudio(id).then(({data})=>{if(alive){local=URL.createObjectURL(data);setUrl(local)}}).catch(()=>{if(alive)setError(true)});return()=>{alive=false;if(local)URL.revokeObjectURL(local)}},[id,retry])
 return <div className="space-y-2">{url&&<audio controls src={url} className="w-full" aria-label={t('practiceC.listenPrompt')}/>}<p>{t(error?'practiceC.audioError':'practiceC.listenPrompt')}</p>{error&&<button className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-elevated)] px-3 py-2 text-sm font-semibold text-[color:var(--text)] disabled:opacity-50" onClick={()=>setRetry(value=>value+1)}>{t('grammarLessons.retry')}</button>}</div>
}
