import asyncio
import json

import pytest

from app.services import internship_service as interview


def test_name_only_does_not_score_for_a_work_habits_question(monkeypatch):
    async def unexpected(*args, **kwargs):
        pytest.fail("Name-only reply should not call the model")

    monkeypatch.setattr(interview.japanese_service, "voice_completion", unexpected)
    result = asyncio.run(interview.evaluate_turn_with_ai(
        "Manufacturing",
        {"message_ja": "製造現場では5Sが基本だが、日常生活で実践していることはあるか？"},
        "私はナムです",
    ))
    assert result["score_cap"] == result["manner_score"] == 0


@pytest.mark.parametrize(("coverage", "cap"), [("off_topic", 25), ("partial", 69), ("full", 100)])
def test_interview_caps_content_scores_by_coverage(monkeypatch, coverage, cap):
    model_calls = []

    async def completion(system, prompt, *, response_schema):
        model_calls.append(prompt)
        assert json.loads(prompt)["criteria"] == "Explain the indexing tradeoff"
        return json.dumps({
            "grammar_score": 92, "keigo_score": 91, "manner_score": 100,
            "technical_score": 100, "cv_alignment_score": 100, "coverage": coverage,
            "evidence": 1, "corrected_sentence": "SQLを使いました。",
            "strength_vi": "Bạn đã nêu công nghệ sử dụng.",
            "improvement_vi": "Hãy giải thích vì sao chọn chỉ mục.",
        })

    monkeypatch.setattr(interview.japanese_service, "voice_completion", completion)
    result = asyncio.run(interview.evaluate_turn_with_ai(
        "IT", {"expected_criteria": "Explain the indexing tradeoff"}, "SQLを使いました。", {},
    ))
    assert result["technical_score"] == result["manner_score"] == result["cv_alignment_score"] == cap
    assert result["grammar_score"] == 92
    assert "Cần cải thiện" in result["advice_vi"]
    assert ("Điểm làm tốt" in result["advice_vi"]) == (coverage != "off_topic")
    repeated = asyncio.run(interview.evaluate_turn_with_ai(
        "IT", {"message_ja": "SQLを使いましたか？", "expected_criteria": "Explain the indexing tradeoff"},
        "SQLを使いましたか", {},
    ))
    assert repeated["score_cap"] == 0
    assert repeated["grammar_score"] == repeated["technical_score"] == 0
    assert len(model_calls) == 1


@pytest.mark.parametrize("score", [None, True])
def test_interview_rejects_invalid_scores(monkeypatch, score):
    async def completion(*args, **kwargs):
        return json.dumps({
            "grammar_score": score, "keigo_score": 70, "manner_score": 70,
            "coverage": "full", "evidence": 1, "corrected_sentence": "SQLを使いました。",
            "strength_vi": None, "improvement_vi": "Hãy nêu lý do.",
        })

    monkeypatch.setattr(interview.japanese_service, "voice_completion", completion)
    with pytest.raises(interview.InterviewEvaluationUnavailable):
        asyncio.run(interview.evaluate_turn_with_ai("IT", {}, "SQLを使いました。"))


def test_interview_localizes_feedback_without_regrading(monkeypatch):
    async def completion(*args, **kwargs):
        return json.dumps({
            "grammar_score": 84, "keigo_score": 85, "manner_score": 80,
            "coverage": "full", "evidence": 1, "corrected_sentence": None,
            "strength_vi": "技術の選択がよく説明されています。",
            "improvement_vi": "選択した理由をもう少し詳しく説明してください。",
        })

    monkeypatch.setattr(interview.japanese_service, "voice_completion", completion)
    result = asyncio.run(interview.evaluate_turn_with_ai("IT", {}, "SQLを使いました。"))
    assert result["grammar_score"] == 84
    assert result["evidence"] == "SQLを使いました。"
    assert "giải thích lý do" in result["advice_vi"]
    assert "説明" not in result["advice_vi"]


@pytest.mark.parametrize("evidence", [0, 8, "invented quote"])
def test_interview_can_grade_when_evidence_selection_fails(monkeypatch, evidence):
    async def completion(*args, **kwargs):
        return json.dumps({
            "grammar_score": 84, "keigo_score": 85, "manner_score": 80,
            "coverage": "partial", "evidence": evidence, "corrected_sentence": "Unverified correction",
            "strength_vi": "Bạn đã nêu công nghệ.", "improvement_vi": "Nhận xét chưa đối chiếu.",
        })

    monkeypatch.setattr(interview.japanese_service, "voice_completion", completion)
    result = asyncio.run(interview.evaluate_turn_with_ai("IT", {}, "SQLを使いました。"))
    assert result["evidence"] == ""
    assert result["corrected_sentence"] is None
    assert result["score_cap"] == 69
    assert "Nhận xét chưa đối chiếu" not in result["advice_vi"]


