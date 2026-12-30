import base64
import json
from io import BytesIO

from PIL import Image
from scripts import audit_all_kanji_cnn as audit


def test_canvas_audit_exports_readable_ink_without_grid_and_centers_input():
    encoded = audit.canvas_image([[(100, 200), (100, 400)], [(100, 300), (200, 300)]])
    image = Image.open(BytesIO(base64.b64decode(encoded.split(',')[1])))
    assert image.size == (256, 256)
    assert image.getpixel((0, 0)) == 255
    assert image.getextrema() == (0, 255)
    assert image.getpixel((128, 128)) == 0


def test_confirmed_audit_separates_unsupported_and_never_exports_private_identifiers(tmp_path, monkeypatch):
    for name, label in [('private-sample-one', '日'), ('private-sample-two', '龍'), ('uncorrected', None)]:
        folder = tmp_path/name; folder.mkdir()
        (folder/'metadata.json').write_text(json.dumps({'corrected_kanji': label, 'user_id': 1234}), encoding='utf-8')
        Image.new('L', (10, 10), 255).save(folder/'image.png')
    calls = []
    def predict(image, **kwargs):
        calls.append(kwargs)
        return [{'kanji': '日', 'confidence': .9}]
    monkeypatch.setattr(audit, 'predict_kanji', predict)
    result = audit.audit_confirmed(tmp_path, {'日'})
    assert result['all'] == {'samples': 2, 'top1_correct': 1, 'top5_correct': 1}
    assert result['supported'] == {'samples': 1, 'top1_correct': 1, 'top5_correct': 1}
    assert result['unsupported_samples'] == 1
    assert result['distinct_labels'] == 2 and result['supported_distinct_labels'] == 1
    assert calls == [{'top_k': 5, 'augment': True}]*2
    exported = json.dumps(result, ensure_ascii=False)
    assert all(s not in exported for s in ('private-sample', 'user_id', '1234', '日', '龍'))


def test_top_five_metric_does_not_count_misses_or_sixth_place_as_correct():
    assert audit.summary([{'rank': 1}, {'rank': 5}, {'rank': 6}, {'rank': None}]) == {'samples': 4, 'top1_correct': 1, 'top5_correct': 2}
