"""Build or verify the checked minigame package for backend-only deployments."""

import argparse
import json
from pathlib import Path
import sys

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))

from app.services.minigame_assets import (
    CATALOG, DATA_DIR, LICENSE, ROOM_CONFIG, ROOM_CONFIG_B, STROKES, catalog_payload, checksum, payload_checksum, source_bytes,
    verify_assets, verify_bundle,
)


def expected_files(source):
    raw_catalog = source_bytes(source / "catalog.json")
    strokes = source_bytes(source / "stroke-catalog.json")
    license_text = source_bytes(source / "KANJIVG_LICENSE.md")
    room_config = source_bytes(source / "room-phase-a.json")
    room_config_b = source_bytes(source / "room-phase-b.json")
    data = catalog_payload(json.loads(raw_catalog))
    data.update(
        source="SenpaiAI shared-games/catalog.json",
        sha256=checksum(raw_catalog),
        payload_sha256=payload_checksum(data),
        strokes_sha256=checksum(strokes),
        stroke_license_sha256=checksum(license_text),
        room_config_sha256=checksum(room_config),
        room_config_b_sha256=checksum(room_config_b),
    )
    verify_assets(data, strokes, license_text)
    payload = (json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    return {STROKES: strokes, LICENSE: license_text, ROOM_CONFIG: room_config, ROOM_CONFIG_B: room_config_b, CATALOG: payload}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--check", action="store_true", help="Compare the package with shared-games in the host checkout")
    modes.add_argument("--verify-bundled", action="store_true", help="Verify the package using only files inside backend")
    args = parser.parse_args()

    try:
        if not args.verify_bundled:
            files = expected_files(BACKEND.parent / "shared-games")
            for name, expected in files.items():
                target = DATA_DIR / name
                if args.check:
                    if not target.is_file() or source_bytes(target) != expected:
                        raise ValueError(f"{name} is stale. Run python backend/scripts/sync_minigame_catalog.py from the checkout.")
                else:
                    temporary = target.with_suffix(target.suffix + ".sync-tmp")
                    temporary.write_bytes(expected)
                    temporary.replace(target)
        data = verify_bundle()
    except (OSError, ValueError, KeyError) as error:
        parser.exit(1, f"Minigame catalog: {error}\n")
    print(f"Minigame catalog verified: {len(data['kanji'])} kanji, {len(data['words'])} words, "
          f"{len(data['strokeMetadata'])} stroke glyphs")


if __name__ == "__main__":
    main()
