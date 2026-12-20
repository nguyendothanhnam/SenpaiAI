"""Import original placement banks as drafts or explicitly published pilot content."""
import json
import random
from pathlib import Path

from ..core import placement_config as policy
from ..models.database import PlacementQuestionBank, PlacementStimulus
from .placement_question_bank import validate_question

BANK_DIR = Path(__file__).parents[1] / 'data' / 'placement'


def import_placement_banks(db, directory=BANK_DIR, pilot=False):
    # Validate every file before writing any rows. A pilot never establishes a verified level.
    documents = [json.loads((Path(directory) / f'placement_{level.lower()}.json').read_text(encoding='utf-8')) for level in policy.LEVELS]
    from scripts.validate_placement_bank import check_level
    errors = []
    for level, data in zip(policy.LEVELS, documents):
        check_level(level, data, errors)
    if errors:
        raise ValueError("; ".join(errors))
    questions = []
    rng = random.Random(20261216)
    for level, data in zip(policy.LEVELS, documents):
        if data['level'] != level or not data.get('source'):
            raise ValueError('Invalid placement source or level')
        def add(key, skill, prompt, texts, correct, explanation=None, passage=None):
            options = [{'id': str(i), 'text': text} for i, text in enumerate(texts)]
            payload = {'prompt': prompt, 'options': options}
            validate_question(payload, str(correct), skill, level)
            questions.append(dict(source_key=f'senpai-pilot:{level}:{key}', level=level, skill=skill,
                payload=payload, answer_key={'option_id': str(correct)}, explanation=explanation or {
                    'vi': 'Đáp án: ' + str(texts[correct]), 'en': 'Answer: ' + str(texts[correct])},
                source={'name': data['source'], 'review': 'structural review; uncalibrated pilot'}, passage=passage))
        for skill in ('vocab', 'kanji'):
            for i, entry in enumerate(data[skill]):
                selected = [entry, *rng.sample([x for x in data[skill] if x != entry], 3)]
                rng.shuffle(selected)
                texts = [{'vi': x[1], 'en': x[2]} if skill == 'vocab' else x[1] for x in selected]
                add(f'{skill}:{i}', skill, {'vi': f'Chọn {"nghĩa" if skill == "vocab" else "cách đọc"}: {entry[0]}',
                    'en': f'Choose the {"meaning" if skill == "vocab" else "reading"}: {entry[0]}'}, texts, selected.index(entry))
        for i, (prompt, options, correct, vi, en) in enumerate(data['grammar']):
            add(f'grammar:{i}', 'grammar', prompt, options, options.index(correct), {'vi': vi, 'en': en})
        for passage in data['reading']:
            for i, (prompt, options, correct) in enumerate(passage['questions']):
                add(f'reading:{passage["key"]}:{i}', 'reading', prompt, options, options.index(correct), passage=passage)
    added = 0
    for values in questions:
        passage = values.pop('passage')
        stimulus_id = None
        if passage:
            key = f'senpai-pilot:{values["level"]}:reading:{passage["key"]}'
            content = {'text': passage['text']}
            media = db.query(PlacementStimulus).filter_by(source_key=key).order_by(PlacementStimulus.version.desc()).first()
            if not media or media.content != content:
                media = PlacementStimulus(source_key=key, version=media.version + 1 if media else 1, kind='reading', content=content)
                db.add(media); db.flush()
            stimulus_id = media.id
        values.update(stimulus_id=stimulus_id, publication_status='published' if pilot else 'draft', is_demo=True, question_type='mcq', difficulty=policy.LEVELS.index(values['level']) + 1)
        existing = db.query(PlacementQuestionBank).filter_by(source_key=values['source_key']).order_by(PlacementQuestionBank.version.desc()).first()
        if existing and all(getattr(existing, key) == value for key, value in values.items()):
            continue
        db.add(PlacementQuestionBank(**values, version=existing.version + 1 if existing else 1))
        db.flush(); added += 1
    return added


