"""Server adapters for the bundled Japanese minigame rules."""

from functools import lru_cache
from secrets import SystemRandom, token_hex

from fastapi import HTTPException

from . import room_phase_a, room_phase_b, room_rules as rules
from .minigame_assets import minigame_catalog
from .minigame_learning import words
from .shiritori_lexicon import get_lexicon, word_identity
from .shiritori_rules import fold_kana, level_allowed

random = SystemRandom()


@lru_cache(maxsize=10)
def falling_bank(level, mode):
    pool = [item for item in minigame_catalog()["kanji"] if item["level"] == level and rules.falling_answer(item, mode)]
    return [(item, distractors) for item in pool
            if len(distractors := rules.falling_distractors(pool, item, mode)) >= 3]


def falling_questions(level, mode, count):
    bank = falling_bank(level, mode)
    require_bank(bank, count)
    questions = []
    for item, distractors in random.sample(bank, count):
        label = item["id"]
        correct, options = rules.falling_question(item, mode, distractors, random)
        questions.append(({"prompt": label, "options": options},
                          {"correct": options.index(correct), "source": ["kanji", label, level]}))
    return questions


def cipher_bank(level):
    unique = {}
    pool = [row for row in words().values() if row["level"] == level]
    for row in rules.cipher_candidates(pool, "normal"):
        unique.setdefault(fold_kana(row["reading"]), row)
    return list(unique.values())


def cipher_questions(level, count):
    bank = cipher_bank(level)
    require_bank(bank, count)
    questions = []
    for round_index in range(count):
        # All players receive the same board. The room uses rounds as the
        # progression counter and never asks clients for their solo progress.
        row = random.choice(rules.cipher_pool_for_progress(bank, "normal", round_index))
        bank.remove(row)
        cipher = rules.create_cipher(row, "hiragana", "normal", random)
        encoded = cipher["encoded"]
        hints = [{"index": i, "kana": cipher["plain"][i]} for i in cipher["revealed"]]
        questions.append(({"prompt": "".join(encoded), "encoded": encoded, "options": [],
                           "clue": row.get("meaning"), "hints": hints},
                          {"solution": "".join(cipher["plain"]), "source": ["word", row["id"], level]}))
    return questions


def require_bank(bank, count):
    if len(bank) < count:
        raise HTTPException(409, "level_unavailable")


def validate_bank(db, room):
    if room.game == "wordsearch":
        if not room_phase_b.search_can_start(room.level, room.mode, room.settings["difficulty"]):
            raise HTTPException(409, "level_unavailable")
    elif room.game == "battle":
        limit = room_phase_b.battle_rules(room.level, room.settings["difficulty"], 1)["pairs"]
        require_bank(room_phase_b.pair_bank(room.level), limit)
    elif room.game in room_phase_a.MODES:
        count = 4 if room.game == "memory" else room.settings["rounds"]
        available = room_phase_a.available_count(room.game, room.level, room.mode, room.settings["difficulty"])
        require_bank(range(available), count)
        if room.game == "missing" and not room_phase_a.missing_can_start(room.level, room.settings["difficulty"], count):
            raise HTTPException(409, "level_unavailable")
    elif room.game == "falling":
        require_bank(falling_bank(room.level, room.mode), room.settings["rounds"])
    elif room.game == "cipher":
        require_bank(cipher_bank(room.level), room.settings["rounds"])
    else:
        require_bank(shiritori_openers(db, room.level), 1)


def shiritori_openers(db, level):
    return [word for word in get_lexicon(db).openers[level] if rules.last_kana(word.reading)]


def questions(db, room, first_seat):
    if room.game in room_phase_b.MODES:
        validate_bank(db, room)
        if room.game == "wordsearch":
            board = room_phase_b.create_search(room_phase_b.search_bank(room.level), room.mode,
                                               room.settings["difficulty"], random)
            if board is None:
                raise HTTPException(409, "level_unavailable")
            board["words"] = [{**word, "id": token_hex(12)} for word in board["words"]]
            return [({"prompt": "", "options": []}, {"search": board})]
        return [({"prompt": "", "options": []},
                 {"battle": room_phase_b.create_battle(room.level, room.settings["difficulty"], random)})]
    if room.game in room_phase_a.MODES:
        validate_bank(db, room)
        result = room_phase_a.questions(room, random)
        require_bank(result, room.settings["rounds"])
        return result
    if room.game == "falling":
        return falling_questions(room.level, room.mode, room.settings["rounds"])
    if room.game == "cipher":
        return cipher_questions(room.level, room.settings["rounds"])
    word = random.choice(shiritori_openers(db, room.level))
    return [shiritori_prompt(word, first_seat, [word.reading, word_identity(word.id)])]


def shiritori_prompt(word, turn_seat, used):
    return ({"prompt": word.word, "reading": word.reading, "required": rules.last_kana(word.reading), "turn_seat": turn_seat, "options": []},
            {"used": used, "source": ["word", word.id, word.level]})


def check_word(db, level, public, key, answer):
    candidates = sorted(get_lexicon(db).resolve(answer), key=lambda word: (word.reading, word.word, word.id))
    eligible = [word for word in candidates if level_allowed(word.level, level)]
    if not eligible:
        return None, "level_locked" if candidates else "unknown_word"
    used = set(key["used"])
    results = [(word, rules.room_shiritori_error(word.reading, word.level, level, public["required"],
                                               word.reading in used or word_identity(word.id) in used))
               for word in eligible]
    return next(((word, error) for word, error in results if error is None),
                next(((word, error) for word, error in results if error == "ends_n"), results[0]))


def legacy_race_score(position, elapsed_ms, duration_ms):
    return 50 + max(0, 55 - position * 15) + round(45 * max(0, 1 - elapsed_ms / duration_ms))
