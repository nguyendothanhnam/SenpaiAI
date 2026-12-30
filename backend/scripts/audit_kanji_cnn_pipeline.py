"""Frozen, hash-checked diagnostics. Never trains, promotes, or writes user samples.

prepare -> Chromium Canvas renderer -> evaluate. Synthetic results are NOT a
human handwriting benchmark. An external folder can be added with --external.
"""
from __future__ import annotations
import argparse
import base64
from collections import Counter
import hashlib
import io
import json
from pathlib import Path
import random
import sys
import time

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))
import numpy as np
from PIL import Image, ImageDraw
import torch
from ml.kanji_recognizer import _current_recognizer, preprocess_pil_image
from ml.train_kanji_model import crop_center_resize, image_to_tensor


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def encode(image):
    buf = io.BytesIO(); image.save(buf, format='PNG')
    return 'data:image/png;base64,' + base64.b64encode(buf.getvalue()).decode()


def prepare(output):
    from app.services.kanji_writing_templates import comparison_templates
    bank = comparison_templates()
    pairs = set('土士日目未末人入牛午木本大犬')
    rows = []
    for char in sorted(bank):
        code = ord(char)
        split = 'dev' if int(hashlib.sha256(char.encode()).hexdigest(), 16) % 4 == 0 else 'test'
        variants = ['normal']
        if char in pairs or code % 7 == 0:
            variants += ['small', 'shift', 'tilt', 'jitter', 'thin', 'thick', 'missing_stroke']
        for variant in variants:
            rng = random.Random(code)
            strokes = []
            size = 210 if variant == 'small' else 504
            offset = 20 if variant == 'shift' else (720-size)/2
            pressure = .01 if variant == 'thin' else (1 if variant == 'thick' else .5)
            for stroke in bank[char]['normalized']:
                points = []
                for x, y in stroke:
                    if variant == 'tilt':
                        a = np.deg2rad(10); x, y = .5+(x-.5)*np.cos(a)-(y-.5)*np.sin(a), .5+(x-.5)*np.sin(a)+(y-.5)*np.cos(a)
                    if variant == 'jitter':
                        x += rng.uniform(-.012, .012); y += rng.uniform(-.012, .012)
                    points.append({'x': float(offset+x*size), 'y': float(offset+y*size), 'pressure': pressure})
                strokes.append(points)
            if variant == 'missing_stroke':
                strokes = strokes[:-1]
                if not strokes: continue
            rows.append({'id': f'{code:05x}-{variant}', 'label': char, 'split': split,
                         'variant': variant, 'source': 'synthetic_kanjivg_actual_canvas', 'strokes': strokes})
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(rows, ensure_ascii=False), encoding='utf-8')
    print(json.dumps({'prepared': len(rows), 'fixtures_sha256': digest(output)}))


def metrics(rows, key):
    if not rows: return {'n': 0}
    actual = Counter(r['label'] for r in rows)
    predicted = Counter(r[key][0]['kanji'] for r in rows if r[key])
    tp = Counter(r['label'] for r in rows if r[key] and r[key][0]['kanji'] == r['label'])
    # Macro F1 over ground-truth classes; absent supported classes are not scored.
    f1 = np.mean([2*tp[c]/(actual[c]+predicted[c]) for c in actual])
    ms = [r[key+'_ms'] for r in rows]
    confidence = [r[key][0]['confidence'] for r in rows if r[key]]
    errors = [r for r in rows if r[key] and r[key][0]['kanji'] != r['label']]
    confusions = Counter((r['label'], r[key][0]['kanji']) for r in errors)
    calibration = []
    for lower in np.arange(0,1,.1):
        group = [r for r in rows if r[key] and lower <= r[key][0]['confidence'] < lower+.1+1e-12]
        if group:
            calibration.append({'n':len(group),'confidence':float(np.mean([r[key][0]['confidence'] for r in group])),
                                'accuracy':sum(r[key][0]['kanji']==r['label'] for r in group)/len(group)})
    return {'n': len(rows), 'classes': len(actual),
            **{f'top{k}': sum(r['label'] in [p['kanji'] for p in r[key][:k]] for r in rows)/len(rows) for k in (1,3,5)},
            'macro_f1_present_classes': float(f1), 'mean_confidence': float(np.mean(confidence)) if confidence else None,
            'high_confidence_errors_ge_0.9': sum(r[key][0]['confidence'] >= .9 for r in errors),
            'errors_above_ui_threshold_0.65': sum(r[key][0]['confidence'] >= .65 for r in errors),
            'ece_10_bins': sum(b['n']*abs(b['confidence']-b['accuracy']) for b in calibration)/len(rows),
            'reliability_bins':calibration,
            'latency_ms_mean': float(np.mean(ms)), 'latency_ms_p50': float(np.median(ms)), 'latency_ms_p95': float(np.percentile(ms,95)),
            'confusions': [{'actual':a,'predicted':b,'count':n} for (a,b),n in confusions.most_common()],
            'worst_classes': [{'label':c,'n':actual[c],'correct':tp[c]} for c in sorted(actual,key=lambda c:tp[c]/actual[c])[:20]]}


