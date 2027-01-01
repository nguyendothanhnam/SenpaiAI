"""Fast (<=5s), high-precision hybrid linguistic, semantic, Keigo, PREP, and CV/technical evaluator."""
import asyncio
import json
import logging
import re
from typing import Any, Dict, List, Optional, Tuple

import httpx
from .ai_gateway import use_fallback
from .ai_quota import AiPolicyError

from ..core.config import settings

logger = logging.getLogger(__name__)

# --- Japanese Linguistic & Keigo Patterns ---

_KENJOUGO_SONKEIGO_PATTERNS: List[Tuple[str, str]] = [
    (r"いたし(?:ます|ました|ております|たく)", "いたします (Khiêm nhường ngữ)"),
    (r"存じ(?:ます|ております|上げております)", "存じます (Khiêm nhường ngữ)"),
    (r"申し上げ(?:ます|ました|ますと)", "申し上げます (Khiêm nhường ngữ)"),
    (r"と申します", "と申します (Khiêm nhường ngữ)"),
    (r"参り(?:ます|ました)|まいり(?:ます|ました)", "まいります (Khiêm nhường ngữ)"),
    (r"ており(?:ます|ました)", "ております (Khiêm nhường ngữ)"),
    (r"でござい(?:ます|ました)", "でございます (Trịnh trọng ngữ)"),
    (r"拝見(?:し|いたし)", "拝見いたします (Khiêm nhường ngữ)"),
    (r"伺い(?:ます|ました|たい)", "伺います (Khiêm nhường ngữ)"),
    (r"いただけ(?:ますでしょうか|れば|ました)", "いただけますでしょうか (Kính ngữ nhờ vả)"),
    (r"させて(?:いただき|いただいており)", "させていただきます (Khiêm nhường ngữ)"),
    (r"おっしゃ(?:い|って|る)", "おっしゃる (Tôn kính ngữ)"),
    (r"いらっしゃ(?:い|る)", "いらっしゃる (Tôn kính ngữ)"),
    (r"御社|貴社|弊社", "御社/弊社 (Xưng hô doanh nghiệp)"),
    (r"恐れ入りますが|恐縮ですが", "恐れ入りますが (Mở đầu lịch sự)"),
    (r"承知いたしました|かしこまりました", "承知いたしました (Kính ngữ xác nhận)"),
    (r"わたくし", "わたくし (Xưng hô trang trọng)"),
]

_TEINEIGO_REGEX = re.compile(
    r"(?:です|ます|ました|ません|でした|でしょう|ください|お願いします|お願いいたします|ございます)"
)

_CASUAL_ENDING_REGEX = re.compile(
    r"(?:だ|だよ|だね|だよな|じゃん|かな|だろ|だろう|する|した|ない|なかった|かった|"
    r"思う|思った|ある|あった|いる|いた|できる|できた|やった|わかる|わかった|"
    r"[るすくぐむぶぬつうい](?:よ|ね|な|ぞ|ぜ|さ)?)(?:[。！？!?\s]|$)"
)

_CASUAL_PRONOUN_REGEX = re.compile(r"(?:俺|おれ|お前|おまえ|あんた|きみ|君|うん(?=[、。！!\s]|$))")

_JAPANESE_CHAR_REGEX = re.compile(r"[\u3040-\u30ff\u3400-\u9fff]")
_KANA_REGEX = re.compile(r"[\u3040-\u30ff]")
_PARTICLE_REGEX = re.compile(r"[はがをにでとへもやからまでより]")

_KEIGO_UPGRADE_RULES: List[Tuple[str, str, str]] = [
    (r"僕(?=は|が|の|も)", "私（わたくし）", "Đổi 「僕」 → 「私（わたくし）」"),
    (r"俺(?=は|が|の|も)", "私（わたくし）", "Đổi 「俺」 → 「私（わたくし）」"),
    (r"あなたの会社|そっちの会社|この会社", "御社", "Đổi cách gọi công ty → 「御社」"),
    (r"使いました", "使用いたしました", "Nâng cấp 「使いました」 → 「使用いたしました」"),
    (r"使っています", "使用しております", "Nâng cấp 「使っています」 → 「使用しております」"),
    (r"作りました", "開発・構築いたしました", "Nâng cấp 「作りました」 → 「開発・構築いたしました」"),
    (r"(?<!いた)(?<!申)(?<!ござい)しました(?=[。、！？\s]|$)", "いたしました", "Nâng cấp 「しました」 → 「いたしました」"),
    (r"(?<!いた)(?<!申)(?<!ござい)します(?=[。、！？\s]|$)", "いたします", "Nâng cấp 「します」 → 「いたします」"),
    (r"しています", "しております", "Nâng cấp 「しています」 → 「しております」"),
    (r"していました", "しておりました", "Nâng cấp 「していました」 → 「しておりました」"),
    (r"思います(?=[。、！？\s]|$)", "考えております", "Nâng cấp 「思います」 → 「考えております」"),
    (r"思いました(?=[。、！？\s]|$)", "考えました", "Nâng cấp 「思いました」 → 「考えました」"),
    (r"言いました", "申し上げました", "Nâng cấp 「言いました」 → 「申し上げました」"),
    (r"知っています", "存じております", "Nâng cấp 「知っています」 → 「存じております」"),
    (r"見ました", "拝見いたしました", "Nâng cấp 「見ました」 → 「拝見いたしました」"),
    (r"聞きたいです", "伺いたいと存じます", "Nâng cấp 「聞きたいです」 → 「伺いたいと存じます」"),
    (r"質問があります", "ご質問がございます", "Nâng cấp 「質問があります」 → 「ご質問がございます」"),
    (r"頑張ります", "精一杯尽力いたします", "Nâng cấp 「頑張ります」 → 「精一杯尽力いたします」"),
    (r"よろしくお願いします(?=[。！？\s]|$)", "何卒よろしくお願いいたします", "Nâng cấp lời chào → 「何卒よろしくお願いいたします」"),
]

_PURE_FILLER_REGEX = re.compile(
    r"^(?:はい|いいえ|うん|ううん|こんにちは|こんばんは|おはようございます|ありがとう|ありがとうございます|"
    r"すみません|ごめんなさい|わかりません|分かりません|よろしく|よろしくお願いします|"
    r"よろしくお願いいたします|はじめまして|お疲れ様です|失礼します|大丈夫です|"
    r"ok|yes|no|hello|hi|thanks|thank you|xin chào|chào bạn|không biết)[。！？!?.、\s]*$",
    re.IGNORECASE,
)

# Explicit refusal / don't-know / cannot-answer phrases
_REFUSAL_REGEX = re.compile(
    r"(?:わかりません|分かりません|わからない|分からない|知りません|知らない|"
    r"答えられません|無理です|できません|特にありません|特になし|覚えていません|"
    r"không biết|em không biết|i don'?t know)",
    re.IGNORECASE,
)

# --- PREP Structure Signals ---

_PREP_SIGNALS = {
    "point": re.compile(r"(?:結論から|まず|最も|一番|強みは|理由は|大切にしている|心がけて|意識して|担当して|申します|です。|ます。|ました。)"),
    "reason": re.compile(r"(?:ため|ので|理由|背景|原因|課題|ボトルネック|問題|から(?=、|。|\s)|なぜなら|魅力)"),
    "example": re.compile(
        r"(?:具体的|実際|実施|導入|追加|設計|実装|分析|確認|調査|報告|相談|共有|テスト|レビュー|"
        r"構築|開発|対応|工夫|活用|使用|検証|計測|リファクタリング|デバッグ|ログ|専攻|勉強|学習|担当|経験|参加|実践)"
    ),
    "result": re.compile(
        r"(?:結果|改善|短縮|向上|削減|達成|解決|効果|安定|維持|貢献|成長|成功|防ぐ|防止|評価|"
        r"\d+\s*(?:%|％|秒|ms|ミリ秒|倍|件|人|割|ヶ月|年))"
    ),
}

