import json
from pathlib import Path
from random import Random

import pytest

from app.services import room_rules as rules


CASES = json.loads((Path(__file__).parent / "fixtures" / "room_rule_cases.json").read_text(encoding="utf-8"))


def ids(words):
    return [word["id"] for word in words]


def test_kana():
    for case in CASES["kana"]:
        text = case["text"]
        assert rules.fold_kana(text) == case["hiragana"]
        assert rules.katakana(text) == case["katakana"]
        assert rules.first_kana(text) == case["first"]
        assert rules.last_kana(text) == case["last"]


def test_falling():
    data = CASES["falling"]
    item = data["pool"][0]
    for case in data["cases"]:
        mode = case["mode"]
        assert rules.falling_answer(item, mode) == case["answer"]
        distractors = rules.falling_distractors(data["pool"], item, mode)
        assert distractors == case["distractors"]
        answer, options = rules.falling_question(item, mode, distractors, Random(13))
        assert answer == case["answer"]
        assert len(set(options)) == 4 and answer in options
        assert set(options) - {answer} <= set(distractors)
        with pytest.raises(ValueError, match="insufficient_answers"):
            rules.falling_question(item, mode, distractors[:2], Random(13))
    for case in data["rules"]:
        assert rules.falling_rules(case["level"], case["difficulty"], case["correct"]) == case["expected"]
    for case in data["points"]:
        assert rules.falling_points(case["age"], case["duration"]) == case["expected"]


def test_cipher():
    data = CASES["cipher"]
    for case in data["candidates"]:
        assert ids(rules.cipher_candidates(data["words"], case["difficulty"])) == case["expected"]
    for case in data["progression"]:
        assert ids(rules.cipher_pool_for_progress(data["words"], case["difficulty"], case["correct"])) == case["expected"]
    words = {word["id"]: word for word in data["words"]}
    for case in data["boards"]:
        word = words[case["word"]]
        assert rules.kana_word(word, case["alphabet"]) == case["plain"]
        board = rules.create_cipher(word, case["alphabet"], case["difficulty"], Random(19))
        table = board["table"]
        assert "".join(board["plain"]) == case["plain"]
        assert set(table) == set(table.values()) and all(key != code for key, code in table.items())
        assert board["encoded"] == [table[char] for char in board["plain"]]
        assert len(set(board["revealed"])) == case["reveals"]
        assert set(board["revealed"]) <= set(range(len(board["plain"])))
        assert board["hints"] == 0
        while len(board["revealed"]) < len(board["plain"]):
            missing = min(set(range(len(board["plain"]))) - set(board["revealed"]))
            updated = rules.reveal_cipher(board)
            assert updated["revealed"] == [*board["revealed"], missing]
            assert updated["hints"] == board["hints"] + 1
            board = updated
        assert rules.reveal_cipher(board) is board
    for case in data["solutions"]:
        assert rules.solve_cipher({"plain": list(case["plain"])}, case["answer"]) == case["expected"]
    for case in data["points"]:
        assert rules.cipher_points(case["length"], case["hints"]) == case["expected"]


def test_shiritori():
    data = CASES["shiritori"]
    case = data["choices"]
    current = next(word for word in data["words"] if word["id"] == case["current"])
    assert ids(rules.legal_words(current, data["words"], case["used"])) == case["legal"]
    choices = rules.shiritori_choices(current, data["words"], case["used"], Random(31))
    assert len(set(ids(choices))) == case["boardLength"]
    assert set(ids(choices)) & set(case["legal"]) == set(case["legal"])
    assert not set(ids(choices)) & {case["current"], *case["used"]}
    assert all(word["level"] == current["level"] for word in choices)
    opener = rules.shiritori_start(data["words"], Random(31))
    assert opener is not None
    assert len(rules.shiritori_choices(opener, data["words"], {opener["id"]}, Random(31))) == case["boardLength"]
    for turn in data["turns"]:
        assert rules.room_shiritori_error(
            turn["reading"], turn["level"], turn["ceiling"], turn["required"], turn["repeated"]
        ) == turn["expected"]
    for score in data["points"]:
        assert rules.shiritori_points(score["chain"]) == score["expected"]


def test_room_placement():
    for case in CASES["placement"]:
        assert rules.room_race_points(case["base"], case["position"]) == case["expected"]
