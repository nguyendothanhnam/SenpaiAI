"""Versioned, bounded personal archives. No ORM objects or credentials are serialized."""
import csv
import json
import tempfile
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from html import escape
from zoneinfo import ZoneInfo

from fastapi.responses import FileResponse
from starlette.background import BackgroundTask
from sqlalchemy import case, select, func, inspect

from ..models import database as m
from ..core.config import settings
from .ai_plans import summary as ai_summary

SCHEMA_VERSION = 2
MAX_BYTES = 50 * 1024 * 1024
MAX_ROW_BYTES = 2 * 1024 * 1024
MAX_ROWS = 100_000


def export_day():
    return datetime.now(ZoneInfo(settings.app_timezone)).date().isoformat()

# Explicit model registry; child tables are scoped through their owning parent.
MODELS = [m.User, m.UserBadge, m.WeeklyLearningGoal, m.ChatFolder, m.ChatConversation,
          m.ChatHistory, m.VoiceConversation, m.ChatAnswerFeedback, m.GrammarTranslationReport, m.MinigameRewardRound,
          m.AiAdmin, m.AiPlanAssignment, m.AiTokenUsage, m.AiUsageEvent, m.AiUsageDaily,
          m.AiPackageAssignment, m.AiPackageLimitOverride, m.AiQuotaEntry,
          m.AiFreePolicySnapshot, m.AiOrder, m.OrderRecord, m.AiPayment, m.AiOrderEvent, m.AiSubscription, m.AiRefund, m.AiOrderRequest,
          m.LearningSession, m.DailyTask, m.DailyTaskItem, m.StudyItemStat,
          m.UserGameProfile, m.PointTransaction, m.UserUnlockedItem,
          m.UserPet, m.PetEvent, m.PetInventory, m.PetEquipment,
          m.GrammarPracticeAttempt, m.ListeningAttempt, m.PlacementAttempt,
          m.PlacementAttemptItem, m.ExerciseHistory, m.ExerciseDelivery,
          m.FlashcardDeck, m.FlashcardCard, m.FlashcardProgress,
          m.FlashcardSession, m.FlashcardAssessment, m.FlashcardTransfer,
          m.ReminderSettings, m.Notification, m.UserKanjiNote, m.UserKanjiStudyProgress,
          m.KanjiWritingAttempt, m.KanjiWritingReport, m.MinigameLearningEvent, m.ShiritoriMatch, m.ShiritoriAction,
          m.MinigameRoomPlayer, m.MinigameRoomAction, m.MinigameRoomAnswer, m.MinigameRoomResult,
          m.InternshipProfile, m.InternshipSession, m.ListeningLesson, m.GrammarQuestion, m.Document, m.GrammarLessonProgress, m.GrammarGeneratedSet]

