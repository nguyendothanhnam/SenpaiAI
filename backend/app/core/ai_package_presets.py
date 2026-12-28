"""Starting points only. Calibrate against measured usage and provider costs in a NEW version."""
# code: (daily tokens, monthly tokens, requests/minute, input/call, output/call, VND for 30 days, tier)
LIMITS = {
    "default": (20_000, 300_000, 6, 3_000, 600, 0, 0),
    "standard": (80_000, 1_500_000, 15, 6_000, 1_200, 49_000, 1),
    "pro": (250_000, 5_000_000, 30, 12_000, 2_000, 99_000, 2),
}
TERM_DAYS = 30

FREE = ["chat", "analysis_grammar"]
STANDARD = [*FREE, "grammar_practice", "listening"]
PRO = [*STANDARD, "voice", "internship"]
ACCESS = {"default": FREE, "standard": STANDARD, "pro": PRO}

LABELS = {
    "default": {
        "vi": {"name": "Miễn phí", "description": "Trò chuyện và phân tích ngữ pháp."},
        "en": {"name": "Free", "description": "Chat and grammar analysis."},
    },
    "standard": {
        "vi": {"name": "Tiêu chuẩn", "description": "Gồm quyền lợi gói Miễn phí, sinh câu hỏi AI và tạo bài nghe từ thư viện."},
        "en": {"name": "Standard", "description": "Free features, AI question generation and listening lessons from the library."},
    },
    "pro": {
        "vi": {"name": "Nâng cao", "description": "Gồm quyền lợi gói Tiêu chuẩn, phản hồi giọng nói và đánh giá phỏng vấn."},
        "en": {"name": "Pro", "description": "Standard features, voice feedback and interview assessments."},
    },
}


def policy(code):
    daily, monthly, rpm, inputs, outputs, _, _ = LIMITS[code]
    return dict(daily_tokens=daily, monthly_tokens=monthly, requests_per_minute=rpm,
                max_input_tokens=inputs, max_output_tokens=outputs, allowed_features=ACCESS[code])
