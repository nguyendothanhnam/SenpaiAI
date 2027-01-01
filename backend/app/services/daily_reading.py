"""Level-specific short passages. Reuse the persisted MCQ format for older clients."""
import json
import random
from functools import lru_cache
from pathlib import Path


@lru_cache(maxsize=1)
def _passages():
    return json.loads((Path(__file__).parents[1] / "data" / "daily_reading.json").read_text(encoding="utf-8"))


def reading_candidates(db, user_id, level, yesterday):
    result = []
    for row in _passages():
        if row["level"] != level:
            continue
        choices = [row["answer"], *row["distractors"]]
        random.shuffle(choices)
        result.append({
            "item_type": "vocab", "source_id": row["id"], "question_type": "reading_comprehension",
            "selection_content": row["text"], "selection_pattern": row["id"],
            "payload": {"prompt": row["text"] + "\n\n" + row["question"], "options": choices, "level": level},
            "answer_key": {"correct_answer": row["answer"], "explanation": row["text"]},
        })
    return result