# Frozen public field lists are populated below, never from row.__dict__.
FIELDS = {'minigame_reward_rounds':['id','user_id','client_id','game','level','started_at','finished_at','coins','result','pet_context'], 'grammar_translation_reports':['id','user_id','text','translation','comment','created_at'], 'grammar_generated_sets': ['id','user_id','title','jlpt_level','question_ids','question_types','report','last_session_id','created_at'], 'grammar_lesson_progress': ['user_id', 'lesson_id', 'status', 'updated_at'],
 'documents': ['id', 'user_id', 'title', 'content', 'document_type', 'jlpt_level', 'tags', 'source_url', 'created_at', 'updated_at'],
 'user_badges': ['user_id', 'badge_code', 'tier', 'earned_at', 'progress_snapshot', 'coins_granted', 'seen_at', 'pin_slot'],
 'ai_admins': ['user_id'],
 'ai_plan_assignments': ['user_id', 'plan_code', 'assigned_at'],
 'ai_order_requests': ['order_code', 'created_at'],
 'order_records': ['order_code','receipt_number','policy_version','accepted_at','language','review_after','support_at','support_status'],
 'ai_free_policy_snapshots': ['user_id', 'previous'],
 'ai_orders': ['code','package_code','version','amount','currency','state','provider','sandbox','created_at','expires_at','paid_at'],
 'ai_payments': ['order_code','amount','currency','state','created_at'],
 'ai_order_events': ['order_code','kind','before','after','created_at'],
 'ai_subscriptions': ['id','order_code','package_code','version','source','starts_at','ends_at','grace_until','state','renewed_from'],
 'ai_refunds': ['order_code','amount','state','created_at','settled_at'],
 'ai_package_assignments': ['id', 'user_id', 'package_code', 'pinned_version', 'starts_at', 'ends_at', 'reason', 'source'],
 'ai_package_limit_overrides': ['user_id', 'kind', 'value', 'expires_at', 'reason', 'created_at'],
 'ai_quota_entries': ['id', 'user_id', 'day', 'started_at', 'feature', 'kind', 'reserved_tokens',
                      'charged_tokens', 'settled', 'violation'],
 'ai_token_usage': ['id', 'user_id', 'period', 'started_at', 'plan_code', 'plan_version', 'provider',
                    'reserved_tokens', 'input_tokens', 'output_tokens', 'charged_tokens', 'status'],
 'ai_usage_events': ['id', 'user_id', 'day', 'started_at', 'feature', 'provider', 'model', 'input_tokens',
                     'output_tokens', 'estimated', 'duration_ms', 'outcome', 'error_type',
                     'estimated_cost_microusd', 'cache_hit'],
 'ai_usage_daily': ['day', 'user_id', 'feature', 'provider', 'model', 'input_tokens', 'output_tokens',
                    'calls', 'failures', 'timeouts', 'estimates', 'estimated_cost_microusd', 'priced_calls', 'cache_hits'],
 'user_pets': ['user_id', 'species', 'name', 'enabled', 'level', 'exp', 'satiety_value', 'happiness',
               'adopted_at', 'state_updated_at', 'last_interaction_at', 'enabled_since', 'last_fed_date', 'last_study_date',
               'food_exp_day', 'food_exp_bonus'],
 'pet_inventory': ['user_id', 'item_id', 'quantity'],
 'pet_equipment': ['user_id', 'slot', 'item_id'],
 'pet_events': ['id', 'user_id', 'source', 'source_id', 'app_day', 'base_exp', 'bonus_exp', 'gold_delta', 'created_at'],
 'user_kanji_study_progress': ['user_id', 'character', 'level', 'method', 'reviewed_at'],
 'users': ['id',
           'email',
           'username',
           'is_active',
           'last_login_at',
           'locked_at',
           'locked_until',
           'role',
           'ai_locked',
           'created_at',
           'updated_at',
           'current_jlpt_level',
           'placement_override',
           'learning_goals',
           'exercise_points',
           'ui_language',
           'avatar_type',
           'avatar_code',
           'avatar_color',
           'avatar_updated_at',
           'avatar_upload_window_at',
           'avatar_upload_attempts'],
 'weekly_learning_goals': ['user_id', 'study_days', 'lessons', 'updated_at'],
 'chat_folders': ['id', 'user_id', 'name', 'sort_order', 'created_at'],
 'chat_conversations': ['id',
                        'user_id',
                        'folder_id',
                        'title',
                        'title_is_auto',
                        'is_pinned',
                        'mode',
                        'created_at',
                        'last_activity_at'],
 'chat_history': ['id',
                  'user_id',
                  'question',
                  'answer',
                  'jlpt_level',
                  'grammar_points',
                  'translation',
                  'sources',
                  'input_mode',
                  'conversation_id',
                  'scenario',
                  'feedback',
                  'created_at'],
 'voice_conversations': ['id',
                         'user_id',
                         'scenario_id',
                         'jlpt_level',
                         'status',
                         'started_at',
                         'ended_at',
                         'summary'],
 'chat_answer_feedback': ['id',
                          'user_id',
                          'conversation_id',
                          'chat_history_id',
                          'rating',
                          'comment',
                          'created_at',
                          'updated_at'],
 'learning_sessions': ['id',
                       'user_id',
                       'session_type',
                       'topic',
                       'difficulty_level',
                       'duration_minutes',
                       'questions_answered',
                       'correct_answers',
                       'created_at',
                       'completed_at'],
 'daily_tasks': ['id',
                 'user_id',
                 'task_date',
                 'status',
                 'total_items',
                 'correct_count',
                 'points_awarded',
                 'streak_after',
                 'created_at',
                 'completed_at'],
 'daily_task_items': ['id',
                      'daily_task_id',
                      'position',
                      'item_type',
                      'source_id',
                      'question_type',
                      'payload',
                      'answer_key',
                      'user_answer',
                      'is_correct',
                      'time_spent_ms',
                      'answered_at'],
 'study_item_stats': ['id',
                      'user_id',
                      'item_type',
                      'item_id',
                      'attempts',
                      'wrong_count',
                      'last_wrong_at',
                      'last_seen_at'],
 'user_game_profiles': ['user_id',
                        'points_balance',
                        'current_streak',
                        'longest_streak',
                        'last_completed_date',
                        'active_theme_id',
                        'active_background_id',
                        'updated_at'],
 'point_transactions': ['id',
                        'user_id',
                        'amount',
                        'reason',
                        'ref_type',
                        'ref_id',
                        'balance_after',
                        'created_at'],
 'user_unlocked_items': ['id', 'user_id', 'item_type', 'item_id', 'price_paid', 'unlocked_at'],
 'grammar_practice_attempts': ['id',
                               'user_id',
                               'learning_session_id',
                               'question_id',
                               'grammar_rule_id',
                               'jlpt_level',
                               'question_type',
                               'user_answer',
                               'is_correct',
                               'time_spent_ms',
                               'created_at'],
 'listening_attempts': ['id',
                        'user_id',
                        'lesson_id',
                        'mode',
                        'score',
                        'details',
                        'duration_ms',
                        'created_at'],
 'placement_attempts': ['id',
                        'user_id',
                        'status',
                        'language',
                        'questions',
                        'answers',
                        'available_levels',
                        'target_level',
                        'skill_scores',
                        'recommended_level',
                        'result',
                        'created_at',
                        'completed_at',
                        'confirmed_at',
                        'assessment_mode',
                        'selected_level',
                        'estimated_level',
                        'expires_at',
                        'total_score',
                        'scoring_version',
                        'estimation_version',
                        'revision'],
 'placement_attempt_items': ['id',
                             'attempt_id',
                             'question_id',
                             'source_key',
                             'position',
                             'snapshot',
                             'user_answer',
                             'is_correct',
                             'revision',
                             'answered_at'],
 'exercise_history': ['id',
                      'user_id',
                      'source_type',
                      'source_id',
                      'normalized_content',
                      'jlpt_level',
                      'skill',
                      'served_count',
                      'last_served_at',
                      'last_result',
                      'last_answered_at',
                      'correct_streak',
                      'due_at',
                      'last_context'],
 'exercise_deliveries': ['id',
                         'user_id',
                         'history_id',
                         'source_type',
                         'source_id',
                         'context',
                         'context_ref',
                         'served_at',
                         'answered_at',
                         'result'],
 'flashcard_decks': ['id',
                     'user_id',
                     'title',
                     'description',
                     'jlpt_level',
                     'topic',
                     'is_private',
                     'created_at',
                     'updated_at'],
 'flashcard_cards': ['id', 'deck_id', 'position', 'front', 'back', 'reading', 'note'],
 'flashcard_progress': ['user_id',
                        'card_id',
                        'state',
                        'stage',
                        'due_at',
                        'correct',
                        'wrong',
                        'last_reviewed_at',
                        'starred'],
 'flashcard_sessions': ['id',
                        'user_id',
                        'mode',
                        'card_count',
                        'correct',
                        'wrong',
                        'duration_seconds',
                        'results',
                        'created_at'],
 'flashcard_assessments': ['id',
                           'user_id',
                           'deck_id',
                           'mode',
                           'status',
                           'questions',
                           'result',
                           'created_at'],
 'flashcard_transfers': ['id', 'user_id', 'source_key', 'deck_id', 'created_at'],
 'reminder_settings': ['user_id',
                       'enabled',
                       'timezone',
                       'reminder_time',
                       'days_of_week',
                       'types',
                       'quiet_start',
                       'quiet_end',
                       'push_enabled',
                       'max_per_day',
                       'snooze_until',
                       'updated_at'],
 'notifications': ['id',
                   'user_id',
                   'type',
                   'title',
                   'body',
                   'url',
                   'data',
                   'dedupe_key',
                   'created_at',
                   'read_at',
                   'push_sent_at'],
 'user_kanji_notes': ['id',
                      'user_id',
                      'kanji',
                      'sino_vietnamese',
                      'meaning_vi',
                      'mnemonic',
                      'updated_at'],
 'kanji_writing_attempts': ['id',
                            'user_id',
                            'attempt_key',
                            'kanji',
                            'jlpt_level',
                            'mode',
                            'result',
                            'elapsed_seconds',
                            'created_at'],
 'kanji_writing_reports': ['id',
                           'user_id',
                           'report_key',
                           'attempt_key',
                           'kanji',
                           'strokes',
                           'result',
                           'comment',
                           'created_at'],
 'minigame_learning_events': ['id',
                              'user_id',
                              'event_key',
                              'game',
                              'source_type',
                              'source_id',
                              'action',
                              'answer',
                              'jlpt_level',
                              'created_at'],
 'internship_profiles': ['user_id',
                         'current_industry',
                         'current_level',
                         'exp_points',
                         'company_name',
                         'job_title',
                         'interview_passed',
                         'total_interviews',
                         'total_scenarios_completed',
                         'manner_score_avg',
                         'keigo_score_avg',
                         'created_at',
                         'updated_at'],
 'internship_sessions': ['id',
                         'user_id',
                         'session_type',
                         'industry',
                         'level',
                         'scenario_id',
                         'status',
                         'current_turn',
                         'max_turns',
                         'overall_score',
                         'grammar_score',
                         'keigo_score',
                         'manner_score',
                         'turns_data',
                         'final_feedback',
                         'offer_letter',
                         'created_at',
                         'completed_at'],
 'listening_lessons': ['id',
                       'title',
                       'jlpt_level',
                       'topic',
                       'description',
                       'segments',
                       'duration_ms',
                       'source',
                       'is_published',
                       'created_by',
                       'source_document_id',
                       'video_url', 'video_provider', 'video_id', 'source_note',
                       'created_at'],
 'grammar_questions': ['id',
                       'grammar_rule_id',
                       'jlpt_level',
                       'question_type',
                       'prompt',
                       'payload',
                       'correct_answer',
                       'accepted_answers',
                       'explanation_vi',
                       'examples',
                       'source',
                       'is_active',
                       'created_by_user_id',
                       'source_document_id',
                       'created_at']}


