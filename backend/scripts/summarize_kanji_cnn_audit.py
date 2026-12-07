"""Package measured audit evidence and check regression against a frozen run."""
import argparse
import gzip
import hashlib
import json
from pathlib import Path
import shutil
import zipfile

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from audit_kanji_cnn_pipeline import metrics


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--run',type=Path,required=True)
    parser.add_argument('--output',type=Path,required=True)
    args = parser.parse_args()
    run,out = args.run,args.output
    out.mkdir(parents=True,exist_ok=True)
    before = json.loads((run/'baseline/results.json').read_text(encoding='utf-8'))
    after = json.loads((run/'after/results.json').read_text(encoding='utf-8'))
    assert before['manifest_sha256'] == after['manifest_sha256']
    assert before['artifacts_sha256'] == after['artifacts_sha256']
    assert [r['id'] for r in before['rows']] == [r['id'] for r in after['rows']]
    changed = [a['id'] for a,b in zip(before['rows'],after['rows']) if any(a[k]!=b[k] for k in ('baseline','scaled','single','api'))]
    assert not changed, f'Nonblank regression: {changed}'
    for report in (before,after):
        for split in ('dev','test','diagnostic','external'):
            selected = [r for r in report['rows'] if r['split']==split and r['label'] in report['model_info']['supported_kanji'] and r['variant']!='missing_stroke']
            report['summary'][split] = {k:metrics(selected,k) for k in ('baseline','scaled','single','api')}
    candidates = []
    for row in after['rows']:
        if row['split']=='test' and row['variant']!='missing_stroke' and row['label'] in after['model_info']['supported_kanji']:
            a,b = row['baseline'][0]['kanji']==row['label'],row['scaled'][0]['kanji']==row['label']
            if a!=b: candidates.append({'id':row['id'],'label':row['label'],'baseline_correct':a,'scaled_correct':b})
    dataset = json.loads((run/'dataset.json').read_text(encoding='utf-8'))
    summary = {'before':{k:v for k,v in before.items() if k not in ('rows','preprocessing_parity','user_inventory')},
               'after':{k:v for k,v in after.items() if k not in ('rows','preprocessing_parity','user_inventory')},
               'regression':{'unchanged_nonblank_predictions':len(after['rows']),'changed_ids':changed,'same_model_and_labels':True},
               'candidate_flips':candidates,'dataset':{k:v for k,v in dataset.items() if k not in ('inspection','class_counts')},
               'max_training_inference_tensor_delta_on_canvas':max(r['mean_abs_delta'] for r in after['preprocessing_parity']),
               'raw_user_labels_require_review':after['user_inventory']}
    (out/'metrics.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2),encoding='utf-8')
    for name,report in [('before',before),('after',after)]:
        with gzip.open(out/(name+'.json.gz'),'wt',encoding='utf-8') as f: json.dump(report,f,ensure_ascii=False)
    with gzip.open(out/'dataset.json.gz','wt',encoding='utf-8') as f: json.dump(dataset,f,ensure_ascii=False)
    with zipfile.ZipFile(out/'frozen_canvas.zip','w',zipfile.ZIP_DEFLATED) as z:
        for p in sorted((run/'canvas-run2').glob('*.png')): z.write(p,p.name)
        z.write(run/'canvas-run2/manifest.json','manifest.json')
    matrix = np.load(run/'after/confusion_matrix.npy')
    np.savez_compressed(out/'confusion_matrix.npz',matrix=matrix)
    shutil.copyfile(run/'after/confusion_labels.json',out/'confusion_labels.json')
    shutil.copyfile(run/'KanjiCanvas.before.jsx',out/'KanjiCanvas.baseline.jsx')
    font_path = Path('C:/Windows/Fonts/msgothic.ttc')
    font = ImageFont.truetype(str(font_path),16) if font_path.exists() else ImageFont.load_default()
    pairs = ['土士','日目','未末','人入','牛午','木本','大犬']
    sheet = Image.new('RGB',(960,len(pairs)*154+40),'#eeeeee'); draw = ImageDraw.Draw(sheet)
    draw.text((8,8),'Baseline PNG / CNN tensor / candidate PNG / candidate tensor',fill='black',font=font)
    for y,pair in enumerate(pairs):
        for j,char in enumerate(pair):
            x=j*480; top=40+y*154
            draw.text((x+8,top),char,fill='black',font=font)
            for n,(mode,suffix) in enumerate([('baseline','before'),('baseline','tensor'),('scaled','before'),('scaled','tensor')]):
                p=run/'after/snapshots'/f'{ord(char):05x}-normal-{mode}-{suffix}.png'
                if p.exists(): sheet.paste(Image.open(p).convert('RGB').resize((112,112)),(x+8+n*118,top+24))
    sheet.save(out/'canvas_preprocessing.png')
    review = Image.new('RGB',(1024,320),'white'); draw = ImageDraw.Draw(review)
    for j,row in enumerate(r for r in after['rows'] if r['split']=='diagnostic'):
        draw.text((j*256+8,8),'Saved label '+row['label'],fill='black',font=font)
        p=run/'after/snapshots'/(row['id']+'-baseline-before.png')
        review.paste(Image.open(p).convert('RGB').resize((240,240)),(j*256+8,40))
        draw.text((j*256+8,286),'CNN '+row['baseline'][0]['kanji'],fill='black',font=font)
    review.save(out/'user_label_review.png')
    hashes = {p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in out.iterdir() if p.is_file() and p.name!='sha256.json'}
    (out/'sha256.json').write_text(json.dumps(hashes,indent=2),encoding='utf-8')
    print(json.dumps({'regression':summary['regression'],'files':len(hashes),'output':str(out)}))


if __name__ == '__main__': main()
