import { useTranslation } from 'react-i18next'
import type { GrammarPattern, GrammarPracticeMode, GrammarQuestionType, JlptLevel } from '../../services/api'
interface Props {
 level: JlptLevel; onLevelChange: (level: JlptLevel) => void; patterns: GrammarPattern[]; jlptLevels: JlptLevel[];
 patternsLoading: boolean; patternsError: boolean; ruleId: number | null; onRuleChange: (id: number | null) => void;
 questionTypes: GrammarQuestionType[]; onQuestionTypesChange: (types: GrammarQuestionType[]) => void;
 count: number; onCountChange: (count: number) => void; mode: GrammarPracticeMode; onModeChange: (mode: GrammarPracticeMode) => void;
 loading: boolean; onStart: () => void
}
export default function SessionSetup(p: Props) {
 const {t} = useTranslation('common')
 const label = (key: string) => t(`practiceC.${key}`)
 return <section className="theme-card space-y-5 rounded-3xl p-5 sm:p-7">
  <h2 className="text-xl font-bold">{label('setup')}</h2>
  <div className="grid gap-4 sm:grid-cols-2">
   <label>{label('level')}<select className="input w-full" value={p.level} onChange={e=>p.onLevelChange(e.target.value as JlptLevel)}>{(p.jlptLevels.length?p.jlptLevels:[p.level]).map(level=><option key={level}>{level}</option>)}</select></label>
   <label>{label('rule')}<select className="input w-full" value={p.ruleId??''} disabled={p.patternsLoading} onChange={e=>p.onRuleChange(Number(e.target.value)||null)}><option value="">{label('allRules')}</option>{p.patterns.map(row=><option key={row.id} value={row.id}>{row.rule_name} · {row.japanese_pattern}</option>)}</select></label>
  </div>
  {p.patternsError && <p role="alert">{label('error')}</p>}
  {p.patterns.find(row=>row.id===p.ruleId)?.usage_notes && <p className="text-sm text-[color:var(--text-muted)]">{p.patterns.find(row=>row.id===p.ruleId)?.usage_notes}</p>}
  <fieldset><legend>{label('types')}</legend><div className="mt-2 grid gap-2 sm:grid-cols-2">{(['fill_blank','reorder','true_false','conjugation'] as GrammarQuestionType[]).map(kind=><label key={kind} className="flex min-h-11 items-center gap-2 rounded-xl border border-[color:var(--border)] p-3"><input type="checkbox" checked={p.questionTypes.includes(kind)} onChange={()=>p.onQuestionTypesChange(p.questionTypes.includes(kind)?p.questionTypes.filter(value=>value!==kind):[...p.questionTypes,kind])}/>{label(kind)}</label>)}</div></fieldset>
  <label className="block">{label('count')}<input className="input mt-2 w-full" type="number" inputMode="numeric" min={1} max={50} value={Number.isNaN(p.count)?'':p.count} onChange={e=>p.onCountChange(e.target.valueAsNumber)}/></label>
  <div className="flex flex-wrap gap-2">{[5,10,20,50].map(n=><button className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-elevated)] px-3 py-2 text-sm font-semibold text-[color:var(--text)] disabled:opacity-50 aria-pressed:bg-[color:var(--accent)] aria-pressed:border-[color:var(--primary)]" type="button" key={n} onClick={()=>p.onCountChange(n)} aria-pressed={p.count===n}>{n}</button>)}</div>
  <fieldset><legend>{label('source')}</legend><div className="mt-2 flex flex-wrap gap-2">{(['bank','mixed','ai'] as GrammarPracticeMode[]).map(mode=><button key={mode} className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-elevated)] px-3 py-2 text-sm font-semibold text-[color:var(--text)] disabled:opacity-50 aria-pressed:bg-[color:var(--accent)] aria-pressed:border-[color:var(--primary)]" type="button" aria-pressed={p.mode===mode} onClick={()=>p.onModeChange(mode)}>{label(mode)}</button>)}</div></fieldset>
  <p className="text-sm text-[color:var(--text-muted)]">{label('quantity')}</p>
  <button className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[color:var(--primary)] px-4 py-2 text-sm font-bold text-[color:var(--primary-contrast)] disabled:opacity-50 w-full" type="button" disabled={p.loading||p.patternsLoading||!p.questionTypes.length||!Number.isInteger(p.count)||p.count<1||p.count>50} onClick={p.onStart}>{label(p.loading?'loading':'start')}</button>
 </section>
}
