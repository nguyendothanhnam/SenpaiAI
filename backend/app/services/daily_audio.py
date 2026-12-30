"""Read only the persisted sentence needed for an owned daily question."""
from io import BytesIO
from pathlib import Path
import wave

from fastapi import HTTPException
from ..core.config import settings
from ..models.database import DailyTask, DailyTaskItem, ListeningLesson


def question_audio(db, user, item_id):
    from ..api.listening import _library_lesson_visible
    item = db.query(DailyTaskItem).join(DailyTask, DailyTask.id == DailyTaskItem.daily_task_id).filter(
        DailyTaskItem.id == item_id, DailyTask.user_id == user.id, DailyTaskItem.item_type == 'listening').first()
    if item is None:
        raise HTTPException(404, 'daily_audio_not_found')
    lesson = db.query(ListeningLesson).filter_by(id=(item.payload or {}).get('audio_lesson_id'), is_published=True).first()
    if lesson is None or not _library_lesson_visible(lesson, user) or lesson.source == 'video':
        raise HTTPException(404, 'daily_audio_not_found')
    root = Path(settings.listening_media_dir).resolve()
    path = (root/lesson.audio_path).resolve() if lesson.audio_path else None
    if not path or not path.is_relative_to(root) or not path.is_file():
        raise HTTPException(503, 'daily_audio_unavailable')
    correct = str((item.answer_key or {}).get('correct_answer') or '').strip()
    segment = next((s for s in lesson.segments or [] if isinstance(s, dict) and str(s.get('ja') or '').strip() == correct), None)
    if segment is None:
        raise HTTPException(503, 'daily_audio_unavailable')
    return clip_wav(path, segment)


def clip_wav(path, segment):
    """Validate PCM, bounds and non-silent samples; never manufacture audio."""
    try:
        start, end = float(segment['start_ms']), float(segment['end_ms'])
        if not 0 <= start < end or end-start > 60000:
            raise ValueError('invalid clip')
        with wave.open(str(path), 'rb') as source:
            params = source.getparams()
            begin, stop = int(start*params.framerate/1000), int(end*params.framerate/1000)
            if stop > source.getnframes()+1 or begin >= source.getnframes():
                raise ValueError('clip outside file')
            source.setpos(begin)
            frames = source.readframes(stop-begin)
        silent_byte = 128 if params.sampwidth == 1 else 0
        if not frames or not any(value != silent_byte for value in frames):
            raise ValueError('silent clip')
        first_sample = frames[:params.sampwidth]
        if all(frames[index:index+params.sampwidth] == first_sample for index in range(0,len(frames),params.sampwidth)):
            raise ValueError('constant signal')
        output = BytesIO()
        with wave.open(output, 'wb') as target:
            target.setparams(params)
            target.writeframes(frames)
        return output.getvalue()
    except (OSError, wave.Error, ValueError, KeyError, TypeError, OverflowError) as error:
        raise HTTPException(503, 'daily_audio_unavailable') from error
