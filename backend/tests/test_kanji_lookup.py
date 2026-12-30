import unittest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from unittest.mock import patch
from app.models.schemas import KanjiRecognitionRequest
from app.services.kanji_dictionary_service import kanji_dictionary_service as dictionary
from app.services.kanji_lookup import components, filters
from app.services.kanji_lookup_recognition import recognize_lookup
from app.services.kanji_writing_templates import templates
from app.services.kanji_recognition_service import kanji_recognition_service


class KanjiLookupTest(unittest.TestCase):
    def test_lookup_api_validates_filters_and_preserves_legacy_list(self):
        from app.api.kanji import router
        app=FastAPI();app.include_router(router);client=TestClient(app)
        self.assertEqual(client.get('/kanji/list',params={'jlpt':'N5','limit':1}).json()['total'],79)
        response=client.get('/kanji/list',params={'search':'ミズ','search_mode':'reading','stroke_count':4,'jlpt':'N5'})
        self.assertEqual(response.status_code,200);self.assertIn('水',[row['kanji']for row in response.json()['items']])
        self.assertEqual(client.get('/kanji/list',params={'stroke_count':0}).status_code,422)
        self.assertEqual(client.get('/kanji/list',params={'search_mode':'guess'}).status_code,422)
        self.assertEqual(client.get('/kanji/list',params={'component':'木木'}).status_code,422)
        self.assertEqual(client.get('/kanji/lookup-filters').json()['coverage'],612)
        self.assertEqual(client.get('/kanji/list',params={'jlpt':'N2'}).json()['total'],0)
    def test_reading_normalizes_katakana_and_hiragana(self):
        a,_=dictionary.list_entries(search='みず',search_mode='reading',limit=1000)
        b,_=dictionary.list_entries(search='ミズ',search_mode='reading',limit=1000)
        self.assertEqual([e['kanji'] for e in a],[e['kanji'] for e in b])
        self.assertIn('水',[e['kanji'] for e in a])

    def test_meaning_accepts_vietnamese_without_accents(self):
        a,_=dictionary.list_entries(search='nước',search_mode='meaning',limit=1000)
        b,_=dictionary.list_entries(search='nuoc',search_mode='meaning',limit=1000)
        self.assertEqual([e['kanji'] for e in a],[e['kanji'] for e in b])
        self.assertIn('水',[e['kanji'] for e in a])

    def test_components_are_real_and_filters_combine(self):
        self.assertIn('氵',components()['海'])
        rows,total=dictionary.list_entries(jlpt='N5',component='木',stroke_count=4,limit=500)
        self.assertEqual(total,len(rows));self.assertIn('木',[row['kanji'] for row in rows])
        self.assertTrue(all(row['jlpt']=='N5' and row['stroke_count']==4 for row in rows))
        self.assertEqual(filters()['coverage'],612)

    def test_order_direction_scale_and_canvas_position_do_not_grade_lookup(self):
        raw=templates()['水']['raw']
        strokes=[[{'x':100+x*3,'y':70+y*3} for x,y in reversed(s)] for s in reversed(raw)]
        payload=KanjiRecognitionRequest(lookup_mode=True,strokes=strokes)
        # Even a wrong CNN favorite must not prevent the true shape entering the shortlist.
        result=recognize_lookup(payload,[{'kanji':'日','confidence':.99}])
        self.assertTrue(result.success);self.assertEqual(result.predictions[0].kanji,'水')
        self.assertEqual(result.score_kind,'ranking')
        self.assertAlmostEqual(result.predictions[0].geometry_score,1.,places=5)

    def test_explicit_level_and_count_are_hard_filters_and_do_not_leak_target(self):
        raw=templates()['水']['raw']
        payload=KanjiRecognitionRequest(lookup_mode=True,target_kanji='龍',jlpt_level='N5',expected_strokes=4,
            strokes=[[{'x':x,'y':y} for x,y in s] for s in raw])
        with patch('app.services.kanji_recognition_service.predict_kanji',return_value=[]),patch('app.services.kanji_recognition_service.kanji_sample_store.save_sample') as save:
            result=kanji_recognition_service.recognize(payload)
            self.assertTrue(result.success);self.assertEqual(result.predictions[0].kanji,'水')
            self.assertTrue(all(row.jlpt=='N5' and row.stroke_count==4 for row in result.predictions))
            save.assert_not_called()
        self.assertFalse(recognize_lookup(payload.model_copy(update={'jlpt_level':'N1'}),[]).success)

    def test_empty_degenerate_and_oversized_strokes_fail_without_guessing(self):
        for strokes in ([],[[{'x':0,'y':0},{'x':0,'y':0}]],[[{'x':0,'y':0},{'x':1,'y':1}]]*51):
            self.assertFalse(recognize_lookup(KanjiRecognitionRequest(strokes=strokes,lookup_mode=True),[]).success)

    def test_image_only_preserves_model_candidates(self):
        result=recognize_lookup(KanjiRecognitionRequest(lookup_mode=True),[{'kanji':'水','confidence':.6}])
        self.assertEqual(result.predictions[0].kanji,'水');self.assertIsNone(result.predictions[0].geometry_score)

if __name__=='__main__':unittest.main()
