"""Daily listening uses published, accessible lessons with an existing audio file."""
import random
import json
from functools import lru_cache
from pathlib import Path
from ..core.config import settings
from ..models.database import ListeningLesson


@lru_cache(maxsize=2)
def _labels(language):
    return json.loads((Path(__file__).parents[1]/'data/daily_compatibility_labels.json').read_text(encoding='utf8'))[language]


def legacy_reading_prompt(language,text):
    return _labels('en' if language=='en' else 'vi')['reading']+'\n'+text


def listening_candidates(db, user_id, level, yesterday):
    from fastapi import HTTPException
    from .daily_audio import clip_wav
    from ..api.listening import _library_lesson_visible
    from types import SimpleNamespace
    root=Path(settings.listening_media_dir).resolve()
    lessons=db.query(ListeningLesson).filter_by(jlpt_level=level,is_published=True).all()
    usable=[]
    for lesson in lessons:
        path=(root/lesson.audio_path).resolve() if lesson.audio_path else None
        if lesson.source=='video' or not path or not path.is_relative_to(root) or not path.is_file(): continue
        if not _library_lesson_visible(lesson,SimpleNamespace(id=user_id)): continue
        sentences=[str(segment.get('ja') or '').strip() for segment in (lesson.segments or []) if isinstance(segment,dict) and str(segment.get('ja') or '').strip()]
        if sentences:
            first = next(segment for segment in lesson.segments if isinstance(segment,dict) and str(segment.get('ja') or '').strip() == sentences[0])
            try:
                clip_wav(path, first)
            except HTTPException:
                continue
            usable.append((lesson,sentences))
    candidates=[]
    for lesson,sentences in usable:
        correct=sentences[0]
        distractors=list(dict.fromkeys(sentence for other,lines in usable if other.id!=lesson.id for sentence in lines if sentence not in sentences))
        if len(distractors)<3:continue
        options=random.sample(distractors,3)+[correct];random.shuffle(options)
        candidates.append({'item_type':'listening','source_id':str(lesson.id),'question_type':'listening_sentence',
            'selection_content':correct,'payload':{'prompt_key':'practiceC.listenPrompt','audio_lesson_id':lesson.id,'options':options,'level':level},
            'answer_key':{'correct_answer':correct,'legacy_reading_text':'\n'.join(sentences),
                'explanation':next((s.get('vi') or s.get('en') for s in lesson.segments if s.get('ja','').strip()==correct),None) or correct},
            'weight':1,'unique_key':('listening',str(lesson.id))})
    return candidates
