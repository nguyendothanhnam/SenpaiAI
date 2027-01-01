import random
from datetime import date, datetime, timezone

import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base
from app.core import pet_config
from app.models.database import (
    DailyTask,
    DailyTaskItem,
    ExerciseHistory,
    ExerciseDelivery,
    PetEvent,
    PetEquipment,
    PetInventory,
    PointTransaction,
    StudyItemStat,
    User,
    UserGameProfile,
    UserPet,
)
from app.services.daily_task_service import (
    calculate_reward_breakdown,
    create_daily_task,
    daily_level_fallback_order,
    DailyTaskError,
    complete_daily_task,
    get_or_create_daily_task,
    grade_daily_answer,
    select_daily_items,
    update_study_stats,
    weighted_sample,
)
from app.services.rewards_service import update_streak_on_completion
from app.services import pet_service


@pytest.fixture
def db():
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)

    @event.listens_for(engine, "connect")
    def enable_foreign_keys(connection, _):
        cursor = connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    tables = [
        User.__table__, UserGameProfile.__table__, PointTransaction.__table__, DailyTask.__table__,
        DailyTaskItem.__table__, StudyItemStat.__table__,
        ExerciseHistory.__table__, ExerciseDelivery.__table__,
        UserPet.__table__, PetEvent.__table__, PetInventory.__table__, PetEquipment.__table__,
        Base.metadata.tables['minigame_learning_events'],Base.metadata.tables['listening_lessons'],
    ]
    Base.metadata.create_all(engine, tables=tables)
    session = sessionmaker(bind=engine, autoflush=False)()
    user = User(email="daily@example.test", username="daily", hashed_password="test")
    session.add(user)
    session.commit()
    yield session, user.id
    session.close()
    Base.metadata.drop_all(engine, tables=tables)
    engine.dispose()


def test_weighted_sample_prefers_often_wrong_items():
    weak = {"id": "weak", "weight": 10}
    normal = {"id": "normal", "weight": 1}
    rng = random.Random(17)
    chosen_weak = sum(weighted_sample([weak, normal], 1, rng)[0]["id"] == "weak" for _ in range(100))
    assert chosen_weak > 75


def test_daily_fallback_order_prioritizes_easier_then_harder_levels():
    assert daily_level_fallback_order("N3") == ("N3", "N4", "N5", "N2", "N1")
    assert daily_level_fallback_order("N5") == ("N5", "N4", "N3", "N2", "N1")


def test_daily_selector_handles_mixed_level_fallback_payload_without_answers():
    requested = [{"item_type": "kanji", "level": "N3", "payload": {"level": "N3"}, "unique_key": ("kanji", str(i))} for i in range(5)]
    easier = [{"item_type": "kanji", "level": "N4", "payload": {"level": "N4"}, "unique_key": ("kanji", str(i + 5))} for i in range(5)]
    selected = select_daily_items({"kanji": requested + easier}, distribution={"kanji": 5}, total_count=5,
                                  rng=random.Random(5), level_order=daily_level_fallback_order("N3"))
    assert len(selected) == 5
    assert all(item["level"] == "N3" for item in selected)
    assert all(item["payload"]["level"] == "N3" for item in selected)
    assert all("answer_key" not in item for item in selected)


def test_daily_selector_uses_only_lower_levels_when_requested_level_is_empty():
    lower = [{"item_type": "kanji", "level": level, "unique_key": ("kanji", f"{level}-{i}")}
             for level in ("N4", "N5") for i in range(4)]
    selected = select_daily_items({"kanji": lower}, distribution={"kanji": 5}, total_count=5,
                                  rng=random.Random(2), level_order=daily_level_fallback_order("N3"))
    assert len(selected) == 5
    assert {item["level"] for item in selected} <= {"N4", "N5"}
    assert selected[0]["level"] == "N4"


def test_daily_selector_fills_easier_level_before_harder_level_and_empty_returns_empty():
    items = ([{"level": "N2", "unique_key": ("grammar", f"N2-{i}")} for i in range(3)]
             + [{"level": "N4", "unique_key": ("grammar", f"N4-{i}")} for i in range(3)])
    selected = select_daily_items({"grammar": items}, distribution={"grammar": 5}, total_count=5,
                                  rng=random.Random(1), level_order=daily_level_fallback_order("N3"))
    assert [item["level"] for item in selected[:3]] == ["N4"] * 3
    assert len(selected) == 5
    assert select_daily_items({}, distribution={"grammar": 5}, total_count=5) == []


