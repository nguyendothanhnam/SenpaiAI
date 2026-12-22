"""Server adapters for shared memory, workshop and missing-stroke rules."""

from functools import lru_cache
from itertools import combinations
import json
from random import Random
import re

from .minigame_assets import DATA_DIR, ROOM_CONFIG, minigame_catalog, minigame_strokes, source_bytes
from .room_rules import kana_word
from .room_stroke_geometry import stroke_difference
from .shiritori_rules import LEVELS

CONFIG = json.loads(source_bytes(DATA_DIR / ROOM_CONFIG))
MODES = {"memory": ("hiragana", "katakana"), "missing": ("duel",), "workshop": ("duel",)}
MEMORY_MS = {"easy": 900, "normal": 700, "hard": 500}
WORKSHOP_NOISE = {"easy": 2, "normal": 4, "hard": 6}


def memory_grid(words, alphabet):
    return list(dict.fromkeys(char for word in words for char in kana_word(word, alphabet) if char != "ー"))


def memory_display_ms(level, difficulty):
    return max(320, MEMORY_MS[difficulty] - LEVELS.index(level) * 40)


def memory_points(length):
    return length**2 * 10


def memory_matches(expected, entered):
    return expected == entered


def missing_eligible(count, difficulty):
    lower, upper = {"easy": (2, 8), "normal": (2, 14), "hard": (6, 40)}[difficulty]
    return lower <= count <= upper


def missing_points(age_ms):
    return max(30, 200 - int(max(0, age_ms) // 80))


def workshop_pool(words, kanji):
    chars = {item["id"] for item in kanji}
    return [word for word in words if word.get("meaning") and re.fullmatch(r"[\u3400-\u9fff々]{2,}", word["word"])
            and all(char in chars for char in word["word"])]


def workshop_matches(target, cards, selected):
    if len(set(selected)) != len(selected) or any(not 0 <= index < len(cards) for index in selected):
        return False
    return "".join(cards[index] for index in selected) == target


def workshop_points(length, position):
    limits = CONFIG["workshop"]
    return max(limits["minimumScore"], length * 60 - position * limits["placePenalty"])


@lru_cache(maxsize=5)
def level_words(level):
    return [word for word in minigame_catalog()["words"] if word["level"] == level]


@lru_cache(maxsize=5)
def level_kanji(level):
    return [item for item in minigame_catalog()["kanji"] if item["level"] == level]


@lru_cache(maxsize=5)
def workshop_bank(level):
    return [word for word in workshop_pool(level_words(level), level_kanji(level))
            if len(level_kanji(level)) - len(set(word["word"])) >= 2]


@lru_cache(maxsize=5)
def level_glyphs(level):
    return [glyph for glyph in minigame_strokes() if glyph["level"] == level]


@lru_cache(maxsize=20)
def level_paths(level, view_box):
    return tuple(dict.fromkeys(path for glyph in level_glyphs(level) if glyph["viewBox"] == view_box
                               for path in glyph["paths"]))


@lru_cache(maxsize=512)
def nearest_strokes(path, level, view_box):
    difference = [(other, stroke_difference(path, other)) for other in level_paths(level, view_box)]
    return tuple(other for other, distance in sorted(difference, key=lambda pair: pair[1]) if distance >= 5)[:80]


def choose_stroke_noise(pool, random):
    candidates = random.sample(pool, len(pool))
    noise = []
    for candidate in candidates:
        if all(stroke_difference(candidate, other) >= 5 for other in noise):
            noise.append(candidate)
        if len(noise) == 3:
            return noise
    # A poor greedy choice cannot make an otherwise viable glyph unavailable.
    compatible = [{j for j in range(i + 1, len(candidates))
                   if stroke_difference(candidate, candidates[j]) >= 5} for i, candidate in enumerate(candidates)]
    for i, neighbours in enumerate(compatible):
        for j, k in combinations(sorted(neighbours), 2):
            if k in compatible[j]:
                return [candidates[i], candidates[j], candidates[k]]
    return []


def missing_board(glyph, random):
    paths = glyph["paths"]
    for hidden in random.sample(range(len(paths)), len(paths)):
        path = paths[hidden]
        if any(index != hidden and stroke_difference(path, other) < 3 for index, other in enumerate(paths)):
            continue
        pool = nearest_strokes(path, glyph["level"], glyph["viewBox"])
        if noise := choose_stroke_noise(pool, random):
            choices = [path, *noise]
            random.shuffle(choices)
            public = {"view_box": glyph["viewBox"], "paths": paths[:hidden] + paths[hidden + 1:], "choices": choices}
            return ({"prompt": "", "options": [], "stroke": public},
                    {"correct": choices.index(path), "solution": glyph["id"]})
    return None


def missing_questions(level, difficulty, count, random):
    glyphs = [glyph for glyph in level_glyphs(level) if missing_eligible(len(glyph["paths"]), difficulty)]
    result = []
    for glyph in random.sample(glyphs, len(glyphs)):
        if board := missing_board(glyph, random):
            result.append(board)
        if len(result) == count:
            break
    return result


@lru_cache(maxsize=50)
def missing_can_start(level, difficulty, count):
    if available_count("missing", level, "duel", difficulty) < count:
        return False
    return len(missing_questions(level, difficulty, count, Random(0))) == count


def available_count(game, level, mode, difficulty):
    if game == "memory":
        return len(memory_grid(level_words(level), mode))
    if game == "missing":
        return sum(missing_eligible(len(glyph["paths"]), difficulty) for glyph in level_glyphs(level))
    return len(workshop_bank(level))


def questions(room, random):
    level, count, difficulty = room.level, room.settings["rounds"], room.settings["difficulty"]
    if room.game == "memory":
        grid = memory_grid(level_words(level), room.mode)
        grid = random.sample(grid, min(9, len(grid)))
        sequence = random.choices(grid, k=count + 1)
        per_kana = memory_display_ms(level, difficulty)
        return [({"prompt": "", "options": [], "memory_grid": grid, "answer_length": size},
                 {"sequence": sequence[:size], "display_ms": per_kana * size,
                  "solution": " ".join(sequence[:size])}) for size in range(2, count + 2)]
    if room.game == "missing":
        return missing_questions(level, difficulty, count, random)
    result = []
    for word in random.sample(workshop_bank(level), count):
        letters = list(word["word"])
        noise = [item["id"] for item in level_kanji(level) if item["id"] not in letters]
        cards = [*letters, *random.sample(noise, min(len(noise), WORKSHOP_NOISE[difficulty]))]
        random.shuffle(cards)
        result.append(({"prompt": word["meaning"], "options": [], "cards": cards, "answer_length": len(letters)},
                       {"solution": word["word"], "recipe": word["id"]}))
    return result