@pytest.mark.parametrize("evidence", [2, 0])
def test_compact_interview_requires_valid_evidence(monkeypatch, evidence):
    calls = []

    async def completion(system, prompt, *, response_schema, output_tokens=360):
        calls.append(output_tokens)
        if output_tokens == 100:
            return json.dumps({
                "grammar": 80, "keigo": 90, "manner": 70,
                "coverage": "full", "evidence": evidence, "point": "reason",
            })
        return json.dumps({
            "grammar_score": 80, "keigo_score": 90, "manner_score": 70, "coverage": "partial",
            "evidence": 1, "corrected_sentence": None, "strength_vi": None, "improvement_vi": "Nêu lý do.",
        })

    monkeypatch.setattr(interview.japanese_service, "voice_completion", completion)
    sentence = "検索条件に使う列にインデックスを加え、応答時間を二秒から一秒に短縮しました。"
    answer = "実行計画を確認し、全表走査を特定しました。" + sentence
    result = asyncio.run(interview.evaluate_turn_with_ai("IT", {}, answer))
    if evidence:
        assert calls == [100]
        assert result["evidence"] == sentence
        assert "điểm đánh đổi" in result["advice_vi"]
        assert "［方法］を選びました" in result["advice_vi"]
    else:
        assert calls == [100, 360]
        assert result["score_cap"] == 69


def test_bare_filler_and_fragment_graded_instantly_without_llm(monkeypatch):
    async def unexpected(*args, **kwargs):
        pytest.fail("Bare filler/fragment should not invoke the LLM")

    monkeypatch.setattr(interview.japanese_service, "voice_completion", unexpected)
    question = {
        "message_ja": "Javaを用いた開発において、パフォーマンス最適化で工夫された点を教えてください。",
        "expected_criteria": "Indexing, Caching (Redis)",
        "hints": ["結論から申し上げますと、インデックス設計とキャッシュ導入を行いました。(Kết luận...)"],
    }
    for bad in ("はい", "道。", "こんにちは"):
        res = asyncio.run(interview.evaluate_turn_with_ai("IT", question, bad, {"technical_skills": ["Java", "Redis"]}))
        assert res["score_cap"] == 25
        assert res["technical_score"] <= 25
        assert res["technical_advice_vi"]
        assert "Cần cải thiện" in res["advice_vi"]
        assert res["details"]["keigo_tier"]


def test_hybrid_calibration_fixes_undergraded_kenjougo_and_overgraded_casual(monkeypatch):
    # Case 1: Model undergrades a fluent Kenjougo technical answer & puts advice inside strength_vi
    async def undergrade_completion(*args, **kwargs):
        return json.dumps({
            "grammar_score": 39, "keigo_score": 40, "manner_score": 68,
            "technical_score": 65, "cv_alignment_score": 25,
            "coverage": "full", "evidence": 1,
            "strength_vi": "Nêu chi tiết hơn về PostgreSQL và Redis.",
            "improvement_vi": "Bổ sung số liệu độ trễ trước và sau khi thêm chỉ mục.",
            "corrected_sentence": "SQLクエリにインデックスを追加し、Redisでキャッシュを導入いたしました。その結果、応答速度が大幅に改善されました。",
        })

    monkeypatch.setattr(interview.japanese_service, "voice_completion", undergrade_completion)
    cv = {
        "technical_skills": ["Java", "Spring Boot", "PostgreSQL", "Redis"],
        "key_projects": [{"name": "SenpaiAI", "tech_stack": ["PostgreSQL", "Redis"], "responsibilities": "Backend"}],
    }
    q = {
        "message_ja": "パフォーマンス最適化で工夫された点があれば教えてください。",
        "expected_criteria": "Indexing, Caching (Redis), Query optimization",
    }
    res = asyncio.run(interview.evaluate_turn_with_ai(
        "IT", q,
        "SQLクエリにインデックスを追加し、Redisでキャッシュを導入いたしました。その結果、応答速度が大幅に改善されました。",
        cv,
    ))
    assert res["keigo_score"] >= 86
    assert res["grammar_score"] >= 78
    assert res["cv_alignment_score"] >= 80
    assert "Nêu chi tiết hơn" not in res["advice_vi"]
    assert "Điểm làm tốt" in res["advice_vi"]
    assert "Redis" in res["technical_advice_vi"]
    assert res["details"]["keigo_tier"] == "kenjougo"
    assert res["details"]["prep"]["result"] is True
    assert not res["corrected_sentence"] or "いたいた" not in res["corrected_sentence"]

    # Case 2: Model overgrades casual Tameguchi speech
    async def overgrade_casual(*args, **kwargs):
        return json.dumps({
            "grammar_score": 90, "keigo_score": 92, "manner_score": 88,
            "coverage": "partial", "evidence": 1,
            "strength_vi": "Bạn đã nêu đúng ý chính.",
            "improvement_vi": "Hãy dùng kính ngữ thay vì thể thông thường.",
            "corrected_sentence": None,
        })

    monkeypatch.setattr(interview.japanese_service, "voice_completion", overgrade_casual)
    res_casual = asyncio.run(interview.evaluate_turn_with_ai(
        "IT", {"message_ja": "バグを見つけた場合どう対応しますか？"},
        "すぐ先輩に報告するよ。原因を調べて直す。",
    ))
    assert res_casual["keigo_score"] <= 42
    assert res_casual["details"]["keigo_tier"] == "tameguchi"