def evaluate(manifest_path, output, external=None):
    torch.set_num_threads(2)
    torch.manual_seed(42)
    model = _current_recognizer()
    assert model.available
    artifacts = {str(p.relative_to(BACKEND)): digest(p) for p in (model.model_path, model.label_map_path)}
    labels = model.index_to_label
    assert set(labels) == set(range(len(labels))) and len(set(labels.values())) == len(labels)
    manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from app.api.kanji import router
    app = FastAPI(); app.include_router(router)
    client = TestClient(app)
    output.mkdir(parents=True, exist_ok=True)
    snapshots = output/'snapshots'; snapshots.mkdir(exist_ok=True)
    source_rows = list(manifest['rows'])
    real_inventory = []
    for meta in sorted((BACKEND/'ml/user_samples').glob('*/metadata.json')):
        m = json.loads(meta.read_text(encoding='utf-8'))
        real_inventory.append({'id':meta.parent.name,'label':m.get('corrected_kanji'),'predicted':m.get('predicted_kanji'),'source':m.get('source')})
        if m.get('corrected_kanji'):
            image_path = (meta.parent/'image.png').resolve()
            source_rows.append({'id':meta.parent.name,'label':m['corrected_kanji'],'source':'user_corrected_not_proven_held_out', 'variant':'real','split':'diagnostic', 'baseline':str(image_path),'scaled':str(image_path), 'baseline_sha256':digest(image_path),'scaled_sha256':digest(image_path)})
    if external:
        for p in sorted(external.glob('*/*')):
            if p.suffix.lower() in {'.png','.jpg','.jpeg','.bmp'}:
                source_rows.append({'id':'external-'+digest(p)[:16], 'label':p.parent.name,'source':'external_independence_requires_provenance','variant':'real','split':'external','baseline':str(p.resolve()),'scaled':str(p.resolve()),'baseline_sha256':digest(p),'scaled_sha256':digest(p)})
    # Warm up all measured paths; latency includes PNG decode, preprocessing and CNN.
    warm = encode(Image.open(manifest_path.parent/manifest['rows'][0]['baseline']))
    for _ in range(3): model.predict(warm, augment=True)
    rows = []; mismatches = []; parity = []
    for i, source in enumerate(source_rows):
        row = {k:v for k,v in source.items() if k not in ('baseline','scaled')}
        for name in ('baseline','scaled'):
            p = manifest_path.parent/source[name]
            if source.get(name+'_sha256'): assert digest(p) == source[name+'_sha256'], f'Changed fixture: {p}'
            image = Image.open(p)
            png = encode(image)
            tensor = preprocess_pil_image(image)
            train = image_to_tensor(crop_center_resize(image.convert('L'))).unsqueeze(0)
            if name == 'baseline': parity.append({'id':source['id'],'mean_abs_delta': float((train-tensor).abs().mean())})
            # Save all before/after pairs, using white ink on black for tensor files.
            image.save(snapshots/(source['id']+'-'+name+'-before.png'))
            Image.fromarray((tensor[0,0].numpy()*255).astype('uint8')).save(snapshots/(source['id']+'-'+name+'-tensor.png'))
            start = time.perf_counter(); prediction = model.predict(png, augment=True)
            row[name] = prediction; row[name+'_ms'] = (time.perf_counter()-start)*1000
            if name == 'baseline':
                start = time.perf_counter(); row['single'] = model.predict(png, augment=False); row['single_ms'] = (time.perf_counter()-start)*1000
                start = time.perf_counter(); response = client.post('/kanji/recognize',json={'image_data':png,'cnn_only':True})
                row['api_ms'] = (time.perf_counter()-start)*1000
                assert response.status_code == 200
                body = response.json(); row['api'] = [{'kanji':p['kanji'],'confidence':p['confidence']} for p in body['predictions']]
                if row['api'] != prediction: mismatches.append(source['id'])
                # Direct forward pass on the same tensor must equal default predict.
                if tensor.sum().item() > 0:
                    with torch.inference_mode():
                        probs = torch.softmax(model.model(tensor),1)[0]
                    assert [labels[k] for k in probs.topk(5).indices.tolist()] == [p['kanji'] for p in row['single']]
                else:
                    assert row['single'] == []
        rows.append(row)
        if (i+1)%100 == 0: print(f'evaluated {i+1}/{len(source_rows)}',flush=True)
    edge = []
    latin = Image.new('L',(256,256),255)
    ImageDraw.Draw(latin).text((70,50),'A',fill=0,font_size=150)
    dot = Image.new('L',(256,256),255); ImageDraw.Draw(dot).ellipse((120,120,125,125),fill=0)
    noise = Image.fromarray(np.random.default_rng(42).integers(0,256,(256,256),dtype=np.uint8))
    for name,image in [('white_blank',Image.new('L',(256,256),255)),('transparent_blank',Image.new('RGBA',(256,256),(0,0,0,0))),('black_blank',Image.new('L',(256,256),0)),('latin_A',latin),('single_dot',dot),('random_noise',noise)]:
        body = client.post('/kanji/recognize',json={'image_data':encode(image),'cnn_only':True}).json()
        edge.append({'case':name,'success':body['success'],'predictions':body['predictions'],'message':body['message']})
    for name,png in [('invalid_base64','bad!'),('corrupt_png','data:image/png;base64,dGVzdA==')]:
        response = client.post('/kanji/recognize',json={'image_data':png,'cnn_only':True})
        edge.append({'case':name,'status':response.status_code,'body':response.json()})
    summary = {}
    for split in ('dev','test','diagnostic','external'):
        selected = [r for r in rows if r['split']==split and r['label'] in labels.values() and r['variant']!='missing_stroke']
        summary[split] = {k:metrics(selected,k) for k in ('baseline','scaled','single','api')}
    by_variant = {v:{k:metrics([r for r in rows if r['split']=='test' and r['variant']==v and r['label'] in labels.values()],k) for k in ('baseline','scaled','single')} for v in sorted(set(r['variant'] for r in rows))}
    pairs = {pair:{c:{k:metrics([r for r in rows if r['label']==c and r['variant']!='missing_stroke'],k) for k in ('baseline','scaled','single')} for c in pair} for pair in ('土士','日目','未末','人入','牛午','木本','大犬')}
    # Decision uses development shapes only. Test is only a report, never a selector.
    chosen = max(('baseline','scaled'),key=lambda k:summary['dev'][k].get('top1',0))
    confusion = np.zeros((len(labels),len(labels)),dtype=np.int64)
    inverse = {c:i for i,c in labels.items()}
    for r in rows:
        if r['split']=='test' and r['variant']!='missing_stroke' and r['label'] in inverse and r['baseline']:
            confusion[inverse[r['label']],inverse[r['baseline'][0]['kanji']]] += 1
    np.save(output/'confusion_matrix.npy',confusion)
    (output/'confusion_labels.json').write_text(json.dumps(labels,ensure_ascii=False),encoding='utf-8')
    assert artifacts == {str(p.relative_to(BACKEND)):digest(p) for p in (model.model_path,model.label_map_path)}, 'Artifacts changed during audit'
    report = {'limitations':['Synthetic Canvas shapes are not independent human handwriting.','Corrected user samples may have participated in training; no writer IDs or split manifest available.','API uses actual FastAPI router/TestClient, excludes production auth/proxy and network latency.','Canvas renderer executes actual functions in Chromium; full React app is tested separately with mocks.'],
              'artifacts_sha256':artifacts,'manifest_sha256':digest(manifest_path),'canvas_source_sha256':manifest['source_sha256'],'browser':manifest['browser'],
              'recognizer_source_sha256':digest(BACKEND/'ml/kanji_recognizer.py'),
              'runtime':{'torch':torch.__version__,'threads':torch.get_num_threads(),'device':model.device},
              'model_info':model.info(),'summary':summary,'by_variant_test':by_variant,'confusable_pairs':pairs,'dev_selected_candidate':chosen,
              'api_model_mismatches':mismatches,'preprocessing_parity':parity,'edge_cases':edge,'user_inventory':real_inventory,
              'unsupported_rows':[r['id'] for r in rows if r['label'] not in inverse], 'rows':rows}
    (output/'results.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps({'summary':{s:{k:{m:v for m,v in stats.items() if m not in ('confusions','worst_classes')} for k,stats in ks.items()} for s,ks in summary.items()},'dev_selected':chosen,'api_mismatches':len(mismatches)},ensure_ascii=True))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode',choices=['prepare','evaluate'])
    parser.add_argument('--output',type=Path,required=True)
    parser.add_argument('--manifest',type=Path)
    parser.add_argument('--external',type=Path)
    args = parser.parse_args()
    if args.mode == 'prepare': prepare(args.output)
    else:
        if not args.manifest: parser.error('--manifest is required')
        evaluate(args.manifest,args.output,args.external)


if __name__ == '__main__': main()
