import {useState} from 'react'
import {useTranslation} from 'react-i18next'
import type {Analysis} from '../../api/phase2Types'
import {grammarAPI} from '../../api/phase2'
import {AppText,Button,Card,Muted} from '../ui'

export function AnalysisEvidence({analysis,text}:{analysis:Analysis;text:string}){
 const{t}=useTranslation('common');const[open,setOpen]=useState(false),[report,setReport]=useState('idle');const d=analysis.difficulty_details
 return <Card><AppText accessibilityLiveRegion="polite">{t(`grammarAudit.status.${analysis.ai_status||'pending'}`)}</AppText><Muted>{t('grammarAudit.limits')}</Muted>
 {analysis.translation_check?.issues.map(issue=><Muted key={issue}>{t(`grammarAudit.issues.${issue}`)}</Muted>)}
 {d&&<><Button secondary title={t('grammarAudit.why')} onPress={()=>setOpen(!open)}/>{open&&<><AppText>{t('grammarAudit.formula')}</AppText>{d.factors.map(f=><AppText key={f.factor}>{t(`grammarAudit.factors.${f.factor}`)}: {f.evidence.map(e=>`${e.term} (${e.level})`).join(' · ')||t('grammarAudit.unknown')}</AppText>)}<Muted>{t('grammarAudit.length',{count:d.token_count,bonus:d.length_bonus,unknown:d.unknown_tokens})}</Muted><Muted>{t('grammarAudit.community')}</Muted></>}</>}
 {analysis.sentence_meaning?<><Muted>{t('grammarAudit.automatic')} {t('grammarAudit.confidence')}: {t(`grammarAudit.confidences.${analysis.translation_check?.confidence||'unknown'}`)}</Muted><Button secondary disabled={report==='sending'||report==='sent'} title={t(report==='sent'?'grammarAudit.reported':report==='error'?'grammarAudit.reportRetry':'grammarAudit.report')} onPress={()=>{setReport('sending');void grammarAPI.report(text,analysis.sentence_meaning||'').then(()=>setReport('sent')).catch(()=>setReport('error'))}}/></>:<Muted>{t('grammarAudit.noTranslation')}</Muted>}</Card>
}
