"""Same 30 inputs before/after; simulated provider failures explicitly separated from live timings."""
import sys,json,asyncio,time,argparse
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from app.services.llm_service import JapaneseLearningService

async def main():
    parser=argparse.ArgumentParser();parser.add_argument('--output',required=True);parser.add_argument('--legacy',action='store_true');args=parser.parse_args()
    cases=json.loads((Path(__file__).resolve().parents[1]/'tests/data/grammar_analysis_30.json').read_text(encoding='utf-8'));rows=[]
    for scenario in ('offline','malformed','slow'):
        from app.services.grammar_pipeline import CACHE
        CACHE.clear()
        service=JapaneseLearningService()
        async def provider(*a,**kw):
            if scenario=='slow':await asyncio.sleep(.12)
            if scenario=='malformed':return {'bad':True}
            raise RuntimeError('simulated_'+scenario)
        service.service.analyze_grammar=provider
        for case in cases:
            tick=time.perf_counter();result={};error=None
            try:result=await (service._legacy_analyze_grammar if args.legacy else service.analyze_grammar)(case['text'],response_language='vi')
            except Exception as exc:error=type(exc).__name__
            terms=[v['term']for v in result.get('vocabulary',[])]
            covered=sum(any(word in term for term in terms)for word in case['words'])
            spans=set()
            for value in result.get('vocabulary',[]):
                if 'start'in value:spans.update(range(value['start'],value['end']))
                else:
                    for term in value['term'].split(' / '):
                        start=case['text'].find(term)
                        if start>=0:spans.update(range(start,start+len(term)))
            word_spans=sum(all(i in spans for i in range(case['text'].index(word),case['text'].index(word)+len(word)))for word in case['words'])
            matched_patterns=sum(any(expected.replace(' ','')in point.get('pattern','').replace(' ','')for point in result.get('grammar_patterns',[]))for expected in case['patterns'])
            rows.append({'scenario':scenario,'level':case['level'],'text':case['text'],'success':bool(result),'ms':round((time.perf_counter()-tick)*1000,2),
                'expected_words':len(case['words']),'matched_words':covered,'represented_word_spans':word_spans,
                'expected_patterns':len(case['patterns']),'matched_patterns':matched_patterns,'error':error})
    summary={scenario:{'success':sum(r['success']for r in rows if r['scenario']==scenario),'total':30,
        'word_recall':round(sum(r['matched_words']for r in rows if r['scenario']==scenario)/sum(r['expected_words']for r in rows if r['scenario']==scenario),4),
        'represented_word_span_recall':round(sum(r['represented_word_spans']for r in rows if r['scenario']==scenario)/sum(r['expected_words']for r in rows if r['scenario']==scenario),4),
        'pattern_recall':round(sum(r['matched_patterns']for r in rows if r['scenario']==scenario)/sum(r['expected_patterns']for r in rows if r['scenario']==scenario),4),
        'median_ms':sorted(r['ms']for r in rows if r['scenario']==scenario)[15],
        'p95_ms':sorted(r['ms']for r in rows if r['scenario']==scenario)[28],
        'mean_ms':round(sum(r['ms']for r in rows if r['scenario']==scenario)/30,2)}for scenario in ('offline','malformed','slow')}
    Path(args.output).write_text(json.dumps({'conditions':'Simulated offline, malformed JSON object, and provider sleeping 120 ms then failing; not real-model speed','summary':summary,'rows':rows},ensure_ascii=False,indent=2),encoding='utf-8');print(json.dumps(summary))
if __name__=='__main__':asyncio.run(main())
