"""Structural and readiness audit of the original N5-N1 placement banks."""
import argparse
import json
import sys
from collections import Counter
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.core import placement_config as policy


def check_level(level, data, errors):
    counts = Counter()
    seen = set()
    def error(message):
        errors.append(f'[{level}] {message}')
    if not isinstance(data, dict) or data.get('level') != level:
        error('Invalid level/document'); return counts
    for skill in ('vocab', 'kanji', 'grammar'):
        rows = data.get(skill, [])
        if not isinstance(rows, list):
            error(f'{skill}: expected list'); continue
        for i, row in enumerate(rows):
            size = {'vocab': 3, 'kanji': 2, 'grammar': 5}[skill]
            if not isinstance(row, list) or len(row) != size:
                error(f'{skill}:{i}: invalid shape'); continue
            stem = row[0]
            if not isinstance(stem, str) or not stem.strip() or (skill, stem) in seen:
                error(f'{skill}:{i}: empty/duplicate prompt'); continue
            seen.add((skill, stem))
            if skill == 'grammar':
                if stem.count('____') != 1:
                    error(f'{skill}:{i}: expected one blank')
                if not valid_options(row[1], row[2]) or not all(isinstance(v, str) and v.strip() for v in row[3:]):
                    error(f'{skill}:{i}: invalid answer/options/explanation')
            elif not all(isinstance(v, str) and v.strip() for v in row):
                error(f'{skill}:{i}: empty value')
            counts[skill] += 1
        if skill in ('vocab', 'kanji'):
            for position in range(1, {'vocab': 3, 'kanji': 2}[skill]):
                values = [r[position] for r in rows if isinstance(r, list) and len(r) == size and isinstance(r[position], str)]
                if len(values) != len(set(values)):
                    error(f'{skill}: duplicate answers create ambiguous distractors')
    keys = set()
    for passage in data.get('reading', []):
        if not isinstance(passage, dict):
            error('Invalid reading passage'); continue
        key = passage.get('key')
        if not isinstance(key, str) or not key or key in keys or not isinstance(passage.get('text'), str) or len(passage['text']) < 30:
            error('Invalid/duplicate passage key or text')
        keys.add(key if isinstance(key, str) else '')
        for row in passage.get('questions', []):
            if not isinstance(row, list) or len(row) != 3 or not isinstance(row[0], str) or not row[0].strip() or not valid_options(row[1], row[2]):
                error(f'reading:{key}: invalid question')
            else:
                counts['reading'] += 1
    for skill in ('vocab', 'kanji', 'grammar', 'reading'):
        if counts[skill] < policy.MIN_BANK_PER_SKILL:
            error(f'{skill}: {counts[skill]}/{policy.MIN_BANK_PER_SKILL} required')
    return counts


def valid_options(options, answer):
    return isinstance(options, list) and len(options) == 4 and all(isinstance(v, str) and v.strip() for v in options) and len(set(options)) == 4 and answer in options


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dir', type=Path, default=Path(__file__).resolve().parents[1] / 'app/data/placement')
    parser.add_argument('--require-listening', action='store_true', help='Require full five-skill readiness (audio is validated by the runtime importer)')
    args = parser.parse_args()
    errors = []
    for level in policy.LEVELS:
        try:
            data = json.loads((args.dir / f'placement_{level.lower()}.json').read_text(encoding='utf-8'))
            counts = check_level(level, data, errors)
            print(level, dict(counts))
            if args.require_listening:
                errors.append(f'[{level}] No listening content in this written bank; runtime requires valid published audio.')
        except (OSError, ValueError) as exc:
            errors.append(f'[{level}] {exc}')
    for error in errors:
        print(error)
    print(f'{len(errors)} errors. Written content only; this does not certify linguistic calibration or audio readiness.')
    return int(bool(errors))

if __name__ == '__main__':
    raise SystemExit(main())