# --- Technical & Interview Domain Signals (JA <-> EN) ---

_TECH_SYNONYMS: Dict[str, List[str]] = {
    "indexing": ["index", "indexing", "インデックス", "索引", "複合インデックス", "全表走査", "実行計画", "explain"],
    "caching": ["cache", "caching", "redis", "memcached", "キャッシュ", "キャッシュ戦略"],
    "database": ["sql", "postgresql", "postgres", "mysql", "sqlite", "mongodb", "db", "database", "データベース", "クエリ", "query", "n+1", "トランザクション", "正規化"],
    "async": ["async", "asynchronous", "非同期", "並列", "並行", "queue", "celery", "kafka", "rabbitmq", "バックグラウンド"],
    "performance": ["performance", "latency", "throughput", "bottleneck", "connection pool", "パフォーマンス", "応答速度", "応答時間", "レスポンス", "遅延", "負荷", "最適化", "ボトルネック", "高速化", "スケール"],
    "api": ["api", "rest", "restful", "graphql", "grpc", "endpoint", "エンドポイント", "タイムアウト", "リトライ", "バックエンド", "backend"],
    "testing": ["test", "unit test", "pytest", "junit", "jest", "qa", "テスト", "自動テスト", "単体テスト", "結合テスト", "カバレッジ", "品質"],
    "code_review": ["code review", "review", "lint", "pull request", "pr", "コードレビュー", "レビュー", "可読性", "リファクタリング", "保守性"],
    "ci_cd": ["ci/cd", "ci", "cd", "github actions", "jenkins", "pipeline", "deploy", "デプロイ", "自動化"],
    "cloud_devops": ["aws", "gcp", "azure", "docker", "kubernetes", "k8s", "linux", "nginx", "クラウド", "コンテナ", "インフラ"],
    "debugging": ["root cause", "debug", "log", "logging", "trace", "monitoring", "原因", "特定", "ログ", "監視", "トレース", "再現", "バグ", "障害", "エラー", "修正", "直す"],
    "frontend": ["react", "next.js", "vue", "typescript", "javascript", "tailwind", "html", "css", "フロントエンド", "ui", "ux", "レンダリング"],
    "java_spring": ["java", "spring", "spring boot", "jvm", "maven", "gradle", "jpa", "hibernate"],
    "python_ai": ["python", "fastapi", "django", "flask", "rag", "langchain", "llm", "ai", "機械学習", "ベクトル"],
    "horensou": ["報告", "連絡", "相談", "ホウレンソウ", "ほうれんそう", "共有", "チーム", "リーダー", "先輩", "影響範囲", "優先度", "上司"],
}

_INTENT_SIGNALS: Dict[str, re.Pattern] = {
    "self_intro": re.compile(r"(?:はじめまして|と申します|名前|大学|専攻|出身|ベトナム|経験|担当|開発|勉強|学習|技術|エンジニア|年|よろしくお願いいたします)"),
    "motivation": re.compile(r"(?:御社|貴社|日本|業界|興味|魅力|志望|理由|貢献|成長|エンジニア|将来|ブリッジ|チームワーク|技術力|働きたい)"),
    "performance_opt": re.compile(r"(?:インデックス|キャッシュ|Redis|SQL|クエリ|非同期|並列|並行|負荷|最適化|応答|レスポンス|ボトルネック|パフォーマンス|コネクション|プール|DB|データベース)"),
    "project_challenge": re.compile(r"(?:プロジェクト|課題|苦労|困難|バグ|エラー|原因|ログ|分析|解決|改善|設計|実装|担当|チーム|遅延|整合性|修正)"),
    "bug_horensou": re.compile(r"(?:報告|連絡|相談|先輩|リーダー|上司|共有|原因|影響|対策|修正|調査|確認|すぐ|直ち|早め|優先)"),
    "quality_reverse_q": re.compile(r"(?:テスト|レビュー|品質|可読性|カバレッジ|CI|CD|質問|伺い|教えていただけ|でしょうか|御社|入社|チーム|期待|チャレンジ)"),
    "workplace": re.compile(r"(?:お疲れ様|おはようございます|承知|かしこまりました|報告|相談|確認|進捗|完了|予定|申し訳|恐れ入り|お願い|いただけ|デスク|アカウント|パスワード|準備|間に合い)"),
}

_IMPROVEMENT_PREFIX_IN_STRENGTH = re.compile(
    r"^(?:hãy|cần|nên|nêu thêm|nêu chi tiết|thêm thông tin|bổ sung|giải thích thêm|thiếu|chưa|bạn nên|bạn cần|để cải thiện)",
    re.IGNORECASE,
)

# Cache which fast model is installed in Ollama (checked once per process)
_FAST_MODEL_CACHE: Optional[str] = None


def split_sentences(text: str) -> List[str]:
    return [
        part.strip()
        for part in re.split(r"(?<=[。！？!?])\s+|(?<=[。！？])|\n+", text.strip())
        if part.strip()
    ]


def classify_question_intent(question: Dict[str, Any]) -> str:
    """Detect what kind of interview / workplace question is being asked."""
    q_text = f"{question.get('message_ja', '')} {question.get('focus', '')} {question.get('expected_criteria', '')}"
    if re.search(r"自己紹介|Jikoshoukai", q_text, re.IGNORECASE):
        return "self_intro"
    if re.search(r"志望動機|なぜ日本|働きたい", q_text):
        return "motivation"
    if re.search(r"パフォーマンス|最適化|負荷|キャッシュ|Indexing|Caching", q_text, re.IGNORECASE):
        return "performance_opt"
    if re.search(r"困難だった課題|苦労した|プロジェクトで最も|root cause", q_text, re.IGNORECASE):
        return "project_challenge"
    if re.search(r"バグを見つけた|締め切り|Ho-Ren-So|ホウレンソウ|報告", q_text, re.IGNORECASE):
        return "bug_horensou"
    if re.search(r"逆質問|品質管理|テストやコードレビュー|聞いておきたい", q_text):
        return "quality_reverse_q"
    if re.search(r"朝会|進捗|デスク|配属|コードレビューを行いますが", q_text):
        return "workplace"
    return "general"


