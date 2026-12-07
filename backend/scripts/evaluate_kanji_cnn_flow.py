"""Reproducible synthetic diagnostic; NOT a human handwriting benchmark.

No user samples, model weights or database records are written.
"""
import argparse
import base64
import io
import json
from pathlib import Path
import random
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import torch
from PIL import Image, ImageDraw
from ml.kanji_recognizer import predict_kanji
from app.models.schemas import KanjiRecognitionRequest
from app.services.kanji_lookup_recognition import recognize_lookup
from app.services.kanji_writing_templates import templates


def encode(strokes, width):
    image = Image.new('L', (256, 256), 255)
    draw = ImageDraw.Draw(image)
    for stroke in strokes:
        draw.line([(p['x'], p['y']) for p in stroke], fill=0, width=width)
    buf = io.BytesIO()
    image.save(buf, format='PNG')
    return 'data:image/png;base64,' + base64.b64encode(buf.getvalue()).decode()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', required=True)
    parser.add_argument('--per-level', type=int, default=20)
    args = parser.parse_args()
    torch.set_num_threads(2)
    rng = random.Random(20261206)
    bank = templates()
    rows = []
    for level in ('N5', 'N4', 'N3'):
        for char in rng.sample(sorted(k for k, v in bank.items() if v['level'] == level), args.per_level):
            for variant in ('normal', 'shuffled_jitter', 'split_strokes'):
                strokes = [[{'x': 33+x*190, 'y': 33+y*190} for x, y in s] for s in bank[char]['normalized']]
                if variant == 'shuffled_jitter':
                    for stroke in strokes:
                        for p in stroke:
                            p['x'] += rng.uniform(-2, 2)
                            p['y'] += rng.uniform(-2, 2)
                    strokes = [list(reversed(s)) for s in reversed(strokes)]
                elif variant == 'split_strokes':
                    # The same visible ink, but more pointer lifts. Free lookup
                    # must classify the glyph rather than grade stroke count.
                    strokes = [part for s in strokes for part in (s[:len(s)//2+1], s[len(s)//2:])]
                png = encode(strokes, 18)
                raw = predict_kanji(png, top_k=20)
                before = recognize_lookup(KanjiRecognitionRequest(lookup_mode=True, strokes=strokes), raw)
                row = {'kanji': char, 'level': level, 'variant': variant, 'hybrid': [r.kanji for r in before.predictions[:5]]}
                for width in (6, 10, 18):
                    start = time.perf_counter()
                    row[f'cnn_width{width}'] = [r['kanji'] for r in predict_kanji(encode(strokes, width), top_k=5)]
                    row[f'ms_width{width}'] = round((time.perf_counter()-start)*1000, 2)
                start = time.perf_counter()
                row['cnn_augmented'] = [r['kanji'] for r in predict_kanji(png, top_k=5, augment=True)]
                row['ms_augmented'] = round((time.perf_counter()-start)*1000, 2)
                rows.append(row)
        print(level, 'complete', flush=True)
    summary = {level: {name: {f'top{k}': round(sum(r['kanji'] in r[name][:k] for r in rows if r['level'] == level)/sum(r['level'] == level for r in rows)*100, 2) for k in (1, 5)} for name in ('hybrid', 'cnn_width6', 'cnn_width10', 'cnn_width18', 'cnn_augmented')} for level in ('N5', 'N4', 'N3')}
    by_variant = {variant: {name: {f'top{k}': round(sum(r['kanji'] in r[name][:k] for r in rows if r['variant'] == variant)/sum(r['variant'] == variant for r in rows)*100, 2) for k in (1, 5)} for name in ('hybrid', 'cnn_width18', 'cnn_augmented')} for variant in ('normal', 'shuffled_jitter', 'split_strokes')}
    report = {'dataset': 'Synthetic KanjiVG shapes with seeded transformations; templates overlap geometry matcher; NOT independent human handwriting', 'seed': 20261206, 'summary': summary, 'by_variant': by_variant, 'rows': rows}
    Path(args.output).write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(summary))
    print(json.dumps(by_variant))


if __name__ == '__main__':
    main()
