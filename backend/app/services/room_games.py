"""Server adapters for the bundled Japanese minigame rules."""

from functools import lru_cache
from secrets import SystemRandom

from fastapi import HTTPException

from .kanji_dictionary_service import kanji_dictionary_service as dictionary
from .minigame_learning import words
from .shiritori_lexicon import get_lexicon, word_identity
from .shiritori_rules import fold_kana, level_allowed, link_error, normalize_reading

random = SystemRandom()
KANA = "あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをん"


@lru_cache(maxsize=10)
def falling_bank(level, mode):
    entries, _ = dictionary.list_entries(jlpt=level, limit=6000)
    rows = []
    for row in entries:
        if mode == "reading":
            readings = (*row["onyomi"], *row["kunyomi"])
            answers = list(dict.fromkeys(fold_kana(reading).strip() for reading in readings if reading.strip()))
        else:
            answers = [row["meaning_vi"].strip()] if row.get("meaning_vi") else []
        if answers:
            rows.append((row["kanji"], answers))
    candidates = {answers[0] for _, answers in rows}
    return [(label, answers[0], sorted(candidates.difference(answers))) for label, answers in rows
            if len(candidates.difference(answers)) >= 3]


def falling_questions(level, mode, count):
    bank = falling_bank(level, mode)
    require_bank(bank, count)
    questions = []
    for label, correct, distractors in random.sample(bank, count):
        options = random.sample(distractors, 3) + [correct]
        random.shuffle(options)
        questions.append(({"prompt": label, "options": options},
                          {"correct": options.index(correct), "source": ["kanji", label, level]}))
    return questions


def cipher_bank(level):
    unique = {}
    for row in words().values():
        reading = normalize_reading(row["reading"])
        if row["level"] == level and 3 <= len(reading) <= 6:
            unique.setdefault(reading, row)
    return unique


def cipher_questions(level, count):
    bank = cipher_bank(level)
    require_bank(bank, count)
    questions = []
    for reading in random.sample(sorted(bank), count):
        row = bank[reading]
        symbols = list(dict.fromkeys(KANA + reading))
        random.shuffle(symbols)
        shift = random.randrange(1, len(symbols))
        table = dict(zip(symbols, symbols[shift:] + symbols[:shift]))
        encoded = [table[char] for char in reading]
        # Give a short kana hint and an existing lexical clue. The complete
        # substitution table would disclose the solution to the current puzzle.
        hint = random.randrange(len(encoded))
        questions.append(({"prompt": "".join(encoded), "encoded": encoded, "options": [],
                           "clue": row.get("meaning"), "hints": [{"index": hint, "kana": reading[hint]}]},
                          {"solution": reading, "source": ["word", row["id"], level]}))
    return questions


def require_bank(bank, count):
    if len(bank) < count:
        raise HTTPException(409, "level_unavailable")


def validate_bank(db, room):
    if room.game == "falling":
        require_bank(falling_bank(room.level, room.mode), room.settings["rounds"])
    elif room.game == "cipher":
        require_bank(cipher_bank(room.level), room.settings["rounds"])
    else:
        require_bank(get_lexicon(db).openers[room.level], 1)


def questions(db, room, first_seat):
    if room.game == "falling":
        return falling_questions(room.level, room.mode, room.settings["rounds"])
    if room.game == "cipher":
        return cipher_questions(room.level, room.settings["rounds"])
    word = random.choice(get_lexicon(db).openers[room.level])
    return [shiritori_prompt(word, first_seat, [word.reading, word_identity(word.id)])]


def shiritori_prompt(word, turn_seat, used):
    return ({"prompt": word.word, "reading": word.reading, "required": word.last, "turn_seat": turn_seat, "options": []},
            {"used": used, "source": ["word", word.id, word.level]})


def check_word(db, level, public, key, answer):
    candidates = sorted(get_lexicon(db).resolve(answer), key=lambda word: (word.reading, word.word, word.id))
    eligible = [word for word in candidates if level_allowed(word.level, level)]
    if not eligible:
        return None, "level_locked" if candidates else "unknown_word"
    used = set(key["used"])
    results = [(word, "already_used" if word_identity(word.id) in used
                else link_error(word.reading, word.level, level, public["required"], used)) for word in eligible]
    return next(((word, error) for word, error in results if error is None),
                next(((word, error) for word, error in results if error == "ends_n"), results[0]))


def race_score(position, elapsed_ms, duration_ms):
    return 50 + max(0, 55 - position * 15) + round(45 * max(0, 1 - elapsed_ms / duration_ms))