def analyze_japanese_linguistics(user_text: str) -> Dict[str, Any]:
    """Fast deterministic Japanese Keigo & linguistic structure analyzer (< 1ms)."""
    text = user_text.strip()
    ja_chars = len(_JAPANESE_CHAR_REGEX.findall(text))
    kana_chars = len(_KANA_REGEX.findall(text))
    particles = len(_PARTICLE_REGEX.findall(text))
    has_japanese = ja_chars >= 1

    # Detect unnatural space-separated Japanese fragments like "わかりません 今 アディ を勉強しますか"
    space_splits = len(re.findall(r"[\u3040-\u30ff\u3400-\u9fff]\s+[\u3040-\u30ff\u3400-\u9fff]", text))
    has_broken_spacing = space_splits >= 2

    kenjougo_hits: List[str] = []
    for pattern, label in _KENJOUGO_SONKEIGO_PATTERNS:
        if re.search(pattern, text):
            kenjougo_hits.append(label)

    teineigo_hits = _TEINEIGO_REGEX.findall(text)
    has_teineigo = len(teineigo_hits) > 0
    has_kenjougo = len(kenjougo_hits) > 0

    sentences = split_sentences(text)
    casual_sentences: List[str] = []
    for sent in sentences:
        if _TEINEIGO_REGEX.search(sent):
            continue
        if _CASUAL_ENDING_REGEX.search(sent) or _CASUAL_PRONOUN_REGEX.search(sent):
            casual_sentences.append(sent)
    has_casual = len(casual_sentences) > 0 or bool(_CASUAL_PRONOUN_REGEX.search(text))

    if not has_japanese:
        tier = "non_japanese"
        tier_label = "Chưa sử dụng tiếng Nhật"
    elif len(text) < 8 and not has_teineigo and not has_kenjougo and particles == 0:
        tier = "fragment"
        tier_label = "Câu cụt / chưa đủ vị ngữ"
    elif has_kenjougo and not has_casual:
        tier = "kenjougo"
        tier_label = "Kính ngữ chuẩn doanh nghiệp (謙譲語・尊敬語)"
    elif has_teineigo and not has_casual:
        tier = "teineigo"
        tier_label = "Thể lịch sự (丁寧語 です・ます)"
    elif (has_kenjougo or has_teineigo) and has_casual:
        tier = "mixed"
        tier_label = "Trộn lẫn kính ngữ & thể thông thường"
    elif has_casual:
        tier = "tameguchi"
        tier_label = "Thể thông thường (タメ口 - thiếu kính ngữ)"
    else:
        tier = "fragment"
        tier_label = "Chưa có đuôi lịch sự (です・ます)"

    upgrade_tips: List[str] = []
    upgraded_text = text
    for pattern, replacement, tip in _KEIGO_UPGRADE_RULES:
        if re.search(pattern, upgraded_text):
            upgraded_text = re.sub(pattern, replacement, upgraded_text)
            if tip not in upgrade_tips:
                upgrade_tips.append(tip)

    well_formed_ja = (
        has_japanese
        and kana_chars >= 4
        and particles >= 1
        and (has_teineigo or has_kenjougo)
        and len(text) >= 16
        and not has_broken_spacing
        and not bool(_REFUSAL_REGEX.search(text))
    )

    return {
        "has_japanese": has_japanese,
        "ja_char_count": ja_chars,
        "kana_char_count": kana_chars,
        "particle_count": particles,
        "sentence_count": len(sentences),
        "has_broken_spacing": has_broken_spacing,
        "has_refusal": bool(_REFUSAL_REGEX.search(text)),
        "keigo_tier": tier,
        "keigo_tier_label": tier_label,
        "kenjougo_hits": kenjougo_hits[:4],
        "has_teineigo": has_teineigo,
        "has_casual": has_casual,
        "casual_sentences": casual_sentences[:2],
        "upgrade_tips": upgrade_tips[:3],
        "upgraded_sentence": upgraded_text if upgraded_text != text else None,
        "well_formed_ja": well_formed_ja,
    }


def analyze_prep_structure(user_text: str) -> Dict[str, Any]:
    """Check Japanese interview PREP (Point - Reason - Example - Point/Result) elements."""
    present = {
        key: bool(regex.search(user_text))
        for key, regex in _PREP_SIGNALS.items()
    }
    count = sum(1 for v in present.values() if v)
    return {
        "elements": present,
        "score_ratio": count / 4.0,
        "count": count,
    }


def analyze_technical_and_cv(
    user_text: str,
    question: Dict[str, Any],
    cv_profile: Optional[Dict[str, Any]],
) -> Dict[str, Any]:
    """Cross-reference answer against candidate CV skills/projects & question technical criteria (< 2ms)."""
    text_lower = user_text.casefold()
    criteria_str = str(question.get("expected_criteria") or question.get("focus") or "")
    criteria_lower = criteria_str.casefold()

    cv_skills: List[str] = []
    cv_projects: List[str] = []
    if isinstance(cv_profile, dict):
        cv_skills = [str(s) for s in (cv_profile.get("technical_skills") or []) if s]
        for proj in (cv_profile.get("key_projects") or []):
            if isinstance(proj, dict):
                if proj.get("name"):
                    cv_projects.append(str(proj["name"]))
                for ts in (proj.get("tech_stack") or []):
                    if ts and str(ts) not in cv_skills:
                        cv_skills.append(str(ts))

    matched_cv_skills: List[str] = []
    for skill in cv_skills:
        if skill.casefold() in text_lower:
            matched_cv_skills.append(skill)

    matched_cv_projects: List[str] = []
    for pname in cv_projects:
        tokens = [t for t in re.split(r"[\s\-_/（）()「」]+", pname) if len(t) >= 3]
        if pname.casefold() in text_lower or any(t.casefold() in text_lower for t in tokens):
            matched_cv_projects.append(pname)

    answer_concepts: List[str] = []
    criteria_concepts: List[str] = []
    cv_blob = " ".join(cv_skills + cv_projects).casefold()
    cv_concepts: List[str] = []

    def _kw_match(kw: str, haystack: str) -> bool:
        if kw.isascii():
            return bool(re.search(r"(?<![a-z0-9])" + re.escape(kw) + r"(?![a-z0-9])", haystack))
        return kw in haystack

    for concept, keywords in _TECH_SYNONYMS.items():
        if any(_kw_match(kw, text_lower) for kw in keywords):
            answer_concepts.append(concept)
        if any(_kw_match(kw, criteria_lower) for kw in keywords):
            criteria_concepts.append(concept)
        if cv_blob and any(_kw_match(kw, cv_blob) for kw in keywords):
            cv_concepts.append(concept)

    matched_criteria_concepts = [c for c in criteria_concepts if c in answer_concepts]
    missing_criteria_concepts = [c for c in criteria_concepts if c not in answer_concepts]
    related_cv_concepts = [c for c in answer_concepts if c in cv_concepts]

    concept_labels = {
        "indexing": "Indexing / Tối ưu truy vấn DB",
        "caching": "Caching (Redis / bộ nhớ đệm)",
        "database": "Cơ sở dữ liệu & SQL",
        "async": "Xử lý bất đồng bộ (Async / Queue)",
        "performance": "Tối ưu hiệu năng & giảm độ trễ",
        "api": "Thiết kế & xử lý lỗi API",
        "testing": "Kiểm thử tự động (Unit/Integration Test)",
        "code_review": "Code Review & tính dễ bảo trì",
        "ci_cd": "CI/CD & quy trình triển khai",
        "cloud_devops": "Cloud / Docker / Hạ tầng",
        "debugging": "Phân tích log & truy vết nguyên nhân gốc (Root Cause)",
        "frontend": "Kiến trúc Frontend & tối ưu UI",
        "java_spring": "Java / Spring Boot",
        "python_ai": "Python / AI / RAG",
        "horensou": "Quy trình báo cáo Ho-Ren-So",
    }

    has_metrics = bool(re.search(r"\d+\s*(?:%|％|秒|ms|ミリ秒|倍|件|人|割)", user_text))

    return {
        "cv_skills": cv_skills[:12],
        "cv_projects": cv_projects[:3],
        "matched_cv_skills": matched_cv_skills,
        "matched_cv_projects": matched_cv_projects,
        "answer_concepts": [concept_labels[c] for c in answer_concepts if c in concept_labels],
        "matched_criteria_labels": [concept_labels[c] for c in matched_criteria_concepts if c in concept_labels],
        "missing_criteria_labels": [concept_labels[c] for c in missing_criteria_concepts if c in concept_labels],
        "related_cv_domain_count": len(matched_cv_skills) + len(matched_cv_projects) + len(related_cv_concepts),
        "has_metrics": has_metrics,
        "criteria_raw": criteria_str,
    }


