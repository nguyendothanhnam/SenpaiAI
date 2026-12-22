import json
from pathlib import Path
from random import Random
from types import SimpleNamespace

import pytest

from app.services import room_phase_a as games
from app.services.room_stroke_geometry import stroke_difference


CASES = json.loads((Path(__file__).parent / "fixtures" / "room_phase_a_cases.json").read_text(encoding="utf-8"))


def test_memory_rule_parity():
    data = CASES["memory"]
    for case in data["alphabets"]:
        assert games.memory_grid(data["words"], case["alphabet"]) == case["grid"]
    for case in data["timings"]:
        assert games.memory_display_ms(case["level"], case["difficulty"]) == case["expected"]
    for case in data["answers"]:
        assert games.memory_matches(case["sequence"], case["entered"]) == case["correct"]
    for case in data["points"]:
        assert games.memory_points(case["length"]) == case["expected"]


def test_missing_rule_parity():
    data = CASES["missing"]
    for case in data["eligibility"]:
        assert games.missing_eligible(case["count"], case["difficulty"]) == case["expected"]
    for case in data["shapes"]:
        assert stroke_difference(case["left"], case["right"]) == pytest.approx(case["expected"])
    for case in data["points"]:
        assert games.missing_points(case["age"]) == case["expected"]


def test_workshop_rule_parity():
    data = CASES["workshop"]
    assert [word["id"] for word in games.workshop_pool(data["words"], data["kanji"])] == data["valid_ids"]
    for case in data["answers"]:
        assert games.workshop_matches(data["target"], data["cards"], case["selected"]) == case["correct"]
    for case in data["points"]:
        assert games.workshop_points(case["length"], case["position"]) == case["expected"]


@pytest.mark.parametrize("level", ["N5", "N4", "N3"])
@pytest.mark.parametrize("difficulty", ["easy", "normal", "hard"])
def test_real_missing_stroke_questions(level, difficulty):
    room = SimpleNamespace(game="missing", level=level, settings={"difficulty": difficulty, "rounds": 3})
    boards = games.questions(room, Random(17))
    assert len(boards) == len({key["solution"] for _, key in boards}) == 3
    for public, key in boards:
        glyph = next(item for item in games.level_glyphs(level) if item["id"] == key["solution"])
        stroke = public["stroke"]
        target = stroke["choices"][key["correct"]]
        assert list(stroke["paths"]) == [path for path in glyph["paths"] if path != target]
        assert target in glyph["paths"] and len(set(stroke["choices"])) == 4
        assert games.missing_eligible(len(glyph["paths"]), difficulty)
        assert all(stroke_difference(path, target) >= 3 for path in stroke["paths"])
        assert all(stroke_difference(a, b) >= 5 for index, a in enumerate(stroke["choices"]) for b in stroke["choices"][index + 1:])