def test_create_daily_task_returns_409_when_every_source_is_empty(db, monkeypatch):
    import app.services.daily_task_service as service

    session, user_id = db
    monkeypatch.setattr(service, "_yesterday_sources", lambda *_: set())
    for name in ("_grammar_candidates", "_kanji_candidates", "_vocab_candidates", "_flashcard_candidates", "_reading_candidates"):
        monkeypatch.setattr(service, name, lambda *_: [])
    with pytest.raises(DailyTaskError) as error:
        create_daily_task(session, user_id, date(2026, 8, 1), "N3")
    assert (error.value.code, error.value.status_code) == ("not_enough_content", 409)


@pytest.mark.parametrize(
    "item_type,question_type,answer,key,expected",
    [
        ("grammar", "fill_blank", "は", {"correct_answer": "は"}, True),
        ("grammar", "reorder", ["私", "は", "学生"], {"correct_answer": "私は学生"}, True),
        ("grammar", "true_false", True, {"correct_answer": True}, True),
        ("grammar", "conjugation", "ガクセイ", {"correct_answer": "がくせい"}, True),
        ("kanji", "kanji_meaning", "ngày", {"correct_answer": "ngày"}, True),
        ("vocab", "vocab_meaning", "giáo viên", {"correct_answer": "giáo viên"}, True),
        ("flashcard", "self_recall", "Đã nhớ", {"correct_answer": "Đã nhớ"}, True),
        ("flashcard", "self_recall", "Chưa nhớ", {"correct_answer": "Đã nhớ"}, False),
    ],
)
def test_grades_daily_question_types(item_type, question_type, answer, key, expected):
    assert grade_daily_answer(item_type, question_type, answer, key) is expected


def test_reward_breakdown_includes_perfect_streak_and_milestone():
    result = calculate_reward_breakdown(correct_count=6, gradable_count=6, streak=7)
    assert result == {
        "base_points": 20,
        "correct_points": 12,
        "perfect_bonus": 10,
        "streak_bonus": 14,
        "streak_milestone_bonus": 50,
        "total_points": 106,
    }
    assert calculate_reward_breakdown(2, 3, 1)["perfect_bonus"] == 0


def test_streak_transition_for_consecutive_completion(db):
    session, user_id = db
    profile = update_streak_on_completion(session, user_id, date(2026, 5, 1))
    assert profile.current_streak == 1
    profile = update_streak_on_completion(session, user_id, date(2026, 5, 2))
    assert profile.current_streak == 2
    profile = update_streak_on_completion(session, user_id, date(2026, 5, 2))
    assert profile.current_streak == 2
    profile = update_streak_on_completion(session, user_id, date(2026, 5, 4))
    assert profile.current_streak == 1
    assert profile.longest_streak == 2


def test_completing_same_task_twice_does_not_award_twice(db):
    session, user_id = db
    today = pet_service.app_day(datetime.now(timezone.utc))
    pet_service.adopt(session, user_id, "cat", "Hana")
    task = DailyTask(user_id=user_id, task_date=today, status="in_progress", total_items=2, correct_count=1)
    session.add(task)
    session.flush()
    answered_at = datetime.now(timezone.utc)
    session.add_all([
        DailyTaskItem(daily_task_id=task.id, position=1, item_type="grammar", source_id="1",
                      question_type="fill_blank", payload={}, answer_key={}, user_answer="x",
                      is_correct=True, answered_at=answered_at),
        DailyTaskItem(daily_task_id=task.id, position=2, item_type="flashcard", source_id="2",
                      question_type="self_recall", payload={}, answer_key={}, user_answer="Chưa nhớ",
                      is_correct=False, answered_at=answered_at),
    ])
    session.flush()

    first = complete_daily_task(session, task, user_id, today)
    balance_after_first = first["balance"]
    second = complete_daily_task(session, task, user_id, today)
    assert task.status == "completed"
    assert second == first
    assert second["balance"] == balance_after_first
    assert session.query(PointTransaction).filter(PointTransaction.user_id == user_id).count() == 2
    assert first["balance"] == 34
    event = session.query(PetEvent).filter_by(user_id=user_id).one()
    assert (event.source, event.base_exp, event.bonus_exp, event.gold_delta) == ("daily", pet_config.DAILY_EXP, 1, 0)
    assert pet_service.claim_study(session, user_id, today)["pet"]["exp"] == 19
    assert session.query(PetEvent).count() == 1
    session.rollback()
    assert session.query(PointTransaction).count() == session.query(PetEvent).count() == 0