def build_tailored_model_answer_ja(
    question: Dict[str, Any],
    cv_profile: Optional[Dict[str, Any]],
) -> Optional[str]:
    """Generate a tailored, natural business Japanese sample answer grounded in the question and candidate CV."""
    intent = classify_question_intent(question)
    skills = (cv_profile or {}).get("technical_skills") or []
    name = (cv_profile or {}).get("candidate_name") or ""
    if name in ("", "Ứng viên", "履歴書", "職務経歴書"):
        name = "〇〇"
    top_skills = "や".join(skills[:2]) if skills else "Web開発"

    if intent == "self_intro" and cv_profile:
        return f"はじめまして。{name}と申します。これまで主に{top_skills}を用いた開発を学んでまいりました。本日はどうぞよろしくお願いいたします。"

    hints = question.get("hints") or []
    if hints and isinstance(hints[0], str):
        cleaned = re.sub(r"\s*\([^)]*[À-ỹ][^)]*\)\s*$", "", hints[0]).strip()
        if cleaned:
            return cleaned
    return None


def fast_guard_evaluation(
    question: Dict[str, Any],
    user_text: str,
    score_keys: List[str],
    cv_profile: Optional[Dict[str, Any]] = None,
) -> Optional[Dict[str, Any]]:
    """Instant (< 2ms) deterministic guard for empty, repeated, name-only, refusal, or bare-filler replies."""
    text = user_text.strip()
    question_ja = question.get("message_ja", "")
    answer_norm = re.sub(r"[\W_]+", "", text).casefold()
    question_norm = re.sub(r"[\W_]+", "", question_ja).casefold()
    ling = analyze_japanese_linguistics(text)
    prep = analyze_prep_structure(text)
    tech = analyze_technical_and_cv(text, question, cv_profile) if cv_profile is not None else None

    # 1. Empty or punctuation-only
    if not answer_norm:
        return {
            **dict.fromkeys(score_keys, 0),
            "score_cap": 0,
            "corrected_sentence": build_tailored_model_answer_ja(question, cv_profile),
            "evidence": "",
            "advice_vi": "Cần cải thiện — Bạn chưa nhập nội dung câu trả lời. Hãy trả lời bằng tiếng Nhật lịch sự (です・ます hoặc 謙譲語) và nêu ví dụ cụ thể.",
            "technical_advice_vi": "Chưa có nội dung kỹ thuật để đánh giá." if cv_profile is not None else "",
            "npc_reaction": "strict",
            "details": _build_details(ling, prep, tech),
        }

    # 2. Exact repeat of interviewer's question
    if question_norm and answer_norm == question_norm:
        return {
            **dict.fromkeys(score_keys, 0),
            "score_cap": 0,
            "corrected_sentence": None,
            "evidence": text,
            "advice_vi": "Bạn đã lặp lại câu hỏi. Hãy trả lời bằng nội dung của mình.",
            "technical_advice_vi": "Cần trả lời bằng kinh nghiệm kỹ thuật thực tế của bạn thay vì lặp lại câu hỏi của CTO." if cv_profile is not None else "",
            "npc_reaction": "thinking",
            "details": _build_details(ling, prep, tech),
        }

    # 3. Name-only introduction when interviewer did NOT ask for self-introduction
    introduction_only = re.fullmatch(
        r"(?:はじめまして[。！!]?\s*)?(?:私|わたし|わたくし|僕)(?:の名前)?は"
        r"(?:[ァ-ヶー・]{1,18}|[A-Za-z][A-Za-z '-]{0,23}|[一-龯]{1,4})"
        r"(?:です|と申します)[。！？!?]?(?:\s*よろしくお願いいたします[。！？!?]?)?",
        text,
    )
    asks_introduction = bool(re.search(r"自己紹介|お名前|名前を|何とお呼び", question_ja))
    if question_ja and introduction_only and not asks_introduction:
        return {
            **dict.fromkeys(score_keys, 0),
            "score_cap": 0,
            "corrected_sentence": None,
            "evidence": text,
            "advice_vi": "Bạn mới giới thiệu tên. Hãy trả lời trực tiếp câu hỏi và nêu một ví dụ cụ thể từ kinh nghiệm của bạn.",
            "technical_advice_vi": "Câu trả lời lạc đề vì mới chỉ giới thiệu tên. Hãy đi thẳng vào giải pháp kỹ thuật theo yêu cầu câu hỏi." if cv_profile is not None else "",
            "npc_reaction": "thinking",
            "details": _build_details(ling, prep, tech),
        }

    # 4. Explicit refusal / "don't know" (e.g. "わかりません 今 アディ を勉強しますか") without real technical content
    has_tech_substance = bool(tech and (tech["matched_cv_skills"] or tech["answer_concepts"]))
    if question_ja and ling["has_refusal"] and not has_tech_substance:
        keigo_val = 45 if ling["has_teineigo"] else 20
        grammar_val = 35 if (ling["has_teineigo"] and not ling["has_broken_spacing"]) else 25
        scores: Dict[str, Any] = {
            "grammar_score": grammar_val,
            "keigo_score": keigo_val,
            "manner_score": 15,
        }
        if "technical_score" in score_keys:
            scores["technical_score"] = 10
        if "cv_alignment_score" in score_keys:
            scores["cv_alignment_score"] = 5

        suggested = build_tailored_model_answer_ja(question, cv_profile)
        skills_hint = ", ".join((cv_profile or {}).get("technical_skills", [])[:4])
        tech_msg = ""
        if cv_profile is not None:
            tech_msg = (
                f"Câu trả lời mang tính từ chối (「わかりません」) và hoàn toàn lạc đề, chưa có nội dung chuyên môn. "
                + (f"Hãy giới thiệu trực tiếp các kỹ năng trong CV ({skills_hint}) và trải nghiệm thực tế của bạn."
                   if skills_hint else "Hãy trả lời thẳng vào trọng tâm kỹ thuật theo yêu cầu câu hỏi.")
            )
        return {
            **scores,
            "score_cap": 25,
            "corrected_sentence": suggested,
            "evidence": text,
            "advice_vi": (
                f"Kính ngữ ({ling['keigo_tier_label']}) — Tuy có đuôi câu lịch sự nhưng trả lời 「わかりません」 hoặc hỏi ngược không liên quan trong buổi phỏng vấn sẽ bị trừ điểm tác phong rất nặng.\n\n"
                "Cần cải thiện — Thay vì nói không biết, hãy trả lời trực tiếp vào trọng tâm câu hỏi bằng 2–3 câu tiếng Nhật lịch sự (hoặc nếu chưa có kinh nghiệm thực tế, hãy nêu hướng bạn đã tự học/tìm hiểu theo mẫu gợi ý)."
            ),
            "technical_advice_vi": tech_msg,
            "npc_reaction": "strict",
            "details": _build_details(ling, prep, tech),
        }

    # 5. Pure greeting/acknowledgment filler or single bare word (< 5 chars without predicate)
    is_pure_filler = bool(_PURE_FILLER_REGEX.fullmatch(text))
    is_bare_fragment = (
        len(answer_norm) <= 4
        and not ling["has_teineigo"]
        and not ling["kenjougo_hits"]
        and not _PARTICLE_REGEX.search(text)
    )
    if question_ja and (is_pure_filler or is_bare_fragment):
        keigo_val = 45 if ling["has_teineigo"] else (15 if not ling["has_japanese"] else 20)
        grammar_val = 35 if ling["has_teineigo"] else 15
        scores = {
            "grammar_score": grammar_val,
            "keigo_score": keigo_val,
            "manner_score": 20,
        }
        if "technical_score" in score_keys:
            scores["technical_score"] = 10
        if "cv_alignment_score" in score_keys:
            scores["cv_alignment_score"] = 10

        suggested = build_tailored_model_answer_ja(question, cv_profile)
        tech_msg = ""
        if cv_profile is not None:
            criteria = question.get("expected_criteria") or question.get("focus") or "giải pháp kỹ thuật cụ thể"
            tech_msg = (
                f"Câu trả lời 「{text}」 quá ngắn và chưa chứa thông tin kỹ thuật liên quan đến yêu cầu "
                f"({criteria}). Hãy trả lời theo cấu trúc PREP: nêu giải pháp chính, lý do lựa chọn và kết quả thực tế."
            )

        return {
            **scores,
            "score_cap": 25,
            "corrected_sentence": suggested,
            "evidence": text,
            "advice_vi": (
                f"Kính ngữ ({ling['keigo_tier_label']}) — Câu trả lời quá ngắn gọn, mới dừng ở mức chào hỏi hoặc từ đơn lẻ.\n\n"
                "Cần cải thiện — Hãy trả lời trọn vẹn bằng 2–3 câu tiếng Nhật lịch sự (です・ます hoặc 謙譲語), "
                "đi thẳng vào trọng tâm câu hỏi kèm ví dụ thực tế từ kinh nghiệm của bạn."
            ),
            "technical_advice_vi": tech_msg,
            "npc_reaction": "strict",
            "details": _build_details(ling, prep, tech),
        }

    # 6. Completely non-Japanese text (e.g. Vietnamese / English / gibberish)
    if question_ja and not ling["has_japanese"]:
        scores = {
            "grammar_score": 15,
            "keigo_score": 10,
            "manner_score": 20,
        }
        if "technical_score" in score_keys:
            scores["technical_score"] = 15
        if "cv_alignment_score" in score_keys:
            scores["cv_alignment_score"] = 15
        return {
            **scores,
            "score_cap": 25,
            "corrected_sentence": build_tailored_model_answer_ja(question, cv_profile),
            "evidence": text,
            "advice_vi": (
                "Kính ngữ (Chưa sử dụng tiếng Nhật) — Buổi phỏng vấn yêu cầu trả lời bằng tiếng Nhật.\n\n"
                "Cần cải thiện — Hãy diễn đạt câu trả lời bằng tiếng Nhật có đuôi lịch sự 「です・ます」 hoặc 「いたします」. Bạn có thể tham khảo câu mẫu ở trên."
            ),
            "technical_advice_vi": "Cần trình bày kiến thức kỹ thuật bằng tiếng Nhật trong buổi phỏng vấn với CTO Nhật Bản." if cv_profile is not None else "",
            "npc_reaction": "strict",
            "details": _build_details(ling, prep, tech),
        }

    return None


