"""Hash every training file; inspect a deterministic sample per class. Read-only."""
import argparse
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
import sys

import numpy as np
from PIL import Image, ImageDraw


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dataset',type=Path,required=True)
    parser.add_argument('--output',type=Path,required=True)
    args = parser.parse_args()
    counts = Counter(); hashes = defaultdict(list); corrupt = []; blanks = []; inspected = []
    for directory in sorted(p for p in args.dataset.iterdir() if p.is_dir()):
        files = sorted(p for p in directory.rglob('*') if p.suffix.lower() in {'.png','.jpg','.jpeg','.bmp','.webp'})
        counts[directory.name] = len(files)
        for p in files:
            hashes[hashlib.sha256(p.read_bytes()).hexdigest()].append(str(p.relative_to(args.dataset)))
        # Decode first and last examples in every class, not all 214k images.
        for p in dict.fromkeys(files[:1]+files[-1:]):
            try:
                with Image.open(p) as im:
                    im.load(); a = np.asarray(im.convert('L'))
                    if a.min() == a.max(): blanks.append(str(p.relative_to(args.dataset)))
                    inspected.append({'path':str(p.relative_to(args.dataset)), 'size':im.size,'mode':im.mode,'ink_fraction':float((a<245).mean())})
            except (OSError,ValueError) as error:
                corrupt.append({'path':str(p),'error':str(error)})
        if len(counts)%100 == 0: print(f'hashed {len(counts)} classes',flush=True)
    duplicate_groups = [paths for paths in hashes.values() if len(paths)>1]
    cross_label = [paths for paths in duplicate_groups if len({Path(p).parts[0] for p in paths})>1]
    report = {'dataset':str(args.dataset),'n':sum(counts.values()),'class_counts':dict(counts),
              'min_per_class':min(counts.values()),'max_per_class':max(counts.values()),
              'unique_file_hashes':len(hashes),'duplicate_groups':duplicate_groups,
              'cross_label_duplicate_groups':cross_label,'decoded_samples':len(inspected),'corrupt_sampled':corrupt,'blank_sampled':blanks,
              'inspection':inspected,'limitations':['Byte hash detects exact duplicate files, not visually equivalent re-encodings.', 'Only two images per class decoded; labels not reviewed by a human expert.', 'No historical split manifest or writer/font group identifiers; historical leakage cannot be disproved.']}
    args.output.parent.mkdir(parents=True,exist_ok=True)
    args.output.write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps({k:v for k,v in report.items() if k not in ('class_counts','inspection','duplicate_groups','cross_label_duplicate_groups')},ensure_ascii=True))


if __name__ == '__main__': main()