FIELDS["shiritori_matches"] = ["id", "user_id", "level", "difficulty", "mode", "state", "created_at",
                               "opens_at", "deadline_at", "finished_at"]
FIELDS["shiritori_actions"] = ["id", "user_id", "match_id", "kind", "response", "created_at"]
FIELDS["minigame_room_players"] = ["room_code", "user_id", "seat", "joined_at", "left_at", "answers",
                                   "display_name", "avatar", "ready", "last_seen_at", "score", "rank"]
FIELDS["minigame_room_actions"] = ["user_id", "request_id", "command", "result", "created_at"]
FIELDS["minigame_room_answers"] = ["round_id", "user_id", "submission", "received_at", "correct", "score", "attempts"]
FIELDS["minigame_room_results"] = ["room_code", "user_id", "match_number", "game", "level", "score", "rank",
                                   "correct_count", "average_ms", "outcome", "finished_at"]


def export_statement(model, fields, user_id):
    columns = [getattr(model, field) for field in fields]
    if model is m.MinigameRoomAnswer:
        round_ended = select(m.MinigameRoomRound.ended_at).where(m.MinigameRoomRound.id == model.round_id).scalar_subquery()
        columns = [case((round_ended.is_not(None), column)) if field in ("correct", "score") else column
                   for field, column in zip(fields, columns)]
        # Timing and the retained scoring attempt can reveal kana correctness.
        columns = [case((round_ended.is_not(None), column)) if field in ("received_at", "submission") else column
                   for field, column in zip(fields, columns)]
    return select(*columns).where(scoped(model, user_id)).order_by(*model.__table__.primary_key.columns)


