import pytest
from test_placement_v2 import context, start, answer
from app.models.database import PlacementQuestionBank
from app.services.placement_bank_import import import_placement_banks
from app.services.placement_question_bank import bank_snapshots, level_availability
from app.core import placement_config as policy


def test_bank_drafts_and_pilot_versions(context):
    _, db, _, _, _ = context
    db.query(PlacementQuestionBank).delete(); db.commit()
    assert import_placement_banks(db) == 180
    assert import_placement_banks(db) == 0
    assert bank_snapshots(db, 'vi') == []
    assert import_placement_banks(db, pilot=True) == 180
    assert import_placement_banks(db, pilot=True) == 0
    assert all(row['missing_skills'] == ['listening'] for row in level_availability(bank_snapshots(db, 'vi')))
    assert all(row.is_demo for row in db.query(PlacementQuestionBank).all())


@pytest.mark.parametrize('level', policy.LEVELS)
def test_real_written_content_with_valid_listening(context, level):
    client, db, _, _, _ = context
    db.query(PlacementQuestionBank).filter(PlacementQuestionBank.skill != 'listening').delete(); db.commit()
    import_placement_banks(db, pilot=True); db.commit()
    bank = {x['key']: x for x in bank_snapshots(db, 'en')}
    attempt = start(client, 'confirmation', level)
    assert len(attempt['items']) == 30
    for question in list(attempt['items']):
        attempt = answer(client, attempt, question, bank[question['key']]['answer'])
    result = client.post(f'/api/placement/attempts/{attempt["id"]}/submit').json()['result']
    assert result['total_score'] == 100 and result['suggested_level'] == level
    assert result['estimated_level'] is None and result['is_demo']


def test_listening_import_uses_level_audio_and_is_idempotent(context):
    _, db, _, _, _ = context
    from app.models.database import ListeningLesson
    from app.services.placement_bank_import import import_pilot_listening
    db.add(ListeningLesson(title='Audio fixture', topic='test', jlpt_level='N2', source='seed', is_published=True,
        audio_path='sample.wav', segments=[{'ja': f'文です。{i}', 'start_ms': i*1000, 'end_ms': (i+1)*1000} for i in range(10)]))
    db.flush()
    assert import_pilot_listening(db) == 10
    assert import_pilot_listening(db) == 0
    rows = db.query(PlacementQuestionBank).filter(PlacementQuestionBank.source_key.like('senpai-pilot:%')).all()
    assert len(rows) == 10 and all(row.level == 'N2' and row.is_demo for row in rows)


def test_authored_audio_opens_n2_n1_and_stays_private(context):
    from io import BytesIO
    import wave
    from app.services.placement_bank_import import import_authored_listening
    from app.models.database import PlacementStimulus
    client, db, _, _, _ = context
    db.query(PlacementQuestionBank).delete(); db.commit()
    import_placement_banks(db, pilot=True)
    assert import_authored_listening(db) == 0  # No cache: do not open without real files.
    class Provider:
        provider_name = 'voicevox'
        def list_speakers(self):
            return [{'styles': [{'id': 1}]}]
        def synthesize(self, text, speaker_id):
            output = BytesIO()
            with wave.open(output, 'wb') as audio:
                audio.setnchannels(1); audio.setsampwidth(2); audio.setframerate(24000)
                audio.writeframes(b'\x01\x00' * 24000)
            return output.getvalue()
    assert import_authored_listening(db, generate_audio=True, provider=Provider()) == 12
    assert import_authored_listening(db) == 0
    db.commit()
    for level in ['N2', 'N1']:
        pool = bank_snapshots(db, 'vi')
        assert next(row for row in level_availability(pool) if row['level'] == level)['available']
        attempt = start(client, 'confirmation', level)
        assert len(attempt['items']) == 30
        listening = [q for q in attempt['items'] if q['skill'] == 'listening']
        assert len(listening) == 6
        private = [db.get(PlacementStimulus, row.stimulus_id).content['transcript'] for row in db.query(PlacementQuestionBank).filter_by(level=level, skill='listening')]
        assert all(transcript not in str(attempt) for transcript in private)
        for q in listening:
            response = client.get('/api' + q['audio_url'])
            assert response.status_code == 200 and response.content[:4] == b'RIFF'
        keys = {q['key']: q['answer'] for q in pool}
        for question in list(attempt['items']):
            attempt = answer(client, attempt, question, keys[question['key']])
        result = client.post(f'/api/placement/attempts/{attempt["id"]}/submit').json()['result']
        assert result['total_score'] == 100 and result['suggested_level'] == level
        assert result['estimated_level'] is None and result['is_demo']
