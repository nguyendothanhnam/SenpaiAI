"""Audit every supported class, using synthetic strokes, NOT human handwriting.

Matches the web canvas midpoint smoothing, round caps and 18px export width.
Does not train, access user samples or write database/model files.
"""
import argparse
import base64
import csv
import hashlib
import io
import json
from pathlib import Path
import random
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import torch
from PIL import Image, ImageDraw
from ml.kanji_recognizer import get_model_info, predict_kanji
from app.services.kanji_writing_templates import templates


def canvas_image(strokes):
    points = [p for s in strokes for p in s]
    left, top = min(p[0] for p in points), min(p[1] for p in points)
    w, h = max(p[0] for p in points)-left, max(p[1] for p in points)-top
    scale = 256*.74/max(1, w, h)
    strokes = [[((x-left)*scale+(256-w*scale)/2, (y-top)*scale+(256-h*scale)/2) for x, y in s] for s in strokes]
    image = Image.new('L', (256, 256), 255)
    draw = ImageDraw.Draw(image)
    for stroke in strokes:
        # Sample the same midpoint quadratic curves used by KanjiCanvas.
        path = [stroke[0]]; start = stroke[0]
        for index in range(1, len(stroke)-1):
            control, nxt = stroke[index:index+2]
            end = ((control[0]+nxt[0])/2, (control[1]+nxt[1])/2)
            for i in range(1, 9):
                t = i/8; a = 1-t
                path.append(tuple(a*a*start[k]+2*a*t*control[k]+t*t*end[k] for k in (0, 1)))
            start = end
        path.append(stroke[-1])
        draw.line(path, fill=0, width=18, joint='curve')
        for x, y in (path[0], path[-1]):
            draw.ellipse((x-9, y-9, x+9, y+9), fill=0)
    out = io.BytesIO(); image.save(out, format='PNG')
    return 'data:image/png;base64,'+base64.b64encode(out.getvalue()).decode()


def summary(rows):
    return {'samples': len(rows), **{f'top{k}_correct': sum(r['rank'] is not None and r['rank'] <= k for r in rows) for k in (1, 5)}}


def audit_confirmed(directory, supported):
    """Publish aggregates only. Never export private ink or sample identifiers."""
    rows = []; labels = set(); supported_labels = set()
    for path in sorted(directory.glob('*/metadata.json')):
        try:
            metadata = json.loads(path.read_text(encoding='utf-8'))
        except (OSError, ValueError):
            continue
        label = metadata.get('corrected_kanji'); image = path.parent/'image.png'
        if not label or not image.is_file():
            continue
        labels.add(label)
        in_model = label in supported
        if in_model:
            supported_labels.add(label)
        predictions = predict_kanji('data:image/png;base64,'+base64.b64encode(image.read_bytes()).decode(), top_k=5, augment=True)
        guesses = [p['kanji'] for p in predictions]
        rows.append({'supported': in_model, 'rank': guesses.index(label)+1 if label in guesses else None})
    return {'dataset': 'Existing user-confirmed images, not proven independent of training; too small for population accuracy claims',
            'all': summary(rows), 'supported': summary([r for r in rows if r['supported']]),
            'unsupported_samples': sum(not r['supported'] for r in rows),
            'distinct_labels': len(labels), 'supported_distinct_labels': len(supported_labels)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--confirmed-samples', type=Path, help='Optional local sample folder; publish aggregate scores only')
    args = parser.parse_args()
    torch.set_num_threads(2)
    info = get_model_info()
    if not info['available']:
        raise RuntimeError('CNN is unavailable')
    bank = templates(); rng = random.Random(20261207); rows = []
    start = time.perf_counter()
    for char in info['supported_kanji']:
        if char not in bank:
            continue
        for variant in ('canonical', 'jitter', 'split_lifts'):
            strokes = [[tuple(p) for p in s] for s in bank[char]['normalized']]
            if variant == 'jitter':
                strokes = [[(x+rng.uniform(-.012, .012), y+rng.uniform(-.012, .012)) for x, y in s] for s in strokes]
            elif variant == 'split_lifts':
                strokes = [part for s in strokes for part in (s[:len(s)//2+1], s[len(s)//2:])]
            tick = time.perf_counter()
            predictions = predict_kanji(canvas_image(strokes), top_k=5, augment=True)
            candidates = [p['kanji'] for p in predictions]
            rows.append({'kanji': char, 'level': bank[char]['level'], 'variant': variant,
                         'rank': candidates.index(char)+1 if char in candidates else None,
                         'predictions': candidates, 'ms': round((time.perf_counter()-tick)*1000, 2)})
        if len(rows) % 150 == 0:
            print(f'{len(rows)//3}/{len(info["supported_kanji"])} characters', flush=True)
    per_character = []
    for char in info['supported_kanji']:
        tested = [r for r in rows if r['kanji'] == char]
        if tested:
            canonical = next(r for r in tested if r['variant'] == 'canonical')
            per_character.append({'kanji': char, 'level': bank[char]['level'], 'canonical_rank': canonical['rank'],
                                  'all_top1': all(r['rank'] == 1 for r in tested),
                                  'all_top5': all(r['rank'] is not None for r in tested),
                                  'canonical_predictions': canonical['predictions']})
    model_path = Path(info['model_path'])
    result = {'dataset': 'Synthetic KanjiVG strokes rendered with canvas-like smoothing; NOT held-out human handwriting',
              'seed': 20261207, 'model_sha256': hashlib.sha256(model_path.read_bytes()).hexdigest(),
              'supported_classes': len(info['supported_kanji']), 'tested_classes': len(per_character),
              'missing_templates': [c for c in info['supported_kanji'] if c not in bank],
              'summary': summary(rows), 'canonical': summary([r for r in rows if r['variant'] == 'canonical']),
              'by_level': {level: summary([r for r in rows if r['level'] == level and r['variant'] == 'canonical']) for level in ('N5', 'N4', 'N3')},
              'consistent_top1_characters': sum(r['all_top1'] for r in per_character),
              'consistent_top5_characters': sum(r['all_top5'] for r in per_character),
              'elapsed_seconds': round(time.perf_counter()-start, 2), 'characters': per_character, 'rows': rows}
    if args.confirmed_samples:
        result['confirmed_handwriting'] = audit_confirmed(args.confirmed_samples, set(info['supported_kanji']))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    with args.output.with_suffix('.csv').open('w', encoding='utf-8-sig', newline='') as out:
        writer = csv.writer(out); writer.writerow(['Kanji', 'JLPT', 'Hang_mau_chuan', 'Dung_dau_ca_3_mau', 'Trong_top5_ca_3_mau', 'Du_doan_mau_chuan'])
        for r in per_character:
            writer.writerow([r['kanji'], r['level'], r['canonical_rank'] or 'Ngoai_top5', r['all_top1'], r['all_top5'], ' '.join(r['canonical_predictions'])])
    print(json.dumps({k: v for k, v in result.items() if k not in ('rows', 'characters')}, ensure_ascii=True), flush=True)


if __name__ == '__main__':
    main()