def test_get_or_create_returns_existing_task_for_same_date(db):
    session, user_id = db
    task = DailyTask(user_id=user_id, task_date=date(2026, 7, 4), status="in_progress", total_items=5)
    session.add(task)
    session.commit()
    found, created = get_or_create_daily_task(session, user_id, date(2026, 7, 4), "N5")
    assert found.id == task.id
    assert created is False
    assert session.query(DailyTask).filter_by(user_id=user_id, task_date=date(2026, 7, 4)).count() == 1


def test_unremembered_flashcard_updates_vocab_wrong_stats(db):
    session, user_id = db
    item = DailyTaskItem(
        item_type="flashcard", source_id="vocab-7", answer_key={"stats_item_type": "vocab"},
    )
    update_study_stats(session, user_id, item, is_correct=False)
    session.flush()
    stat = session.query(StudyItemStat).filter_by(user_id=user_id, item_type="vocab", item_id="vocab-7").one()
    assert stat.attempts == 1
    assert stat.wrong_count == 1
    assert stat.last_wrong_at is not None


def _same_level_bank(monkeypatch, sizes):
    from app.services import daily_task_service as service, daily_listening
    calls = []
    words = ['猫雨青', '花火川', '電車駅', '森木山', '水空海', '春風雪', '朝日月', '赤白黒', '北南西', '右左中']
    def grammar(_db, _user, level, _yesterday):
        calls.append(level)
        return [dict(item_type='grammar', source_id=f'{level}-{index}', question_type='fill_blank',
                     level=level, payload={'prompt': words[index], 'level': level, 'options': ['A','B']},
                     answer_key={'correct_answer': 'A'}) for index in range(sizes.get(level, 0))]
    monkeypatch.setattr(service, '_grammar_candidates', grammar)
    for name in ('_kanji_candidates', '_vocab_candidates', '_flashcard_candidates', '_reading_candidates'):
        monkeypatch.setattr(service, name, lambda *_: [])
    monkeypatch.setattr(daily_listening, 'listening_candidates', lambda *_: [])
    return calls


def test_new_daily_tasks_stay_at_requested_level_even_when_other_levels_have_content(db, monkeypatch):
    session, user_id = db
    calls = _same_level_bank(monkeypatch, {'N3': 10, 'N4': 10, 'N2': 10})
    task = create_daily_task(session, user_id, date(2026, 12, 6), 'N3')
    items = session.query(DailyTaskItem).filter_by(daily_task_id=task.id).all()
    assert calls == ['N3']
    assert len(items) == 10
    assert all(item.payload['level'] == 'N3' and not item.payload['selection']['fallback'] for item in items)


def test_daily_reuses_same_level_before_borrowing_unseen_questions(db, monkeypatch):
    session, user_id = db
    _same_level_bank(monkeypatch, {'N3': 10, 'N4': 10})
    create_daily_task(session, user_id, date(2026, 12, 5), 'N3')
    task = create_daily_task(session, user_id, date(2026, 12, 6), 'N3')
    items = session.query(DailyTaskItem).filter_by(daily_task_id=task.id).all()
    assert len(items) == 10
    assert all(item.payload['level'] == 'N3' and item.payload['selection']['review_mode'] for item in items)


def test_daily_shortage_never_fills_with_other_jlpt_levels(db, monkeypatch):
    session, user_id = db
    _same_level_bank(monkeypatch, {'N3': 4, 'N4': 10, 'N2': 10})
    with pytest.raises(DailyTaskError) as error:
        create_daily_task(session, user_id, date(2026, 12, 6), 'N3')
    assert error.value.code == 'not_enough_content'
    assert error.value.selection_report['available'] == 4
    assert session.query(DailyTask).count() == 0


def test_existing_daily_answers_are_preserved_after_level_policy_changes(db):
    session, user_id = db
    task = DailyTask(user_id=user_id, task_date=date(2026, 12, 5), status='completed', total_items=1,
                     points_awarded=37, correct_count=0, streak_after=3)
    session.add(task); session.flush()
    item = DailyTaskItem(daily_task_id=task.id, position=1, item_type='grammar', source_id='old-N4', question_type='reorder',
                         payload={'level': 'N4', 'tokens': ['映画を','見る']}, answer_key={'correct_answer': ['映画を','見る']},
                         user_answer=['見る','映画を'], is_correct=False, answered_at=datetime.now(timezone.utc))
    session.add(item); session.commit()
    found, created = get_or_create_daily_task(session, user_id, task.task_date, 'N3')
    assert not created and found.id == task.id
    assert item.payload['level'] == 'N4' and item.user_answer == ['見る','映画を']
    assert found.points_awarded == 37 and session.query(PointTransaction).count() == 0


