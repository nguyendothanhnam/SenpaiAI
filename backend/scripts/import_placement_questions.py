"""Explicit placement import; drafts by default, --pilot publishes reference-only content."""
import argparse
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.core.database import SessionLocal
from app.services.placement_question_bank import import_demo_n5, bank_snapshots, level_availability
from app.services.placement_bank_import import import_placement_banks, import_pilot_listening, import_authored_listening, BANK_DIR

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dir', type=Path, default=BANK_DIR)
    parser.add_argument('--pilot', action='store_true', help='Publish uncalibrated reference questions (is_demo=True)')
    parser.add_argument('--demo-n5', action='store_true', help='Import the legacy N5 demonstration instead')
    parser.add_argument('--generate-audio', action='store_true', help='Generate original listening WAVs with the local VOICEVOX engine; requires --pilot')
    args = parser.parse_args()
    if args.generate_audio and not args.pilot:
        parser.error('--generate-audio requires --pilot')
    with SessionLocal() as db:
        added = import_demo_n5(db) if args.demo_n5 else import_placement_banks(db, args.dir, args.pilot)
        if args.pilot and not args.demo_n5:
            added += import_pilot_listening(db)
            added += import_authored_listening(db, args.dir, args.generate_audio)
        db.commit()
        print(f'Imported {added} question versions.')
        for row in level_availability(bank_snapshots(db, 'vi')):
            print(row)
