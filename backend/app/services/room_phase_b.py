"""Server rules and board adapters for shared word search and pair battle."""

from functools import lru_cache
import json
from random import Random
from secrets import token_hex

from .minigame_assets import DATA_DIR, ROOM_CONFIG_B, source_bytes
from .room_phase_a import level_words
from .room_rules import BASE_KANA, JS_WHITESPACE, kana_word, katakana, utf16_length
from .shiritori_rules import LEVELS

CONFIG = json.loads(source_bytes(DATA_DIR / ROOM_CONFIG_B))
MODES = {"wordsearch": ("hiragana", "katakana"), "battle": ("duel",)}
DIRECTIONS = ((0, 1), (1, 0), (1, 1), (0, -1), (-1, 0), (-1, -1), (1, -1), (-1, 1))
BATTLE_COMBO_MS = 5000


def search_rules(difficulty):
    size, count, length = {"easy": (8, 4, 4), "normal": (9, 5, 6), "hard": (10, 6, 7)}[difficulty]
    return {"size": size, "count": count, "maxLength": length, "reverse": difficulty == "hard"}


def line_cells(start, end):
    dr, dc = end[0] - start[0], end[1] - start[1]
    length = max(abs(dr), abs(dc))
    if length > 20 or (dr and dc and abs(dr) != abs(dc)):
        return []
    return [[start[0] + i * ((dr > 0) - (dr < 0)), start[1] + i * ((dc > 0) - (dc < 0))]
            for i in range(length + 1)]


def occurrences(grid, text):
    if not text:
        return []
    size, length = len(grid), len(text) - 1
    found = {}
    for row, values in enumerate(grid):
        for col, value in enumerate(values):
            if value != text[0]:
                continue
            for dr, dc in DIRECTIONS:
                if not (0 <= row + length * dr < size and 0 <= col + length * dc < size):
                    continue
                cells = tuple((row + i * dr, col + i * dc) for i in range(len(text)))
                if all(grid[r][c] == char for (r, c), char in zip(cells, text)):
                    found[min(cells, cells[::-1])] = [list(cell) for cell in cells]
    return list(found.values())


def select_search_words(candidates, length, random):
    selected = []
    for word, text in random.sample(candidates, len(candidates)):
        reverse = text[::-1]
        if text == reverse or any(text in other or other in text or reverse in other or other in reverse
                                  for _, other in selected):
            continue
        selected.append((word, text))
        if len(selected) == length:
            break
    return selected


def place_search_words(selected, rules, random):
    size = rules["size"]
    grid = [[""] * size for _ in range(size)]
    placed = []
    for index, (word, text) in enumerate(selected):
        row_dir, col_dir = DIRECTIONS[index % 3]
        sign = -1 if rules["reverse"] and random.random() < .5 else 1
        for start in random.sample(range(size * size), size * size):
            row, col = divmod(start, size)
            cells = [[row + i * sign * row_dir, col + i * sign * col_dir] for i in range(len(text))]
            if not all(0 <= r < size and 0 <= c < size and grid[r][c] in ("", char)
                       for (r, c), char in zip(cells, text)):
                continue
            candidate = [line.copy() for line in grid]
            for (r, c), char in zip(cells, text):
                candidate[r][c] = char
            if any(len(occurrences(candidate, value)) != 1 for value in [text, *(item["text"] for item in placed)]):
                continue
            grid = candidate
            placed.append({"id": index, "text": text, "meaning": word["meaning"], "cells": cells})
            break
        else:
            return None
    return grid, placed


def create_search(pool, alphabet, difficulty, random):
    rules = search_rules(difficulty)
    readings = [(word, kana_word(word, alphabet)) for word in pool]
    candidates = [(word, text) for word, text in readings if 3 <= utf16_length(text) <= rules["maxLength"]]
    letters = dict.fromkeys(char for _, text in readings for char in text)
    base = BASE_KANA if alphabet == "hiragana" else katakana(BASE_KANA)
    for _ in range(24):
        selected = select_search_words(candidates, rules["count"], random)
        if len(selected) != rules["count"]:
            continue
        board = place_search_words(selected, rules, random)
        if board is None:
            continue
        grid, words = board
        used = set("".join(word["text"] for word in words))
        filler = [char for char in letters if char not in used] or [char for char in base if char not in used]
        if filler:
            return {"grid": [[char or random.choice(filler) for char in row] for row in grid],
                    "words": words, "reverse": rules["reverse"], "claims": {}}
    return None