def assess_objective_relevance(
    user_text: str,
    question: Dict[str, Any],
    ling: Dict[str, Any],
    prep: Dict[str, Any],
    tech: Optional[Dict[str, Any]],
) -> Dict[str, Any]:
    """Compute objective question-answer relevance, coverage estimate, and best evidence sentence."""
    intent = classify_question_intent(question)
    sentences = split_sentences(user_text)
    intent_regex = _INTENT_SIGNALS.get(intent)

    intent_hits = len(intent_regex.findall(user_text)) if intent_regex else 0
    cv_hits = tech["related_cv_domain_count"] if tech else 0
    concept_hits = len(tech["answer_concepts"]) if tech else 0
    criteria_hits = len(tech["matched_criteria_labels"]) if tech else 0
    prep_count = prep["count"]

    # Detect asking an unrelated question back when not on a reverse-question turn
    asks_question_back = bool(re.search(r"(?:ますか|ですか|でしょうか)[？?]?$", user_text.strip()))
    unprompted_question_only = asks_question_back and intent != "quality_reverse_q" and intent_hits == 0 and concept_hits == 0

    # Pick best evidence sentence
    best_idx = 0
    best_score = -1
    for i, sent in enumerate(sentences, 1):
        s_score = 0
        if intent_regex:
            s_score += len(intent_regex.findall(sent)) * 2
        if tech:
            s_low = sent.casefold()
            s_score += sum(2 for sk in tech["cv_skills"] if sk.casefold() in s_low)
        if _PREP_SIGNALS["example"].search(sent) or _PREP_SIGNALS["result"].search(sent):
            s_score += 2
        if s_score > best_score:
            best_score = s_score
            best_idx = i

    total_signal = intent_hits + cv_hits + concept_hits + criteria_hits
    char_len = len(user_text.strip())

    if ling["has_refusal"] or unprompted_question_only or (total_signal == 0 and prep_count == 0):
        obj_coverage = "off_topic"
        best_idx = 0
    elif total_signal == 0 and char_len < 30:
        obj_coverage = "off_topic"
        best_idx = 0
    elif (
        char_len >= 32
        and (total_signal >= 2 or (intent == "general" and prep_count >= 2))
        and prep_count >= 2
        and not ling["has_broken_spacing"]
    ):
        obj_coverage = "full"
    elif total_signal >= 1 or prep_count >= 1:
        obj_coverage = "partial"
    else:
        obj_coverage = "off_topic"
        best_idx = 0

    return {
        "intent": intent,
        "coverage": obj_coverage,
        "evidence_index": best_idx,
        "intent_hits": intent_hits,
        "total_signal": total_signal,
        "unprompted_question_only": unprompted_question_only,
    }


def _select_fast_ollama_model() -> str:
    """Pick qwen2.5:1.5b for ultra-fast 25-token semantic classification when available, else configured model."""
    global _FAST_MODEL_CACHE
    if _FAST_MODEL_CACHE is not None:
        return _FAST_MODEL_CACHE
    try:
        with httpx.Client(timeout=1.5) as client:
            resp = client.get(f"{settings.ollama_base_url.rstrip('/')}/api/tags")
            if resp.status_code == 200:
                names = [m.get("name", "") for m in resp.json().get("models", [])]
                if "qwen2.5:1.5b" in names:
                    _FAST_MODEL_CACHE = "qwen2.5:1.5b"
                    return _FAST_MODEL_CACHE
    except Exception:
        pass
    _FAST_MODEL_CACHE = settings.ollama_model
    return _FAST_MODEL_CACHE


def _sync_fast_semantic_classify(question_ja: str, criteria: str, sentences: List[str]) -> Optional[Dict[str, Any]]:
    """Ultra-fast (~1.8-3.5s) 25-token semantic classifier with strict 4.2s hard timeout."""
    model = settings.ollama_model
    system = (
        "Classify Japanese interview answer. Return compact JSON ONLY: "
        '{"coverage":"off_topic"|"partial"|"full","evidence":int,"point":"method"|"reason"|"result"|"language"|"organization"}. '
        "off_topic if unrelated, refusal, or misses question. partial if missing key points. full if addresses question well."
    )
    payload = {
        "q": question_ja[:160],
        "req": (criteria or "Answer directly with example")[:120],
        "a": {str(i): s[:120] for i, s in enumerate(sentences[:4], 1)},
    }
    try:
        with httpx.Client(timeout=httpx.Timeout(3.8, connect=1.5)) as client:
            from .ai_gateway import gateway
            response = gateway.ollama_http(
                client,
                f"{settings.ollama_base_url.rstrip('/')}/api/chat",
                {
                    "model": model,
                    "messages": [
                        {"role": "system", "content": system},
                        {"role": "user", "content": json.dumps(payload, ensure_ascii=False, separators=(",", ":"))},
                    ],
                    "stream": False,
                    "format": "json",
                    "options": {"temperature": 0, "num_predict": 42, "num_ctx": 2048, "num_thread": 8},
                    "keep_alive": "15m",
                },
            )
            content = response["message"]["content"]
            parsed = json.loads(content)
            cov = parsed.get("coverage")
            if cov not in ("off_topic", "partial", "full"):
                return None
            ev = parsed.get("evidence")
            ev_int = ev if type(ev) is int and 0 <= ev <= len(sentences) else 0
            point = parsed.get("point") if parsed.get("point") in ("method", "reason", "result", "language", "organization") else None
            return {"coverage": cov, "evidence": ev_int, "point": point}
    except AiPolicyError as exc:
        use_fallback(exc)
        return None
    except Exception as exc:
        logger.info("[FastInterview] Semantic classifier fallback (%s)", type(exc).__name__)
        return None