def scoped(model, uid):
    if model in (m.OrderRecord, m.AiOrderEvent, m.AiPayment, m.AiRefund):
        return model.order_code.in_(select(m.AiOrder.code).where(m.AiOrder.user_id == uid))
    if model is m.User:
        return model.id == uid
    if model is m.DailyTaskItem:
        return model.daily_task_id.in_(select(m.DailyTask.id).where(m.DailyTask.user_id == uid))
    if model is m.PlacementAttemptItem:
        return model.attempt_id.in_(select(m.PlacementAttempt.id).where(m.PlacementAttempt.user_id == uid))
    if model is m.FlashcardCard:
        return model.deck_id.in_(select(m.FlashcardDeck.id).where(m.FlashcardDeck.user_id == uid))
    if model is m.ListeningLesson:
        return model.created_by == uid
    if model is m.GrammarQuestion:
        return model.created_by_user_id == uid
    return model.user_id == uid


def encode(value):
    return json.dumps(value, ensure_ascii=False, default=str, separators=(',', ':'))


def export_ai_data(db, user_id):
    assignment = db.get(m.AiPlanAssignment, user_id)
    return {
        **{model.__tablename__: [dict(r) for r in db.execute(
            export_statement(model, FIELDS[model.__tablename__], user_id)).mappings()]
           for model in (m.AiOrder, m.OrderRecord, m.AiPayment, m.AiOrderEvent, m.AiSubscription, m.AiRefund)},
        **ai_summary(db, user_id),
        "assigned_at": assignment.assigned_at if assignment else None,
        "can_manage": db.get(m.User, user_id).role == "admin",
        "usage": [dict(row) for row in db.execute(
            export_statement(m.AiTokenUsage, FIELDS['ai_token_usage'], user_id)
        ).mappings()],
        "events": [dict(row) for row in db.execute(
            export_statement(m.AiUsageEvent, FIELDS["ai_usage_events"], user_id)).mappings()],
        "daily": [dict(row) for row in db.execute(
            export_statement(m.AiUsageDaily, FIELDS["ai_usage_daily"], user_id)).mappings()],
        "package_assignments": [dict(row) for row in db.execute(
            export_statement(m.AiPackageAssignment, FIELDS["ai_package_assignments"], user_id)).mappings()],
        "limit_overrides": [dict(row) for row in db.execute(
            export_statement(m.AiPackageLimitOverride, FIELDS["ai_package_limit_overrides"], user_id)).mappings()],
        "quota_entries": [dict(row) for row in db.execute(
            export_statement(m.AiQuotaEntry, FIELDS["ai_quota_entries"], user_id)).mappings()],
    }