def search_match(board, cells):
    if len(cells) < 2:
        return "ignored", None
    size = len(board["grid"])
    if cells != line_cells(cells[0], cells[-1]) or any(not (0 <= row < size and 0 <= col < size) for row, col in cells):
        return "wrong", None
    for word in board["words"]:
        if cells == word["cells"] or (board["reverse"] and cells == word["cells"][::-1]):
            return ("ignored" if str(word["id"]) in board["claims"] else "found"), word
    return "wrong", None


def search_points(length):
    return length * 30


def battle_rules(level, difficulty, stage):
    boss = stage in (3, 5)
    return {"boss": boss, "hp": (60 + stage * 20 + LEVELS.index(level) * 10) * (2 if boss else 1),
            "pairs": {"easy": 3, "normal": 4, "hard": 5}[difficulty],
            "attackMs": max(6000, {"easy": 19000, "normal": 15000, "hard": 11500}[difficulty] - stage * 600)}


def battle_damage(combo):
    return 25 + min(25, max(0, combo - 1) * 5)


def battle_combo(previous, age_ms):
    return previous + 1 if age_ms is not None and 0 <= age_ms <= BATTLE_COMBO_MS else 1


def battle_points(damage):
    return damage * 4


def battle_match(pairs, word_id, meaning_id):
    word = next((pair for pair in pairs if pair["word_id"] == word_id), None)
    meaning = next((pair for pair in pairs if pair["meaning_id"] == meaning_id), None)
    if word is None or meaning is None:
        return "ignored", None
    return ("correct", word) if word is meaning else ("wrong", None)


@lru_cache(maxsize=5)
def pair_bank(level):
    by_meaning = {}
    for word in level_words(level):
        label = (word.get("meaning") or "").strip(JS_WHITESPACE)
        if label:
            by_meaning.setdefault(label, word)
    return list(by_meaning.values())


@lru_cache(maxsize=5)
def search_bank(level):
    readings = {}
    for word in level_words(level):
        reading = kana_word(word, "hiragana")
        if word.get("meaning") and 3 <= utf16_length(reading) <= 7 and reading != reading[::-1]:
            readings.setdefault(reading, word)
    return list(readings.values())


@lru_cache(maxsize=30)
def search_can_start(level, alphabet, difficulty):
    return create_search(search_bank(level), alphabet, difficulty, Random(17)) is not None


def battle_refill(board, count, random):
    entering = board["reserve"][:count]
    board["reserve"] = board["reserve"][count:]
    pairs = [{"word_id": token_hex(12), "meaning_id": token_hex(12), "word": word["word"],
              "reading": word["reading"], "meaning": word["meaning"]} for word in entering]
    board["pairs"].extend(pairs)
    board["words"].extend({"id": pair["word_id"], "word": pair["word"], "reading": pair["reading"]} for pair in pairs)
    board["meanings"].extend({"id": pair["meaning_id"], "meaning": pair["meaning"]} for pair in pairs)
    random.shuffle(board["words"])
    random.shuffle(board["meanings"])


def create_battle(level, difficulty, random):
    size = battle_rules(level, difficulty, 1)["pairs"]
    bank = [{field: word[field] for field in ("word", "reading", "meaning")} for word in pair_bank(level)]
    board = {"reserve": random.sample(bank, len(bank)), "pairs": [], "words": [], "meanings": [],
             "fighters": {}, "size": size, "max_hp": CONFIG["battle"]["initialHp"]}
    battle_refill(board, size, random)
    return board


def project_search(board):
    return {"grid": board["grid"], "reverse": board["reverse"], "clues": [
        {"id": word["id"], "meaning": word["meaning"], "length": len(word["text"]),
         "claimed": str(word["id"]) in board["claims"], "seat": board["claims"].get(str(word["id"]))}
        for word in board["words"]]}


def project_battle(board):
    return {"words": board["words"], "meanings": board["meanings"]}