def _compute_precision_scores(
    coverage: str,
    ling: Dict[str, Any],
    prep: Dict[str, Any],
    tech: Optional[Dict[str, Any]],
    rel: Dict[str, Any],
    cv_profile: Optional[Dict[str, Any]],
) -> Dict[str, int]:
    """Compute accurate, well-calibrated 0-100 scores grounded in linguistics, PREP, intent & CV evidence."""
    tier = ling["keigo_tier"]

    # 1. Grammar score (independent of topic, measures Japanese fluency & structure)
    if tier == "non_japanese":
        grammar = 15
    elif tier == "fragment":
        grammar = 35
    else:
        grammar = 66
        if ling["particle_count"] >= 2:
            grammar += 10
        elif ling["particle_count"] >= 1:
            grammar += 5
        if ling["sentence_count"] >= 2:
            grammar += 8
        if ling["kana_char_count"] >= 12:
            grammar += 6
        if prep["elements"]["reason"] or prep["elements"]["result"]:
            grammar += 4
        if ling["has_broken_spacing"]:
            grammar -= 24
        if ling["has_refusal"]:
            grammar -= 15
        grammar = max(25, min(96, grammar))

    # 2. Keigo score (measures exact Japanese business politeness register)
    if tier == "kenjougo":
        keigo = 88 + min(8, len(ling["kenjougo_hits"]) * 3)
    elif tier == "teineigo":
        keigo = 78 if ling["well_formed_ja"] else 62
        if ling["has_broken_spacing"]:
            keigo -= 14
    elif tier == "mixed":
        keigo = 56
    elif tier == "tameguchi":
        keigo = 34
    elif tier == "fragment":
        keigo = 22
    else:
        keigo = 12
    keigo = max(10, min(98, keigo))

    # 3. Manner score (business etiquette + PREP structure + relevance)
    if coverage == "off_topic":
        manner = 15 if (ling["has_refusal"] or rel["unprompted_question_only"]) else 22
    else:
        manner = 52 + prep["count"] * 10
        if tier == "kenjougo":
            manner += 8
        elif tier == "teineigo":
            manner += 4
        elif tier == "tameguchi":
            manner -= 22
        elif tier == "mixed":
            manner -= 10
        if ling["has_broken_spacing"]:
            manner -= 15
        manner = max(20, min(96, manner))

    cap = {"off_topic": 25, "partial": 69, "full": 100}[coverage]
    result: Dict[str, int] = {
        "grammar_score": grammar,
        "keigo_score": keigo,
        "manner_score": min(manner, cap),
    }

    # 4 & 5. Technical & CV alignment scores (for CV technical interviews)
    if cv_profile is not None and tech is not None:
        if coverage == "off_topic":
            tech_score = 10
            cv_score = 5
        else:
            tech_score = 48
            tech_score += min(24, len(tech["answer_concepts"]) * 10)
            tech_score += min(12, len(tech["matched_criteria_labels"]) * 6)
            if prep["elements"]["example"]:
                tech_score += 6
            if prep["elements"]["result"]:
                tech_score += 6
            if tech["has_metrics"]:
                tech_score += 6
            if rel["intent"] == "self_intro" and tech["matched_cv_skills"]:
                tech_score = max(tech_score, 76 + min(12, len(tech["matched_cv_skills"]) * 4))
            tech_score = max(15, min(96, tech_score))

            cv_score = 40
            cv_score += min(32, len(tech["matched_cv_skills"]) * 14)
            cv_score += min(18, len(tech["matched_cv_projects"]) * 16)
            cv_score += min(16, tech["related_cv_domain_count"] * 6)
            if coverage == "full" and tech["related_cv_domain_count"] >= 1:
                cv_score = max(cv_score, 76)
            cv_score = max(10, min(96, cv_score))

        result["technical_score"] = min(tech_score, cap)
        result["cv_alignment_score"] = min(cv_score, cap)

    return result


def _build_specific_improvement_vi(
    coverage: str,
    intent: str,
    ling: Dict[str, Any],
    prep: Dict[str, Any],
    tech: Optional[Dict[str, Any]],
    focus_point: Optional[str],
) -> str:
    """Produce specific, actionable Vietnamese improvement guidance tailored to the exact answer."""
    if coverage == "off_topic":
        intent_guides = {
            "self_intro": "Hãy giới thiệu tên, chuyên ngành/kinh nghiệm và các công nghệ chính trong CV của bạn theo trình tự: Chào hỏi → Chuyên môn → Lời kết lịch sự.",
            "motivation": "Hãy nêu rõ lý do chọn ngành IT Nhật Bản, điểm bạn ấn tượng ở doanh nghiệp và định hướng đóng góp trong tương lai.",
            "performance_opt": "Hãy trả lời thẳng vào giải pháp tối ưu hiệu năng cụ thể (như Indexing, Caching với Redis, tối ưu truy vấn SQL hoặc xử lý bất đồng bộ).",
            "project_challenge": "Hãy chọn 1 lỗi hoặc thách thức kỹ thuật thực tế trong dự án, nêu rõ nguyên nhân gốc (root cause), cách xử lý và kết quả đạt được.",
            "bug_horensou": "Hãy thể hiện tinh thần Ho-Ren-So: báo cáo ngay cho cấp trên/leader, đánh giá phạm vi ảnh hưởng và đề xuất phương án xử lý.",
            "quality_reverse_q": "Hãy chia sẻ cách bạn đảm bảo chất lượng code (Unit test, Code review) và đặt ít nhất 1 câu hỏi ngược thể hiện sự quan tâm đến công ty.",
        }
        return intent_guides.get(
            intent,
            "Trả lời trực tiếp vào trọng tâm câu hỏi bằng 2–3 câu tiếng Nhật lịch sự kèm ví dụ cụ thể từ kinh nghiệm của bạn.",
        )

    tips: List[str] = []
    if ling["keigo_tier"] in ("tameguchi", "mixed"):
        tips.append("chuyển toàn bộ câu sang thể lịch sự 「です・ます」 hoặc Khiêm nhường ngữ 「いたします」 để phù hợp môi trường phỏng vấn Nhật Bản")
    if ling["has_broken_spacing"]:
        tips.append("viết liền mạch tiếng Nhật theo đúng dấu câu (、 。) thay vì ngắt khoảng trắng rời rạc giữa các từ")
    if not prep["elements"]["reason"] or focus_point == "reason":
        tips.append("giải thích rõ lý do hoặc nguyên nhân gốc rễ khiến bạn lựa chọn giải pháp đó (dùng 「〜ため」「〜ので」)")
    if not prep["elements"]["result"] or focus_point == "result":
        tips.append("bổ sung kết quả cụ thể sau khi thực hiện (nếu có số liệu đo lường trước/sau sẽ tăng sức thuyết phục rõ rệt)")
    if not prep["elements"]["point"] or focus_point == "organization":
        tips.append("mở đầu bằng kết luận ngắn gọn (「結論から申し上げますと、…」) theo cấu trúc PREP")
    if tech and tech["missing_criteria_labels"] and len(tips) < 2:
        tips.append(f"mở rộng thêm về {', '.join(tech['missing_criteria_labels'][:2])}")

    if not tips:
        return "Câu trả lời đã đầy đủ ý chính. Để đạt điểm tuyệt đối, hãy thêm một ví dụ ngắn hoặc con số kiểm chứng kết quả thực tế."
    return "Để nâng cao điểm số, hãy " + "; ".join(tips[:2]) + "."


