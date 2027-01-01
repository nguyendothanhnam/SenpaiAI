import hashlib
import json
from shutil import copy2
from collections import Counter
from pathlib import Path
from app.services.minigame_learning import words, canonical
from app.services.minigame_assets import CATALOG, DATA_DIR, LICENSE, ROOM_CONFIG, ROOM_CONFIG_B, STROKES, source_bytes, verify_bundle
import pytest


def test_packaged_words_match_shared_catalog_and_keep_every_existing_n3_word():
    root = Path(__file__).resolve().parents[2]
    path = root / 'shared-games/catalog.json'
    if not path.is_file():
        assert len(verify_bundle()['words']) == 512
        return
    raw = source_bytes(path)
    packaged = json.loads((root / 'backend/app/data/minigame_words.json').read_text(encoding='utf-8'))
    assert packaged['sha256'] == hashlib.sha256(raw).hexdigest()
    assert packaged['words'] == json.loads(raw)['words']
    assert packaged['kanji'] == json.loads(raw)['kanji']
    assert packaged['strokeMetadata'] == json.loads(raw)['strokeMetadata']
    assert source_bytes(DATA_DIR / STROKES) == source_bytes(root / 'shared-games/stroke-catalog.json')
    assert source_bytes(DATA_DIR / LICENSE) == source_bytes(root / 'shared-games/KANJIVG_LICENSE.md')
    assert source_bytes(DATA_DIR / ROOM_CONFIG) == source_bytes(root / 'shared-games/room-phase-a.json')
    assert source_bytes(DATA_DIR / ROOM_CONFIG_B) == source_bytes(root / 'shared-games/room-phase-b.json')
    assert Counter(word['level'] for word in packaged['words']) == {'N5':75,'N4':70,'N3':367}


def test_backend_package_detects_corrupt_glyphs_without_shared_sources(tmp_path):
    for name in (CATALOG, STROKES, LICENSE, ROOM_CONFIG, ROOM_CONFIG_B):
        copy2(DATA_DIR / name, tmp_path / name)
    assert len(verify_bundle(tmp_path)['strokeMetadata']) == 612
    with (tmp_path / STROKES).open('ab') as output:
        output.write(b' ')
    with pytest.raises(ValueError, match="recorded hashes"):
        verify_bundle(tmp_path)


def test_new_n5_n4_words_are_recognized_by_learning_and_review_api_without_relabeling():
    for level, count in [('N5',75),('N4',70)]:
        selected = [word for word in words().values() if word['level'] == level]
        assert len(selected) == count
        for word in selected:
            result = canonical('word', word['id'])
            assert result['level'] == level and result['label'] == word['word']
            assert result['reading'] == word['reading'] and result['meaning']
