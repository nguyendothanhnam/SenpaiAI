import base64
from io import BytesIO
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw
import pytest
import torch

from app.api.kanji import router
from app.models.schemas import KanjiRecognitionRequest
from app.services.kanji_recognition_service import kanji_recognition_service as service
from ml.kanji_recognizer import KanjiRecognizer


@pytest.fixture
def cnn():
    with patch('app.services.kanji_recognition_service.get_model_info', return_value={'available': True}), \
         patch('app.services.kanji_recognition_service.predict_kanji', return_value=[{'kanji': '日', 'confidence': .51}, {'kanji': '目', 'confidence': .49}]) as predict, \
         patch('app.services.kanji_recognition_service.kanji_sample_store.save_sample') as save:
        yield predict, save


def test_cnn_route_ignores_stroke_count_level_and_target_and_never_saves(cnn):
    predict, save = cnn
    app = FastAPI(); app.include_router(router)
    response = TestClient(app).post('/kanji/recognize', json={
        'cnn_only': True, 'lookup_mode': True, 'image_data': 'png',
        'target_kanji': '目', 'expected_strokes': 50, 'jlpt_level': 'N1',
        'strokes': [[{'x': 1, 'y': 1}]] * 7,
    })
    assert response.status_code == 200
    result = response.json()
    assert result['engine'] == 'kanji-cnn-v1' and result['score_kind'] == 'cnn_score'
    assert result['predictions'][0]['kanji'] == '日'
    assert result['predictions'][0]['confidence'] == .51
    assert result['predictions'][0]['model_confidence'] == .51
    assert result['predictions'][0]['geometry_score'] is None
    assert result['low_confidence'] and result['sample_id'] is None
    predict.assert_called_once_with('png', top_k=5, augment=True)
    save.assert_not_called()


def test_cnn_missing_model_never_falls_back_to_geometry(cnn):
    predict, save = cnn
    with patch('app.services.kanji_recognition_service.get_model_info', return_value={'available': False}):
        result = service.recognize(KanjiRecognitionRequest(cnn_only=True, image_data='png'))
    assert not result.success and result.predictions == []
    predict.assert_not_called(); save.assert_not_called()


@pytest.mark.parametrize('error', ['empty_canvas', 'invalid_or_empty_image'])
def test_cnn_bad_image_has_no_candidates_or_saved_samples(cnn, error):
    predict, save = cnn; predict.return_value = []
    with patch('app.services.kanji_recognition_service.get_recognition_error', return_value=error):
        result = service.recognize(KanjiRecognitionRequest(cnn_only=True))
    assert not result.success and result.predictions == []
    save.assert_not_called()


def test_cnn_inference_failure_is_safe_and_retryable(cnn):
    predict, save = cnn; predict.side_effect = RuntimeError('model failed')
    result = service.recognize(KanjiRecognitionRequest(cnn_only=True, image_data='png'))
    assert not result.success and result.predictions == []
    save.assert_not_called()


def test_cnn_augmentation_batches_real_image_and_preserves_probability_scores(tmp_path):
    model = KanjiRecognizer(tmp_path/'missing.pt', tmp_path/'missing.json')
    model.index_to_label = {0: '日', 1: '目'}
    seen = []
    def forward(batch):
        seen.append(batch.clone())
        return torch.tensor([[2., 1.]] * len(batch))
    model.model = forward
    image = Image.new('L', (256, 256), 255)
    ImageDraw.Draw(image).rectangle((60, 30, 180, 220), outline=0, width=18)
    buf = BytesIO(); image.save(buf, format='PNG')
    png = base64.b64encode(buf.getvalue()).decode()
    result = model.predict(png, augment=True)
    assert tuple(seen[0].shape) == (3, 1, 64, 64)
    assert seen[0][1].sum() < seen[0][0].sum() < seen[0][2].sum()
    assert result[0]['kanji'] == '日'
    assert result[0]['confidence'] == pytest.approx(.7310586)
    assert sum(r['confidence'] for r in result) == pytest.approx(1.)
    model.predict(png)
    assert len(seen[1]) == 1  # Legacy inference remains single-image.


def test_blank_canvas_does_not_run_augmented_cnn(tmp_path):
    model = KanjiRecognizer(tmp_path/'missing.pt', tmp_path/'missing.json')
    model.index_to_label = {0: '日'}
    model.model = lambda _: pytest.fail('blank image reached CNN')
    buf = BytesIO(); Image.new('L', (256, 256), 255).save(buf, format='PNG')
    assert model.predict(base64.b64encode(buf.getvalue()).decode(), augment=True) == []