async def fast_hybrid_evaluate_turn(
    industry_name: str,
    question: Dict[str, Any],
    user_text: str,
    cv_profile: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Production evaluator guaranteeing <= 4.5s latency, strict off-topic detection, and rich Vietnamese feedback."""
    score_keys = ["grammar_score", "keigo_score", "manner_score"]
    if cv_profile is not None:
        score_keys += ["technical_score", "cv_alignment_score"]

    # 1. Instant deterministic pre-checks (< 2ms)
    guarded = fast_guard_evaluation(question, user_text, score_keys, cv_profile)
    if guarded is not None:
        return guarded

    question_ja = question.get("message_ja", "")
    criteria = str(question.get("expected_criteria") or question.get("focus") or "")
    sentences = split_sentences(user_text)

    # 2. Fast linguistic, PREP, CV/technical & objective relevance analysis (< 2ms)
    ling = analyze_japanese_linguistics(user_text)
    prep = analyze_prep_structure(user_text)
    tech = analyze_technical_and_cv(user_text, question, cv_profile) if cv_profile is not None else None
    rel = assess_objective_relevance(user_text, question, ling, prep, tech)

    # 3. Ultra-fast 25-token LLM semantic verification (strict <= 4.2s wall-clock cap -> ALWAYS < 5s total)
    try:
        llm_sem = await asyncio.wait_for(
            asyncio.to_thread(_sync_fast_semantic_classify, question_ja, criteria, sentences),
            timeout=4.2,
        )
    except asyncio.TimeoutError:
        logger.info("[FastInterview] Semantic classifier hit 4.2s cap; using objective precision evaluation.")
        llm_sem = None

    # 4. Fuse objective relevance with LLM semantic classification (objective catches hallucinations!)
    coverage = rel["coverage"]
    focus_point = llm_sem.get("point") if llm_sem else None
    if llm_sem is not None:
        llm_cov = llm_sem["coverage"]
        # Never let a sycophantic small model upgrade an objectively off-topic answer to full
        if rel["coverage"] == "off_topic":
            coverage = "off_topic"
        elif llm_cov == "off_topic" and rel["total_signal"] <= 1:
            coverage = "off_topic"
        elif llm_cov == "full" and rel["coverage"] == "partial" and len(user_text.strip()) >= 28 and prep["count"] >= 2:
            coverage = "full"

    evidence_idx = rel["evidence_index"]
    if evidence_idx == 0 and llm_sem and 1 <= llm_sem["evidence"] <= len(sentences) and coverage != "off_topic":
        evidence_idx = llm_sem["evidence"]
    has_evidence = 1 <= evidence_idx <= len(sentences) and coverage != "off_topic"
    evidence_text = sentences[evidence_idx - 1] if has_evidence else ""

    # 5. Compute calibrated precision scores
    scores = _compute_precision_scores(coverage, ling, prep, tech, rel, cv_profile)
    cap = {"off_topic": 25, "partial": 69, "full": 100}[coverage]

    # 6. Assemble rich, accurate Vietnamese feedback & Japanese suggestion
    advice_sections: List[str] = []
    if coverage != "off_topic":
        advice_sections.append(f"Điểm làm tốt — {synthesize_verified_strength_vi(ling, prep, tech)}")
    advice_sections.append(build_keigo_feedback_vi(ling))
    advice_sections.append(
        f"Cần cải thiện — {_build_specific_improvement_vi(coverage, rel['intent'], ling, prep, tech, focus_point)}"
    )

    corrected = (
        build_tailored_model_answer_ja(question, cv_profile)
        if coverage == "off_topic"
        else select_corrected_sentence(None, user_text, ling, has_evidence)
    )

    return {
        **scores,
        "score_cap": cap,
        "evidence": evidence_text,
        "corrected_sentence": corrected,
        "advice_vi": "\n\n".join(advice_sections),
        "technical_advice_vi": build_technical_advice_vi(coverage, tech, prep, cv_profile) if tech is not None else "",
        "npc_reaction": {"off_topic": "strict", "partial": "thinking", "full": "happy"}[coverage],
        "details": _build_details(ling, prep, tech),
    }


def calibrate_scores(
    data: Dict[str, Any],
    coverage: str,
    ling: Dict[str, Any],
    prep: Dict[str, Any],
    tech: Optional[Dict[str, Any]],
    cv_profile: Optional[Dict[str, Any]],
) -> Dict[str, Any]:
    """Calibrate LLM scores against objective Japanese linguistics & CV grounding to eliminate 3B hallucinations."""
    tier = ling["keigo_tier"]

    keigo = int(data["keigo_score"])
    if tier == "non_japanese":
        keigo = min(keigo, 15)
    elif tier == "fragment":
        keigo = min(keigo, 30)
    elif tier == "tameguchi":
        keigo = min(keigo, 42)
    elif tier == "mixed":
        keigo = min(keigo, 68)
    elif tier == "teineigo":
        if ling["well_formed_ja"]:
            keigo = max(keigo, 75)
        keigo = min(keigo, 94)
    elif tier == "kenjougo":
        if ling["well_formed_ja"]:
            keigo = max(keigo, 86)
        elif ling["has_japanese"]:
            keigo = max(keigo, 80)
    data["keigo_score"] = max(0, min(100, keigo))

    grammar = int(data["grammar_score"])
    if tier == "non_japanese":
        grammar = min(grammar, 20)
    elif ling["has_broken_spacing"]:
        grammar = min(grammar, 50)
    elif ling["well_formed_ja"] and coverage != "off_topic":
        floor = 78 if (ling["sentence_count"] >= 2 and prep["count"] >= 2) else 72
        grammar = max(grammar, floor)
    data["grammar_score"] = max(0, min(100, grammar))

    manner = int(data["manner_score"])
    if coverage == "full" and ling["well_formed_ja"] and tier in ("teineigo", "kenjougo"):
        manner_floor = 80 if prep["count"] >= 3 else 74
        manner = max(manner, manner_floor)
    elif tier == "tameguchi":
        manner = min(manner, 55)
    data["manner_score"] = max(0, min(100, manner))

    if tech is not None and isinstance(cv_profile, dict) and cv_profile:
        if "technical_score" in data and coverage != "off_topic":
            tech_score = int(data["technical_score"])
            if len(tech["answer_concepts"]) >= 2 and coverage == "full":
                tech_score = max(tech_score, 78)
            elif len(tech["answer_concepts"]) >= 1 and coverage == "partial":
                tech_score = max(tech_score, 58)
            data["technical_score"] = max(0, min(100, tech_score))

        if "cv_alignment_score" in data and coverage != "off_topic":
            cv_score = int(data["cv_alignment_score"])
            hits = tech["related_cv_domain_count"]
            if hits >= 2 and coverage == "full":
                cv_score = max(cv_score, 80)
            elif hits >= 1:
                cv_score = max(cv_score, 68 if coverage == "full" else 58)
            data["cv_alignment_score"] = max(0, min(100, cv_score))

    cap = {"off_topic": 25, "partial": 69, "full": 100}[coverage]
    for key in ("manner_score", "technical_score", "cv_alignment_score"):
        if key in data:
            data[key] = min(int(data[key]), cap)
    data["score_cap"] = cap
    data["npc_reaction"] = {"off_topic": "strict", "partial": "thinking", "full": "happy"}[coverage]
    return data


def build_technical_advice_vi(
    coverage: str,
    tech: Dict[str, Any],
    prep: Dict[str, Any],
    cv_profile: Optional[Dict[str, Any]],
) -> str:
    """Generate grounded, concrete technical & CV alignment feedback in Vietnamese."""
    if cv_profile is None:
        return ""

    parts: List[str] = []
    if coverage == "off_topic":
        criteria = tech.get("criteria_raw") or "trọng tâm kỹ thuật của câu hỏi"
        parts.append(
            f"Câu trả lời chưa đi đúng trọng tâm kỹ thuật CTO đang hỏi ({criteria})."
        )
        if tech["cv_skills"]:
            parts.append(
                f"Gợi ý liên hệ CV: Hãy dẫn chứng trực tiếp bằng kỹ năng {', '.join(tech['cv_skills'][:4])} "
                "hoặc dự án thực tế trong CV của bạn."
            )
        return " ".join(parts)

    matched_items: List[str] = []
    if tech["matched_cv_skills"]:
        matched_items.append(f"khớp trực tiếp kỹ năng CV ({', '.join(tech['matched_cv_skills'][:4])})")
    if tech["matched_cv_projects"]:
        matched_items.append(f"liên hệ dự án {', '.join(tech['matched_cv_projects'][:2])}")
    if tech["answer_concepts"]:
        matched_items.append(f"thể hiện kiến thức về {', '.join(tech['answer_concepts'][:3])}")

    if matched_items:
        parts.append("Điểm chuyên môn: Bạn đã " + ", ".join(matched_items) + ".")
    else:
        parts.append("Điểm chuyên môn: Câu trả lời mới ở mức tổng quan, chưa nêu rõ thuật ngữ hoặc cơ chế kỹ thuật cụ thể.")

    gaps: List[str] = []
    if tech["missing_criteria_labels"]:
        gaps.append(f"bổ sung thêm góc nhìn về {', '.join(tech['missing_criteria_labels'][:3])}")
    if not tech["has_metrics"]:
        gaps.append("đưa thêm số liệu đo lường trước/sau (ví dụ: thời gian phản hồi ms, tỷ lệ giảm tải %)")
    if not prep["elements"]["reason"]:
        gaps.append("giải thích rõ nguyên nhân gốc rễ (root cause) và lý do chọn giải pháp này thay vì phương án khác")
    if not tech["matched_cv_skills"] and tech["cv_skills"]:
        gaps.append(f"gắn trực tiếp với tech stack trong CV như {', '.join(tech['cv_skills'][:3])}")

    if gaps:
        parts.append("Để đạt điểm kỹ thuật cao hơn: Hãy " + "; ".join(gaps[:3]) + ".")

    return " ".join(parts)


def build_keigo_feedback_vi(ling: Dict[str, Any]) -> str:
    """Concise, accurate Vietnamese Keigo breakdown."""
    tier = ling["keigo_tier"]
    if tier == "kenjougo":
        examples = ", ".join(ling["kenjougo_hits"][:2])
        return f"Kính ngữ ({ling['keigo_tier_label']}) — Sử dụng tốt kính ngữ doanh nghiệp ({examples})."
    if tier == "teineigo":
        if ling["upgrade_tips"]:
            return (
                f"Kính ngữ ({ling['keigo_tier_label']}) — Lịch sự, đúng chuẩn cơ bản. "
                f"Gợi ý nâng lên Khiêm nhường ngữ: {'; '.join(ling['upgrade_tips'][:2])}."
            )
        return (
            f"Kính ngữ ({ling['keigo_tier_label']}) — Câu văn lịch sự, rõ ràng. "
            "Có thể nâng cấp thêm bằng 謙譲語 (như 「〜いたしました」「〜ております」「〜と存じます」) để chuyên nghiệp hơn."
        )
    if tier == "mixed":
        return (
            f"Kính ngữ ({ling['keigo_tier_label']}) — Có chỗ chuyển sang thể ngắn không đồng nhất. "
            "Hãy giữ thống nhất đuôi câu lịch sự 「です・ます」 hoặc 「いたします」 xuyên suốt câu trả lời."
        )
    if tier == "tameguchi":
        return (
            f"Kính ngữ ({ling['keigo_tier_label']}) — Đang dùng thể thông thường, không phù hợp khi phỏng vấn tại công ty Nhật. "
            "Cần chuyển toàn bộ động từ/tính từ sang 「です・ます」 hoặc 「いたします・ております」."
        )
    return (
        f"Kính ngữ ({ling['keigo_tier_label']}) — Hãy diễn đạt thành câu tiếng Nhật hoàn chỉnh có đuôi lịch sự 「です・ます」."
    )


def synthesize_verified_strength_vi(
    ling: Dict[str, Any],
    prep: Dict[str, Any],
    tech: Optional[Dict[str, Any]],
) -> str:
    """Fallback genuine strength in Vietnamese when LLM leaves strength empty or puts advice in it."""
    strengths: List[str] = []
    if tech and tech["matched_cv_skills"]:
        strengths.append(f"liên hệ trực tiếp kỹ năng trong CV ({', '.join(tech['matched_cv_skills'][:3])})")
    elif tech and tech["answer_concepts"]:
        strengths.append(f"nêu được hướng xử lý liên quan đến {', '.join(tech['answer_concepts'][:2])}")
    if prep["elements"]["result"]:
        strengths.append("có đề cập đến kết quả sau khi thực hiện")
    elif prep["elements"]["example"]:
        strengths.append("có mô tả hành động cụ thể")
    if ling["keigo_tier"] == "kenjougo":
        strengths.append("sử dụng kính ngữ doanh nghiệp phù hợp bối cảnh phỏng vấn")
    elif ling["keigo_tier"] == "teineigo":
        strengths.append("giữ được giọng điệu lịch sự (です・ます)")

    if strengths:
        return "Bạn đã " + " và ".join(strengths[:2]) + "."
    return "Bạn đã chủ động trả lời theo hướng câu hỏi đặt ra."


def is_valid_strength_vi(text: str) -> bool:
    """Reject empty strings or improvement imperatives accidentally placed in strength_vi."""
    cleaned = text.strip()
    if len(cleaned) < 8:
        return False
    if _IMPROVEMENT_PREFIX_IN_STRENGTH.search(cleaned):
        return False
    return True


def select_corrected_sentence(
    llm_correction: Optional[str],
    user_text: str,
    ling: Dict[str, Any],
    has_evidence: bool,
) -> Optional[str]:
    """Choose a genuinely helpful business Japanese rewrite without hallucinating or returning an identical copy."""
    if not has_evidence:
        return None

    user_norm = re.sub(r"\s+", "", user_text.strip())
    if llm_correction:
        cand = llm_correction.strip().strip("「」\"'")
        cand_norm = re.sub(r"\s+", "", cand)
        if _JAPANESE_CHAR_REGEX.search(cand) and cand_norm != user_norm and len(cand) >= 6:
            return cand

    if ling.get("upgraded_sentence"):
        return ling["upgraded_sentence"]

    # Also upgrade simple casual sentences if user spoke Tameguchi
    if ling["keigo_tier"] == "tameguchi":
        rewritten = user_text.strip()
        rewritten = re.sub(r"するよ(?=。|$)", "いたします", rewritten)
        rewritten = re.sub(r"する(?=。|$)", "いたします", rewritten)
        rewritten = re.sub(r"直す(?=。|$)", "修正いたします", rewritten)
        rewritten = re.sub(r"だよ(?=。|$)", "です", rewritten)
        rewritten = re.sub(r"だ(?=。|$)", "です", rewritten)
        if rewritten != user_text.strip():
            return rewritten

    return None


def _build_details(
    ling: Dict[str, Any],
    prep: Dict[str, Any],
    tech: Optional[Dict[str, Any]],
) -> Dict[str, Any]:
    return {
        "keigo_tier": ling["keigo_tier"],
        "keigo_tier_label": ling["keigo_tier_label"],
        "kenjougo_hits": ling["kenjougo_hits"],
        "upgrade_tips": ling["upgrade_tips"],
        "prep": prep["elements"],
        "matched_cv_skills": tech["matched_cv_skills"] if tech else [],
        "answer_concepts": tech["answer_concepts"] if tech else [],
    }