def test_today_review_returns_saved_answers_for_the_owner_without_awarding_again(db, monkeypatch):
    from fastapi import FastAPI, Header
    from fastapi.testclient import TestClient
    from app.api import daily
    from app.core.auth import get_current_active_user
    from app.core.database import get_db
    session, user_id = db
    other = User(email='review-other@example.test', username='review-other', hashed_password='test')
    session.add(other); session.flush()
    today = date(2026, 12, 5)
    for owner, character in [(user_id, '水'), (other.id, '火')]:
        task = DailyTask(user_id=owner, task_date=today, status='completed', total_items=1, points_awarded=20, correct_count=1, streak_after=1)
        session.add(task); session.flush()
        session.add(DailyTaskItem(daily_task_id=task.id, position=1, item_type='kanji', source_id=character, question_type='kanji_meaning',
            payload={'kanji': character, 'level':'N3'}, answer_key={'correct_answer': character}, user_answer=character,
            is_correct=True, answered_at=datetime.now(timezone.utc)))
    session.commit()
    monkeypatch.setattr(daily, 'app_today', lambda: today)
    monkeypatch.setattr(daily, 'explain_daily', lambda *args: {'reason': 'saved explanation'})
    app = FastAPI(); app.include_router(daily.router)
    app.dependency_overrides[get_db] = lambda: session
    def auth(x_test_user: int = Header(user_id)):
        return session.get(User, x_test_user)
    app.dependency_overrides[get_current_active_user] = auth
    client = TestClient(app)
    for owner, character in [(user_id, '水'), (other.id, '火')]:
        data = client.get('/daily/today', headers={'x-test-user': str(owner)}).json()
        assert data['status'] == 'completed'
        assert data['items'][0]['user_answer'] == data['items'][0]['correct_answer'] == character
        assert data['items'][0]['explanation_details']['reason'] == 'saved explanation'
        assert client.get('/daily/today', headers={'x-test-user': str(owner)}).json() == data
    assert session.query(PointTransaction).count() == 0
    assert session.query(DailyTask).count() == 2


def test_daily_mix_survives_exhaustion_and_grades_reading(db, monkeypatch):
    from collections import Counter
    from datetime import timedelta
    from app.services import daily_task_service as service, daily_listening
    from app.services.daily_reading import reading_candidates

    session, uid = db

    def bank(kind, size):
        def builder(_db, _uid, level, _seen):
            return [{"item_type": kind, "source_id": str(i), "question_type": kind + "_test",
                     "payload": {"level": level, "prompt": f"{kind} {i}", "options": ["a", "b"]},
                     "answer_key": {"correct_answer": "a"}} for i in range(size)]
        return builder

    monkeypatch.setattr(service, "_grammar_candidates", bank("grammar", 3))
    monkeypatch.setattr(service, "_kanji_candidates", bank("kanji", 100))
    monkeypatch.setattr(service, "_vocab_candidates", bank("vocab", 15))
    monkeypatch.setattr(service, "_flashcard_candidates", lambda *_: [])
    monkeypatch.setattr(daily_listening, "listening_candidates", bank("listening", 1))
    for offset in range(10):
        day = date(2026, 9, 1) + timedelta(days=offset)
        task = create_daily_task(session, uid, day, 'N5')
        items = session.query(DailyTaskItem).filter_by(daily_task_id=task.id).all()
        assert len(items) == 10
        counts = Counter(i.item_type for i in items)
        assert 1 <= counts['kanji'] <= 2 and counts['listening'] >= 1
        assert len({(i.item_type, i.source_id) for i in items}) == 10
        reading = next(i for i in items if i.question_type == 'reading_comprehension')
        answer = reading.answer_key['correct_answer']
        assert 'correct_answer' not in reading.payload
        assert len(set(reading.payload['options'])) == 4
        assert grade_daily_answer(reading.item_type, reading.question_type, answer, reading.answer_key)
        if offset:
            assert next(i for i in items if i.item_type == 'listening').payload['selection']['review_mode']
        session.flush()

    for level in ('N5','N4','N3','N2','N1'):
        rows = reading_candidates(None, uid, level, set())
        assert rows and len({r['source_id'] for r in rows}) == len(rows)
        assert all(r['payload']['level'] == level and r['answer_key']['correct_answer'] in r['payload']['options'] for r in rows)