def export_badge_data(db, user_id):
    fields = FIELDS["user_badges"]
    statement = select(*(getattr(m.UserBadge, field) for field in fields)).where(m.UserBadge.user_id == user_id)
    return [dict(zip(fields, row)) for row in db.execute(statement.order_by(m.UserBadge.badge_code, m.UserBadge.tier))]


def export_shiritori_data(db, user_id):
    result = {}
    for key, model in (("matches", m.ShiritoriMatch), ("actions", m.ShiritoriAction)):
        fields = FIELDS[model.__tablename__]
        statement = select(*(getattr(model, field) for field in fields)).where(model.user_id == user_id)
        result[key] = [dict(zip(fields, row)) for row in db.execute(statement.order_by(model.created_at, model.id))]
    return result


def export_room_data(db, user_id):
    result = {}
    tables = inspect(db.connection())
    for key, model in (("players", m.MinigameRoomPlayer), ("actions", m.MinigameRoomAction),
                       ("answers", m.MinigameRoomAnswer), ("results", m.MinigameRoomResult)):
        name = model.__tablename__
        fields = FIELDS[name]
        statement = export_statement(model, fields, user_id)
        result[key] = ([dict(zip(fields, row)) for row in db.execute(statement)]
                       if tables.has_table(name) else [])
    return result


def legacy_pet_data(db, user_id):
    limit = 100
    tables = inspect(db.connection())
    result = {"pet": None, "recent_events": [], "events_truncated": False, "inventory": [], "equipment": []}
    if tables.has_table("user_pets"):
        fields = FIELDS["user_pets"]
        row = db.execute(select(*(getattr(m.UserPet, field) for field in fields)).where(m.UserPet.user_id == user_id)).first()
        if row:
            result["pet"] = dict(zip(fields, row))
    if tables.has_table("pet_events"):
        fields = FIELDS["pet_events"]
        query = select(*(getattr(m.PetEvent, field) for field in fields)).where(m.PetEvent.user_id == user_id)
        rows = db.execute(query.order_by(m.PetEvent.id.desc()).limit(limit + 1)).all()
        result["recent_events"] = [dict(zip(fields, row)) for row in rows[:limit]]
        result["events_truncated"] = len(rows) > limit
    for key, model in (("inventory", m.PetInventory), ("equipment", m.PetEquipment)):
        if tables.has_table(model.__tablename__):
            fields = FIELDS[model.__tablename__]
            statement = select(*(getattr(model, field) for field in fields)).where(model.user_id == user_id)
            rows = db.execute(statement.order_by(*model.__table__.primary_key.columns)).all()
            result[key] = [dict(zip(fields, row)) for row in rows]
    return result