def test_refusal_and_offtopic_question_gets_strict_low_score(monkeypatch):
    async def unexpected(*args, **kwargs):
        pytest.fail("Refusal answer should be graded instantly without calling LLM")

    monkeypatch.setattr(interview.japanese_service, "voice_completion", unexpected)
    q = {
        "message_ja": "まず自己紹介と、これまでの主な技術スタックについてお話しいただけますでしょうか。",
        "expected_criteria": "Python, JavaScript, số năm kinh nghiệm, vai trò trong dự án.",
    }
    cv = {"candidate_name": "Le An Binh", "technical_skills": ["Python", "JavaScript", "Java", "Spring Boot"]}
    res = asyncio.run(interview.fast_hybrid_evaluate_turn("IT", q, "わかりません 今 アディ を勉強しますか", cv))
    assert res["score_cap"] == 25
    assert res["manner_score"] <= 20
    assert res["technical_score"] <= 15
    assert res["cv_alignment_score"] <= 10
    assert res["corrected_sentence"] and "Le An Binh" in res["corrected_sentence"]
    assert "わかりません" in res["advice_vi"]


def test_fast_hybrid_scores_accurately_across_quality_tiers(monkeypatch):
    from app.services import interview_evaluator as ev

    # Stub fast classifier to avoid network in unit test
    monkeypatch.setattr(ev, "_sync_fast_semantic_classify", lambda q, c, s: {"coverage": "full", "evidence": 1, "point": "result"})

    cv = {
        "candidate_name": "Le An Binh",
        "technical_skills": ["Java", "Spring Boot", "Python", "PostgreSQL", "Redis"],
        "key_projects": [{"name": "SenpaiAI", "tech_stack": ["Python", "PostgreSQL"], "responsibilities": "Backend"}],
    }
    q_intro = {
        "message_ja": "まず自己紹介と、これまでの主な技術スタックについてお話しいただけますでしょうか。",
        "expected_criteria": "Java, Spring Boot, Python, experience, role",
    }
    # 1. Fluent Kenjougo self-intro matching CV -> high scores
    strong = asyncio.run(ev.fast_hybrid_evaluate_turn(
        "IT", q_intro,
        "はじめまして。ビンと申します。大学でコンピューターサイエンスを専攻しており、主にJavaやSpring Boot、Pythonを使ってバックエンド開発を勉強してまいりました。本日はよろしくお願いいたします。",
        cv,
    ))
    assert strong["score_cap"] == 100
    assert strong["keigo_score"] >= 90
    assert strong["cv_alignment_score"] >= 80
    assert strong["technical_score"] >= 80
    assert not strong["corrected_sentence"] or "申いた" not in strong["corrected_sentence"]
    assert "Code Review" not in strong["technical_advice_vi"]

    # 2. Fluent polite Japanese but completely off-topic -> capped at 25 even if LLM guessed 'full'!
    off_topic = asyncio.run(ev.fast_hybrid_evaluate_turn(
        "IT", q_intro,
        "今日はとてもいい天気ですね。私はラーメンが大好きです。",
        cv,
    ))
    assert off_topic["score_cap"] == 25
    assert off_topic["manner_score"] <= 25
    assert off_topic["technical_score"] <= 25
    assert off_topic["cv_alignment_score"] <= 25


def test_japanese_rirekisho_cv_parser_extracts_real_name_and_project():
    from app.services.cv_service import fast_structured_cv_parser

    sample = (
        "履歴書\n2026年09月27日現在\nふりがな レー・アン・ビン 男・女\n"
        "氏 名\nLe An Binh 男\n"
        "2025 12 Project Management Fundamentals [LINK]\n"
        "Java / Spring Boot / Python / PostgreSQL / AWS / Docker\n"
        "大学では「SenpaiAI」というプロジェクトでバックエンドを担当しました。\n"
    )
    parsed = fast_structured_cv_parser(sample)
    assert parsed["candidate_name"] == "Le An Binh"
    assert parsed["key_projects"][0]["name"] == "SenpaiAI"