def import_pilot_listening(db):
    """Reuse published seed recordings at their own level; absent audio is never invented."""
    from ..core.config import settings
    from ..models.database import ListeningLesson
    root = Path(settings.listening_media_dir).resolve()
    added = 0
    for level in policy.LEVELS:
        segments = []
        for lesson in db.query(ListeningLesson).filter_by(jlpt_level=level, is_published=True, source='seed').order_by(ListeningLesson.id).all():
            path = (root / lesson.audio_path).resolve() if lesson.audio_path else root
            if not path.is_relative_to(root) or not path.is_file():
                continue
            for i, segment in enumerate(lesson.segments or []):
                start, end = segment.get('start_ms'), segment.get('end_ms')
                if isinstance(start, (int, float)) and isinstance(end, (int, float)) and 0 <= start < end and segment.get('ja'):
                    segments.append((lesson, i, segment))
        rng = random.Random(2026)
        segments.sort(key=lambda entry: (entry[1], entry[0].id))
        for lesson, i, segment in segments[:10]:
            alternatives = sorted({entry[2]['ja'] for entry in segments} - {segment['ja']})
            if len(alternatives) < 3:
                continue
            key = f'senpai-pilot:{level}:listening:{lesson.id}:{i}'
            content = {**{k: segment[k] for k in ('start_ms', 'end_ms')}, 'audio_path': lesson.audio_path, 'transcript': segment['ja']}
            media = db.query(PlacementStimulus).filter_by(source_key=key).order_by(PlacementStimulus.version.desc()).first()
            if not media or media.content != content:
                media = PlacementStimulus(source_key=key, version=media.version + 1 if media else 1, kind='listening', content=content)
                db.add(media); db.flush()
            texts = [segment['ja'], *rng.sample(alternatives, 3)]; rng.shuffle(texts)
            values = dict(level=level, skill='listening', question_type='mcq', stimulus_id=media.id,
                payload={'prompt': {'vi': 'Chọn câu bạn nghe được.', 'en': 'Choose the sentence you hear.'}, 'options': [{'id': str(j), 'text': text} for j, text in enumerate(texts)]},
                answer_key={'option_id': str(texts.index(segment['ja']))}, explanation={'vi': segment['ja'], 'en': segment['ja']},
                difficulty=policy.LEVELS.index(level)+1, source={'name': 'Published seed audio', 'review': 'uncalibrated pilot'}, publication_status='published', is_demo=True)
            validate_question(values['payload'], values['answer_key']['option_id'], 'listening', level)
            existing = db.query(PlacementQuestionBank).filter_by(source_key=key).order_by(PlacementQuestionBank.version.desc()).first()
            if existing and all(getattr(existing, k) == v for k,v in values.items()):
                continue
            db.add(PlacementQuestionBank(source_key=key, version=existing.version+1 if existing else 1, **values)); db.flush(); added += 1
    return added


def import_authored_listening(db, directory=BANK_DIR, generate_audio=False, provider=None):
    """Load original comprehension items only after validating their actual WAV audio."""
    import wave
    from ..core.config import settings
    from .audio_service import cached_segments, synthesize_segments, VoicevoxProvider, choose_speaker_id
    root = Path(settings.listening_media_dir).resolve()
    speaker = settings.listening_voicevox_speaker_id
    if generate_audio:
        provider = provider or VoicevoxProvider()
        speaker = choose_speaker_id(provider, speaker)
    added = 0
    for level in policy.LEVELS:
        path = Path(directory) / f'listening_{level.lower()}.json'
        if not path.exists():
            continue
        data = json.loads(path.read_text(encoding='utf-8'))
        if data.get('level') != level or not data.get('source'):
            raise ValueError('Invalid listening level/source')
        seen = set()
        for item in data['items']:
            if not item.get('key') or item['key'] in seen or not item.get('transcript'):
                raise ValueError('Missing/duplicate listening key or transcript')
            seen.add(item['key'])
            payload = {'prompt': item['prompt'], 'options': [{'id': str(i), 'text': value} for i, value in enumerate(item['options'])]}
            answer = str(item['options'].index(item['answer']))
            validate_question(payload, answer, 'listening', level)
            texts = [item['transcript']]
            cached = (synthesize_segments(texts, speaker, provider, root) if generate_audio else
                      cached_segments(texts, speaker, media_dir=root))
            if not cached:
                continue
            filename, assembled = cached
            audio_path = (root / filename).resolve()
            if not audio_path.is_relative_to(root):
                raise ValueError('Audio outside media directory')
            with wave.open(str(audio_path), 'rb') as audio:
                duration = round(audio.getnframes() * 1000 / audio.getframerate())
                if duration <= 0 or abs(duration - assembled.duration_ms) > 1:
                    raise ValueError('Invalid listening audio duration')
            key = f'senpai-pilot:{level}:comprehension:{item["key"]}'
            content = {'audio_path': filename, 'start_ms': 0, 'end_ms': duration, 'transcript': item['transcript']}
            media = db.query(PlacementStimulus).filter_by(source_key=key).order_by(PlacementStimulus.version.desc()).first()
            if not media or media.content != content:
                media = PlacementStimulus(source_key=key, version=media.version+1 if media else 1, kind='listening', content=content)
                db.add(media); db.flush()
            values = dict(level=level, skill='listening', question_type='mcq', payload=payload, answer_key={'option_id': answer},
                explanation={'vi': item['answer'], 'en': item['answer']}, stimulus_id=media.id,
                source={'name': data['source'], 'review': 'uncalibrated pilot; original comprehension; synthetic speech'},
                difficulty=policy.LEVELS.index(level)+1, publication_status='published', is_demo=True)
            existing = db.query(PlacementQuestionBank).filter_by(source_key=key).order_by(PlacementQuestionBank.version.desc()).first()
            if existing and all(getattr(existing, k) == v for k,v in values.items()):
                continue
            db.add(PlacementQuestionBank(source_key=key, version=existing.version+1 if existing else 1, **values))
            db.flush(); added += 1
    return added
