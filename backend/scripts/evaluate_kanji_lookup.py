"""Deterministic SYNTHETIC lookup audit, not a human handwriting accuracy claim.

Run from backend: venv/Scripts/python.exe scripts/evaluate_kanji_lookup.py --output ../tmp/kanji-e-evaluation.json
Uses the same CNN output for old metadata ranking and new geometry ranking. No sample writes or training.
"""
import argparse, base64, io, json, random, sys, time
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from PIL import Image,ImageDraw
from ml.kanji_recognizer import predict_kanji,get_model_info
from ml.kanji_labels import get_metadata
from app.models.schemas import KanjiRecognitionRequest
from app.services.kanji_writing_templates import templates
from app.services.kanji_lookup_recognition import recognize_lookup
from app.services.kanji_recognition_service import kanji_recognition_service as service


def main():
    parser=argparse.ArgumentParser();parser.add_argument('--per-level',type=int,default=20);parser.add_argument('--output',required=True)
    args=parser.parse_args(); rng=random.Random(20261205);bank=templates();rows=[];start=time.perf_counter()
    model=get_model_info()
    if not model.get('available'):raise RuntimeError('Actual CNN is required for before/after audit')
    for level in ('N5','N4','N3'):
        chosen=rng.sample(sorted(key for key,item in bank.items() if item['level']==level),args.per_level)
        for key in chosen:
            for variant in ('translated_scaled','shuffled_reversed_jitter'):
                strokes=[[(12+x*210,30+y*210) for x,y in s] for s in bank[key]['normalized']]
                if variant.endswith('jitter'):
                    strokes=[[(x+rng.uniform(-2,2),y+rng.uniform(-2,2)) for x,y in reversed(s)] for s in strokes]
                    rng.shuffle(strokes)
                image=Image.new('RGB',(256,256),'white');draw=ImageDraw.Draw(image)
                for stroke in strokes:draw.line(stroke,fill='black',width=6)
                buf=io.BytesIO();image.save(buf,format='PNG');png='data:image/png;base64,'+base64.b64encode(buf.getvalue()).decode()
                payload=KanjiRecognitionRequest(image_data=png,lookup_mode=True,strokes=[[{'x':x,'y':y} for x,y in s] for s in strokes])
                raw=predict_kanji(png,payload.strokes,None,top_k=20)
                def previous_score(item):
                    metadata=get_metadata(item['kanji'])
                    return .7*item['confidence']+.15*service._metadata_stroke_score(len(strokes),metadata.get('stroke_count'))+.1*service._metadata_jlpt_score(metadata.get('jlpt'),None)+.05*float(metadata.get('frequency') or .5)
                old=[row['kanji'] for row in sorted(raw,key=previous_score,reverse=True)[:5]]
                tick=time.perf_counter();new=[row.kanji for row in recognize_lookup(payload,raw).predictions]
                rows.append({'kanji':key,'level':level,'variant':variant,'before_top1':old[:1]==[key],'before_top5':key in old,
                    'after_top1':new[:1]==[key],'after_top5':key in new[:5],'lookup_ms':round((time.perf_counter()-tick)*1000,2),'before':old,'after':new})
        print(level, len([r for r in rows if r['level']==level]),flush=True)
    summary={level:{metric:round(sum(r[metric] for r in rows if r['level']==level)/sum(r['level']==level for r in rows)*100,2)
        for metric in ('before_top1','before_top5','after_top1','after_top5')} for level in ('N5','N4','N3')}
    output={'dataset':'Synthetic held-shape transformations of local KanjiVG templates, NOT independent human handwriting; templates also used by matcher',
        'seed':20261205,'per_level':args.per_level*2,'filters':'none; no target supplied','model_classes':model['classes_count'],
        'summary':summary,'elapsed_seconds':round(time.perf_counter()-start,2),'rows':rows}
    Path(args.output).write_text(json.dumps(output,ensure_ascii=False,indent=2),encoding='utf-8');print(json.dumps(summary),flush=True)
if __name__=='__main__':main()
