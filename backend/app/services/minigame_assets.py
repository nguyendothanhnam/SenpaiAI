"""Read and verify minigame assets shipped inside the backend directory."""

from functools import lru_cache
from hashlib import sha256
import json
from pathlib import Path

DATA_DIR = Path(__file__).resolve().parents[1] / "data"
CATALOG = "minigame_words.json"
STROKES = "minigame_strokes.json"
LICENSE = "minigame_strokes_LICENSE.md"
ROOM_CONFIG = "room_phase_a.json"
ROOM_CONFIG_B = "room_phase_b.json"
COLLECTIONS = ("kanji", "words", "strokeMetadata")


def source_bytes(path):
    # Git checkouts may materialize these text files with CRLF on Windows.
    return path.read_bytes().replace(b"\r\n", b"\n")


def checksum(raw):
    return sha256(raw).hexdigest()


def catalog_payload(data):
    return {key: data[key] for key in COLLECTIONS}


def payload_checksum(data):
    return checksum(json.dumps(catalog_payload(data), ensure_ascii=False, sort_keys=True,
                               separators=(",", ":")).encode("utf-8"))


@lru_cache(maxsize=1)
def minigame_catalog():
    return json.loads(source_bytes(DATA_DIR / CATALOG))


@lru_cache(maxsize=1)
def minigame_strokes():
    return json.loads(source_bytes(DATA_DIR / STROKES))["glyphs"]


def verify_bundle(data_dir=DATA_DIR):
    data = json.loads(source_bytes(data_dir / CATALOG))
    raw_strokes = source_bytes(data_dir / STROKES)
    raw_license = source_bytes(data_dir / LICENSE)
    if data.get("room_config_sha256") != checksum(source_bytes(data_dir / ROOM_CONFIG)):
        raise ValueError("Packaged room game configuration does not match its recorded hash")
    if data.get("room_config_b_sha256") != checksum(source_bytes(data_dir / ROOM_CONFIG_B)):
        raise ValueError("Packaged phase B room configuration does not match its recorded hash")
    return verify_assets(data, raw_strokes, raw_license)


def verify_assets(data, raw_strokes, raw_license):
    if (data.get("payload_sha256") != payload_checksum(data)
            or data.get("strokes_sha256") != checksum(raw_strokes)
            or data.get("stroke_license_sha256") != checksum(raw_license)):
        raise ValueError("Packaged minigame assets do not match their recorded hashes")
    strokes = json.loads(raw_strokes)
    if not raw_license.strip() or strokes.get("license") != "CC BY-SA 3.0":
        raise ValueError("Packaged stroke data is missing its KanjiVG license")
    levels = {"N5", "N4", "N3", "N2", "N1"}
    for key in ("kanji", "words"):
        rows = data[key]
        if not rows or len({row["id"] for row in rows}) != len(rows) or any(row["level"] not in levels for row in rows):
            raise ValueError(f"Invalid minigame catalog collection: {key}")
    glyphs = strokes["glyphs"]
    metadata = [{"id": glyph["id"], "level": glyph["level"], "count": len(glyph["paths"])} for glyph in glyphs]
    kanji_levels = {item["id"]: item["level"] for item in data["kanji"]}
    glyph_levels = {item["id"]: item["level"] for item in metadata}
    if (metadata != data["strokeMetadata"] or glyph_levels != kanji_levels or len(glyphs) != len(glyph_levels)
            or any(not item["count"] for item in metadata)):
        raise ValueError("Stroke glyphs do not match the catalog metadata")
    return data
