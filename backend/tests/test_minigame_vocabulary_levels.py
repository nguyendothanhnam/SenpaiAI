import hashlib
import json
from collections import Counter
from pathlib import Path
from app.services.minigame_learning import words, canonical


def test_packaged_words_match_shared_catalog_and_keep_every_existing_n3_word():
    root = Path(__file__).resolve().parents[2]
    raw = (root / 'shared-games/catalog.json').read_bytes()
    packaged = json.loads((root / 'backend/app/data/minigame_words.json').read_text(encoding='utf-8'))
    assert packaged['sha256'] == hashlib.sha256(raw).hexdigest()
    assert packaged['words'] == json.loads(raw)['words']
    assert Counter(word['level'] for word in packaged['words']) == {'N5':75,'N4':70,'N3':367}


def test_new_n5_n4_words_are_recognized_by_learning_and_review_api_without_relabeling():
    for level, count in [('N5',75),('N4',70)]:
        selected = [word for word in words().values() if word['level'] == level]
        assert len(selected) == count
        for word in selected:
            result = canonical('word', word['id'])
            assert result['level'] == level and result['label'] == word['word']
            assert result['reading'] == word['reading'] and result['meaning']
