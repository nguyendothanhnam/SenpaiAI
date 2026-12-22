"""Python counterparts of falling.ts, cipher.ts, shiritori.ts and room-rules.ts."""

from math import floor

from .shiritori_rules import LEVELS, SMALL, fold_kana, level_allowed

BASE_KANA = "あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをん"
LONG_VOWELS = {
    "あ": "ぁあかがさざただなはばぱまゃやらゎわ",
    "い": "ぃいきぎしじちぢにひびぴみり",
    "う": "ぅうくぐすずつづぬふぶぷむゅゆるゔ",
    "え": "ぇえけげせぜてでねへべぺめれ",
    "お": "ぉおこごそぞとどのほぼぽもょよろを",
}
CIPHER_LENGTHS = {"easy": (2, 4), "normal": (3, 6), "hard": (4, 10)}
CIPHER_REVEALS = {"easy": 2, "normal": 1, "hard": 0}
FALLING_SPEED = {"easy": .8, "normal": 1, "hard": 1.3}
JS_WHITESPACE = "\u0009\u000a\u000b\u000c\u000d\u0020\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"


def first_kana(text):
    first = fold_kana(text)[:1]
    return SMALL.get(first, first)


def last_kana(text):
    value = fold_kana(text)
    if value.endswith("ー"):
        last = value.rstrip("ー")[-1:]
        return next((vowel for vowel, row in LONG_VOWELS.items() if last and last in row), "")
    last = value[-1:]
    return SMALL.get(last, last)


def katakana(text):
    return "".join(chr(ord(char) + 0x60) if "ぁ" <= char <= "ゖ" else char for char in fold_kana(text))


def falling_answer(item, mode):
    if mode == "meaning":
        return item["meaning"].strip(JS_WHITESPACE)
    return fold_kana(item["readings"][0]) if item["readings"] else ""


def falling_distractors(pool, item, mode):
    accepted = set(map(fold_kana, item["readings"])) if mode == "reading" else {falling_answer(item, mode)}
    answers = dict.fromkeys(falling_answer(other, mode) for other in pool if other["level"] == item["level"])
    return [answer for answer in answers if answer and answer not in accepted]


def falling_question(item, mode, distractors, random):
    if len(distractors) < 3:
        raise ValueError("insufficient_answers")
    answer = falling_answer(item, mode)
    options = [answer, *random.sample(distractors, 3)]
    random.shuffle(options)
    return answer, options


def falling_rules(level, difficulty, correct):
    stage = correct // 5
    return {
        "durationMs": max(2800, (12500 - LEVELS.index(level) * 600 - stage * 650) / FALLING_SPEED[difficulty]),
        "maxActive": min(3, 1 + stage // 2),
        "spawnMs": max(1800, 4200 - stage * 180),
    }


def falling_points(age_ms, duration_ms):
    # Math.round on this nonnegative range rounds half values up.
    speed = 100 * max(0, min(1, 1 - age_ms / duration_ms))
    integer = floor(speed)
    return 50 + integer + int(speed - integer >= .5)


def kana_word(word, alphabet):
    return fold_kana(word["reading"]) if alphabet == "hiragana" else katakana(word["reading"])


def utf16_length(text):
    return len(text.encode("utf-16-le")) // 2


def cipher_candidates(pool, difficulty):
    low, high = CIPHER_LENGTHS[difficulty]
    return [word for word in pool if low <= utf16_length(word["reading"]) <= high]


def cipher_pool_for_progress(pool, difficulty, correct):
    candidates = cipher_candidates(pool, difficulty)
    target = CIPHER_LENGTHS[difficulty][0] + correct // 3
    band = [word for word in candidates if target <= utf16_length(word["reading"]) <= target + 1]
    return band or candidates


def create_cipher(word, alphabet, difficulty, random):
    plain = list(kana_word(word, alphabet))
    symbols = list(dict.fromkeys(kana_word({"reading": BASE_KANA}, alphabet) + "".join(plain)))
    random.shuffle(symbols)
    shift = random.randrange(1, len(symbols))
    table = dict(zip(symbols, symbols[shift:] + symbols[:shift]))
    count = max(0, CIPHER_REVEALS[difficulty] - LEVELS.index(word["level"]) // 2)
    revealed = random.sample(range(len(plain)), min(max(0, len(plain) - 1), count))
    return {"plain": plain, "encoded": [table[char] for char in plain], "table": table,
            "revealed": revealed, "hints": 0}


def reveal_cipher(cipher):
    index = next((index for index in range(len(cipher["plain"])) if index not in cipher["revealed"]), None)
    return cipher if index is None else {**cipher, "revealed": [*cipher["revealed"], index], "hints": cipher["hints"] + 1}


def solve_cipher(cipher, answer):
    return fold_kana(answer.strip(JS_WHITESPACE)) == fold_kana("".join(cipher["plain"]))


def cipher_points(length, hints):
    return max(10, length * 40 - hints * 25)


def legal_words(current, pool, used):
    tail = last_kana(current["reading"])
    if not tail or tail == "ん":
        return []
    return [word for word in eligible_words(current, pool, used)
            if first_kana(word["reading"]) == tail and last_kana(word["reading"]) != "ん"]


def eligible_words(current, pool, used):
    return [word for word in pool if word["level"] == current["level"] and word["id"] not in used
            and word["id"] != current["id"]]


def shiritori_choices(current, pool, used, random):
    valid = legal_words(current, pool, used)
    if not valid:
        return []
    valid_ids = {word["id"] for word in valid}
    invalid = [word for word in eligible_words(current, pool, used) if word["id"] not in valid_ids]
    if len(invalid) < 3:
        return []
    choices = [random.choice(valid), *random.sample(invalid, 3)]
    random.shuffle(choices)
    return choices


def shiritori_start(pool, random):
    order = list(pool)
    random.shuffle(order)
    return next((word for word in order if last_kana(word["reading"]) != "ん"
                 and len(shiritori_choices(word, pool, {word["id"]}, random)) == 4), None)


def shiritori_points(chain):
    return 100 + min(200, chain * 10)


def room_race_points(base, position):
    return base + max(0, 55 - 15 * position)


def room_shiritori_error(reading, level, ceiling, required, repeated):
    if not level_allowed(level, ceiling):
        return "level_locked"
    if repeated:
        return "already_used"
    last = last_kana(reading)
    if first_kana(reading) != required or not last:
        return "wrong_initial"
    return "ends_n" if last == "ん" else None