def spreadsheet(value):
    text = encode(value) if isinstance(value, (dict, list)) else '' if value is None else str(value)
    # Formula neutralization also covers leading whitespace, CR, TAB and LF.
    return "'" + text if text.lstrip().startswith(('=', '+', '-', '@')) or text.startswith(('\t', '\r', '\n')) else text


def build_archive(db, user, kind):
    from .avatar_media import avatar_export, read_avatar
    from .auth_throttle import account_windows

    avatar_image = read_avatar(user.avatar_upload_key)
    avatar_record = avatar_export(avatar_image)
    temp = tempfile.TemporaryDirectory(prefix='senpaiai-export-')
    root = Path(temp.name)
    counts, warnings = {}, []
    metadata = {'schema_version': SCHEMA_VERSION, 'export_date': datetime.now(timezone.utc).isoformat(),
                'limits': {'bytes': MAX_BYTES, 'row_bytes': MAX_ROW_BYTES, 'rows_per_table': MAX_ROWS},
                'unavailable': ['documents_without_owner', 'device_only_data', 'original_uploaded_files']}
    try:
        total = len(avatar_record["content"]) if avatar_record else 0
        if user.avatar_upload_key and not avatar_record:
            warnings.append({'table': 'users', 'reason': 'avatar_file_unavailable'})
        database = inspect(db.connection())
        with (root / 'data.json').open('w', encoding='utf-8') as output:
            output.write('{"schema_version":2,"tables":{')
            for index, model in enumerate(MODELS):
                name = model.__tablename__
                fields = FIELDS[name]
                statement = export_statement(model, fields, user.id).limit(MAX_ROWS + 1)
                if index:
                    output.write(',')
                output.write(encode(name) + ':[')
                count = 0
                with (root / f'{name}.csv').open('w', encoding='utf-8-sig', newline='') as csvfile:
                    writer = csv.writer(csvfile)
                    writer.writerow(fields)
                    available = database.has_table(name)
                    if not available:
                        warnings.append({'table': name, 'reason': 'table_unavailable'})
                    result = (db.execute(statement.execution_options(stream_results=True, yield_per=1))
                              if available else None)
                    try:
                        skipped = 0
                        for scanned, row in enumerate(result if result is not None else ()):
                            payload = encode(dict(zip(fields, row)))
                            size = len(payload.encode('utf-8'))
                            if size > MAX_ROW_BYTES:
                                skipped += 1
                                continue
                            if scanned >= MAX_ROWS or total + size > MAX_BYTES:
                                warnings.append({'table': name, 'reason': 'limit_reached'})
                                break
                            if count:
                                output.write(',')
                            output.write(payload)
                            writer.writerow([spreadsheet(v) for v in row])
                            total += size
                            count += 1
                        if skipped:
                            warnings.append({'table': name, 'reason': 'row_too_large', 'omitted_rows': skipped})
                    finally:
                        if result is not None:
                            result.close()
                output.write(']')
                counts[name] = count
            windows = account_windows(db, user.email) if database.has_table("auth_attempt_windows") else []
            output.write(',"auth_attempt_windows":' + encode(windows))
            counts["auth_attempt_windows"] = len(windows)
            metadata.update(counts=counts, warnings=warnings, truncated=bool(warnings))
            output.write('},"metadata":' + encode(metadata))
            if avatar_record:
                output.write(',"avatar_image":' + encode(avatar_record))
            output.write('}')
        if kind == 'zip':
            guide = ['HƯỚNG DẪN BẢN XUẤT SENPAIAI', 'data.json: toàn bộ dữ liệu cá nhân trên máy chủ theo lược đồ phiên bản 2.',
                     'metadata.counts: số bản ghi thực xuất; warnings/truncated: phần bị cắt hoặc bỏ qua.',
                     'Giới hạn: 50 MiB dữ liệu JSON, 2 MiB mỗi bản ghi, 100.000 bản ghi mỗi bảng.',
                     'CSV: UTF-8 BOM cho Excel; hàng đầu là tên cột; ô JSON giữ cấu trúc lồng nhau.',
                     "Ô có nguy cơ công thức được thêm dấu nháy đơn ở đầu. Giá trị gốc nằm trong JSON.",
                     'Không gồm mật khẩu, token, đăng ký push, bí mật hệ thống, tệp gốc đã tải lên hoặc dữ liệu chỉ lưu trên thiết bị.',
                     'documents không có chủ sở hữu: không xuất thư viện chung để tránh lộ dữ liệu người khác.', '']
            if avatar_image:
                guide.append('avatar.webp là bản ảnh đại diện đã xử lý đang dùng trong hồ sơ.')
            for model in MODELS:
                name = model.__tablename__
                guide.append(f'{name}.csv — {TABLE_LABELS[name]}; {counts[name]} bản ghi.')
                column_labels = COLUMN_LABELS | _LABELS["table_columns"].get(name, {})
                guide.extend(f'  {field}: {column_labels.get(field, field.replace("_", " "))}' for field in FIELDS[name])
            (root / 'HUONG_DAN.txt').write_text('\n'.join(guide), encoding='utf-8-sig')
            path = root / 'archive.zip'
            with zipfile.ZipFile(path, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
                if avatar_image:
                    archive.writestr("avatar.webp", avatar_image)
                for item in root.iterdir():
                    if item.suffix in ('.json', '.csv', '.txt'):
                        archive.write(item, item.name)
        else:
            path = root / 'data.json'
        filename = f'senpaiai-{export_day()}.{kind}'
        return FileResponse(path, filename=filename, media_type='application/zip' if kind == 'zip' else 'application/json',
                            headers={'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
                                     'X-Export-Summary': encode(counts), 'X-Export-Truncated': str(bool(warnings)).lower()},
                            background=BackgroundTask(temp.cleanup))
    except BaseException:
        temp.cleanup()
        raise


def report_html(db, user, language):
    labels = dict(_LABELS[language])
    labels.update(TABLE_LABELS if language == "vi" else _LABELS['en_tables'])
    def safe(value):
        return escape(str(value))
    profile = db.get(m.UserGameProfile, user.id)
    sections = [f'<h1>{safe(labels["title"])}</h1><p>{safe(user.username)} · {safe(export_day())}</p>',
                f'<p>{safe(labels["level"])}: {safe(user.current_jlpt_level)} · {safe(labels["points"])}: {user.exercise_points} · '
                f'{safe(labels["balance"])}: {profile.points_balance if profile else 0} · {safe(labels["streak"])}: {profile.current_streak if profile else 0}</p>']
    database = inspect(db.connection())
    if all(database.has_table(model.__tablename__) for model in (m.AiPlanVersion, m.AiPlanAssignment, m.AiUsageDaily)):
        usage = ai_summary(db, user.id)
        line = labels['ai_usage_summary'].format(period=usage['period'].isoformat()[:7], used=usage['charged_tokens'])
        sections.append(f'<h2>{safe(labels["ai_usage_daily"])}</h2><p>{safe(line)}</p>')
    sections.append(f'<h2>{safe(labels["accuracy"])}</h2><ul>')
    for model, correct in [(m.GrammarPracticeAttempt, m.GrammarPracticeAttempt.is_correct), (m.DailyTaskItem, m.DailyTaskItem.is_correct), (m.PlacementAttemptItem, m.PlacementAttemptItem.is_correct)]:
        total, right = db.query(func.count(), func.sum(correct.cast(m.Integer))).filter(scoped(model, user.id), correct.isnot(None)).one()
        accuracy = f'{right / total * 100:.1f}% ({right}/{total})' if total else labels['missing']
        sections.append(f'<li>{safe(labels[model.__tablename__])}: {safe(accuracy)}</li>')
    score, lessons = db.query(func.avg(m.ListeningAttempt.score), func.count()).filter(m.ListeningAttempt.user_id == user.id).one()
    sections.append(f'<li>{safe(labels["listening"])}: {safe(round(score, 2) if score is not None else labels["missing"])} ({lessons})</li>')
    right, wrong = db.query(func.sum(m.FlashcardProgress.correct), func.sum(m.FlashcardProgress.wrong)).filter(m.FlashcardProgress.user_id == user.id).one()
    total = (right or 0) + (wrong or 0)
    accuracy = f'{right / total * 100:.1f}% ({right}/{total})' if total else labels['missing']
    sections.append(f'<li>{safe(labels["flashcard_progress"])}: {safe(accuracy)}</li></ul>')
    writing_score = m.KanjiWritingAttempt.result['overall_score'].as_float()
    average = db.query(func.avg(writing_score)).filter(m.KanjiWritingAttempt.user_id == user.id).scalar()
    sections.append(f'<p>{safe(labels["writing_score"])}: {safe(round(average, 2) if average is not None else labels["missing"])}</p>')
    sections.append(f'<h2>{safe(labels["counts"])}</h2><ul>')
    for model in [m.LearningSession, m.GrammarPracticeAttempt, m.ListeningAttempt, m.FlashcardSession, m.KanjiWritingAttempt]:
        count = db.query(func.count()).select_from(model).filter(scoped(model, user.id)).scalar()
        sections.append(f'<li>{safe(labels[model.__tablename__])}: {count}</li>')
    for model in (m.UserPet, m.PetEvent, m.PetInventory, m.PetEquipment, m.MinigameRoomPlayer, m.MinigameRoomAction,
                  m.MinigameRoomAnswer, m.MinigameRoomResult):
        if database.has_table(model.__tablename__):
            count = db.query(func.count()).select_from(model).filter(scoped(model, user.id)).scalar()
            sections.append(f'<li>{safe(labels[model.__tablename__])}: {count}</li>')
    sections.append(f'</ul><h2>{safe(labels["mistakes"])}</h2><ul>')
    mistakes = db.query(m.StudyItemStat).filter(m.StudyItemStat.user_id == user.id, m.StudyItemStat.wrong_count > 0).order_by(m.StudyItemStat.wrong_count.desc(), m.StudyItemStat.id).limit(5).all()
    sections.extend(f'<li>{safe(r.item_type)} / {safe(r.item_id)}: {r.wrong_count}/{r.attempts}</li>' for r in mistakes)
    if not mistakes:
        sections.append(f'<li>{safe(labels["missing"])}</li>')
    sections.append(f'</ul><h2>{safe(labels["recent"])}</h2><ul>')
    recent = []
    for model in [m.LearningSession, m.ChatHistory, m.DailyTask, m.GrammarPracticeAttempt,
                  m.ListeningAttempt, m.FlashcardSession, m.KanjiWritingAttempt,
                  m.PlacementAttempt, m.InternshipSession]:
        rows = db.query(model.created_at).filter(scoped(model, user.id), model.created_at.isnot(None)).order_by(model.created_at.desc()).limit(5).all()
        recent.extend((r.created_at.replace(tzinfo=timezone.utc) if r.created_at.tzinfo is None else r.created_at, model.__tablename__) for r in rows)
    recent.sort(key=lambda entry: entry[0], reverse=True)
    sections.extend(f'<li>{safe(at.isoformat())} · {safe(labels[name])}</li>' for at, name in recent[:5])
    if not recent:
        sections.append(f'<li>{safe(labels["missing"])}</li>')
    sections.append(f'</ul><p>{safe(labels["limitations"])}</p>')
    return f'<!doctype html><html lang="{language}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{safe(labels["title"])}</title><style>:root{{--text:#182126;--card:#fff}}body{{font:14px system-ui;max-width:800px;margin:auto;padding:20px;line-height:1.5;overflow-wrap:anywhere;color:var(--text);background:var(--card)}}h2{{font-size:18px;margin:12px 0}}ul{{margin:4px 0}}@media print{{body{{padding:0;font-size:11px}}@page{{size:A4;margin:12mm}}}}@media(prefers-color-scheme:dark){{:root{{--card:#182126;--text:#f4f7f8}}}}@media print{{:root{{--card:white;--text:black}}}}</style><body>' + ''.join(sections) + '</body></html>'


_LABELS = json.loads((Path(__file__).parents[1] / "data/personal_export_labels.json").read_text(encoding="utf-8"))
TABLE_LABELS = _LABELS["tables"]
COLUMN_LABELS = _LABELS["columns"]
