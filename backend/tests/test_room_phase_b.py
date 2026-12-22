import json
from pathlib import Path
from random import Random
from time import perf_counter

import pytest

from app.services import room_phase_b as games

CASES = json.loads((Path(__file__).parent / "fixtures" / "room_phase_b_cases.json").read_text(encoding="utf-8"))


def test_search_rule_parity():
    data = CASES["search"]
    for entry in data["paths"]:
        board = {"grid": data["grid"], "words": data["targets"], "reverse": entry["reverse"], "claims": dict.fromkeys(entry["claimed"], 1)}
        kind, word = games.search_match(board, entry["cells"])
        assert kind == entry["kind"]
        if kind == "found":
            assert word["id"] == entry["id"]
    for entry in data["lines"]:
        assert games.line_cells(entry["start"], entry["end"]) == entry["expected"]
    for entry in data["rules"]:
        assert games.search_rules(entry["difficulty"]) == entry["expected"]
    for entry in data["points"]:
        assert games.search_points(entry["length"]) == entry["expected"]


def test_battle_rule_parity():
    data = CASES["battle"]
    for entry in data["actions"]:
        pairs = [{"word_id": value, "meaning_id": "m-" + value} for value in data["pairs"] if value not in entry["matched"]]
        assert games.battle_match(pairs, entry["word"], "m-" + entry["meaning"])[0] == entry["expected"]
    for entry in data["combos"]:
        assert games.battle_combo(entry["previous"], entry["age"]) == entry["expected"]
    for entry in data["damage"]:
        assert games.battle_damage(entry["combo"]) == entry["expected"]
        assert games.battle_points(entry["expected"]) == entry["points"]
    for entry in data["rules"]:
        assert games.battle_rules(entry["level"], entry["difficulty"], entry["stage"]) == entry["expected"]


@pytest.mark.parametrize("level", ["N5", "N4", "N3"])
@pytest.mark.parametrize("difficulty", ["easy", "normal", "hard"])
def test_generate_real_wordsearch(level, difficulty):
    board = games.create_search(games.search_bank(level), "katakana", difficulty, Random(8))
    assert board is not None
    rules = games.search_rules(difficulty)
    assert len(board["grid"]) == rules["size"]
    assert len(board["words"]) == rules["count"]
    assert all(len(games.occurrences(board["grid"], word["text"])) == 1 for word in board["words"])
    assert all(games.search_match(board, word["cells"])[0] == "found" for word in board["words"])
    assert all(set(clue) == {"id", "meaning", "length", "claimed", "seat"} for clue in games.project_search(board)["clues"])


def test_largest_catalog_board_and_grid_stay_bounded():
    start = perf_counter()
    for seed in range(12):
        random = Random(seed)
        board = games.create_search(games.search_bank("N3"), "hiragana", "hard", random)
        assert board is not None and len(board["grid"]) == 10
        battle = games.create_battle("N3", "hard", random)
        assert len(battle["pairs"]) == 5 and len(battle["reserve"]) > 100
        available = {tile["id"] for tile in battle["words"] + battle["meanings"]}
        assert len(available) == 10
        assert set(games.project_battle(battle)) == {"words", "meanings"}
    assert perf_counter() - start < 5
