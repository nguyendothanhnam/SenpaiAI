import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { analysisAPI } from '../../services/api'

export interface AnalysisEvidenceData {
  text?: string; sentence_meaning?: string; analysis_source?: string; ai_status?: string
  translation_check?: { status: string; confidence: string; issues: string[] }
  difficulty_details?: { formula: string; token_count: number; length_bonus: number; unknown_tokens: number; factors: {factor:string;rank:number;evidence:{term:string;level:string}[]}[] }
}
export default function AnalysisEvidence({analysis}: {analysis:AnalysisEvidenceData}) {
  const {t}=useTranslation('common');const[report,setReport]=useState<'idle'|'sending'|'sent'|'error'>('idle')
  const d=analysis.difficulty_details
  return <section className="space-y-3 rounded-2xl border border-[color:var(--border)] bg-[color:var(--card)] p-4 text-[color:var(--text)]">
    <p role="status">{t(`grammarAudit.status.${analysis.ai_status||'pending'}`)}</p>
    <p className="text-sm text-[color:var(--text-muted)]">{t('grammarAudit.limits')}</p>
    {!!analysis.translation_check?.issues.length&&<ul className="list-disc pl-5 text-sm">{analysis.translation_check.issues.map(issue=><li key={issue}>{t(`grammarAudit.issues.${issue}`)}</li>)}</ul>}
    {d&&<details><summary className="cursor-pointer font-semibold">{t('grammarAudit.why')}</summary><p className="mt-2 text-sm">{t('grammarAudit.formula')}</p><div className="max-h-72 overflow-auto"><table className="w-full text-left text-sm"><thead><tr><th>{t('grammarAudit.factor')}</th><th>{t('grammarAudit.evidence')}</th></tr></thead><tbody>{d.factors.map(f=><tr key={f.factor}><td className="py-2 pr-3 align-top">{t(`grammarAudit.factors.${f.factor}`)}</td><td className="py-2">{f.evidence.map(e=>`${e.term} (${e.level})`).join(' · ')||t('grammarAudit.unknown')}</td></tr>)}</tbody></table></div><p>{t('grammarAudit.length',{count:d.token_count,bonus:d.length_bonus,unknown:d.unknown_tokens})}</p><p className="text-xs">{t('grammarAudit.community')}</p></details>}
    {analysis.sentence_meaning?<><p className="text-sm">{t('grammarAudit.automatic')} {t('grammarAudit.confidence')}: {t(`grammarAudit.confidences.${analysis.translation_check?.confidence||'unknown'}`)}</p><button type="button" disabled={report==='sending'||report==='sent'} className="btn btn-outline min-h-[44px]" onClick={async()=>{setReport('sending');try{await analysisAPI.reportGrammar(analysis.text||'',analysis.sentence_meaning||'');setReport('sent')}catch{setReport('error')}}}>{t(report==='sent'?'grammarAudit.reported':report==='error'?'grammarAudit.reportRetry':'grammarAudit.report')}</button></>:<p>{t('grammarAudit.noTranslation')}</p>}
  </section>
}
