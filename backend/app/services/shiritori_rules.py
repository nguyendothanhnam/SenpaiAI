"""Pure Japanese reading, chaining, romaji and turn-clock rules."""

import re
import unicodedata
from datetime import timezone

LEVELS = ("N5", "N4", "N3", "N2", "N1")
SMALL = dict(zip("ぁぃぅぇぉゃゅょっゎゕゖ", "あいうえおやゆよつわかけ", strict=True))
VOWELS = {
    vowel: frozenset(row) for vowel, row in (
        ("あ", "ぁあかがさざただなはばぱまゃやらゎわゕ"),
        ("い", "ぃいきぎしじちぢにひびぴみりゐ"),
        ("う", "ぅうくぐすずつづぬふぶぷむゅゆるゔ"),
        ("え", "ぇえけげせぜてでねへべぺめれゑゖ"),
        ("お", "ぉおこごそぞとどのほぼぽもょよろを"),
    )
}
ROMAN = {
    kana: latin
    for row, syllables in (
        ("あいうえお", "a i u e o"), ("かきくけこ", "ka ki ku ke ko"),
        ("がぎぐげご", "ga gi gu ge go"), ("さしすせそ", "sa shi su se so"),
        ("ざじずぜぞ", "za ji zu ze zo"), ("たちつてと", "ta chi tsu te to"),
        ("だぢづでど", "da ji zu de do"), ("なにぬねの", "na ni nu ne no"),
        ("はひふへほ", "ha hi fu he ho"), ("ばびぶべぼ", "ba bi bu be bo"),
        ("ぱぴぷぺぽ", "pa pi pu pe po"), ("まみむめも", "ma mi mu me mo"),
        ("やゆよ", "ya yu yo"), ("らりるれろ", "ra ri ru re ro"),
        ("わゐゑをんゔ", "wa wi we wo n vu"),
    ) for kana, latin in zip(row, syllables.split(), strict=True)
}
YOON = {
    kana + small: prefix + vowel
    for kana, prefix in {"き": "ky", "ぎ": "gy", "し": "sh", "じ": "j", "ち": "ch", "ぢ": "j",
                        "に": "ny", "ひ": "hy", "び": "by", "ぴ": "py", "み": "my", "り": "ry"}.items()
    for small, vowel in zip("ゃゅょ", "auo", strict=True)
}
YOON.update({
    "ふぁ": "fa", "ふぃ": "fi", "ふぇ": "fe", "ふぉ": "fo", "てぃ": "ti", "でぃ": "di",
    "とぅ": "tu", "どぅ": "du", "うぃ": "wi", "うぇ": "we", "うぉ": "wo",
    "しぇ": "she", "じぇ": "je", "ちぇ": "che", "つぁ": "tsa", "つぃ": "tsi", "つぇ": "tse", "つぉ": "tso",
    "ゔぁ": "va", "ゔぃ": "vi", "ゔぇ": "ve", "ゔぉ": "vo",
})
ROMAN_INPUT = re.compile(r"[a-zāīūēōâîûêô]+(?:[-'][a-zāīūēōâîûêô]+)*")
JAPANESE_INPUT = re.compile(r"[ぁ-ゖァ-ヶー々〆\u3400-\u9fff\U00020000-\U000323af]+(?:・[ぁ-ゖァ-ヶー々〆\u3400-\u9fff\U00020000-\U000323af]+)*")
ROMAN_ALIASES = str.maketrans("āīūēōâîûêô", "aiueoaiueo")


def fold_kana(text: str) -> str:
    return "".join(chr(ord(char) - 0x60) if "ァ" <= char <= "ヶ" else char
                   for char in unicodedata.normalize("NFKC", text))


def normalize_reading(text: str) -> str:
    value = "".join(char for char in fold_kana(text) if unicodedata.category(char)[0] not in "PSZ")
    return value if re.fullmatch("[ぁ-ゖ][ぁ-ゖー]*", value) else ""


def first_kana(reading: str) -> str:
    value = normalize_reading(reading)
    return SMALL.get(value[0], value[0]) if value else ""


def last_kana(reading: str) -> str:
    value = normalize_reading(reading)
    if not value:
        return ""
    last = value[-1]
    if last != "ー":
        return SMALL.get(last, last)
    preceding = value.rstrip("ー")[-1]
    return next((vowel for vowel, letters in VOWELS.items() if preceding in letters), "")


def kana_romaji(reading: str) -> str:
    result, index, geminate = [], 0, False
    while index < len(reading):
        char = reading[index]
        pair = reading[index:index + 2]
        token = YOON.get(pair)
        if token:
            index += 1
        elif char == "ー":
            token = next((letter for letter in reversed("".join(result)) if letter in "aiueo"), "")
        elif char == "っ":
            geminate = True
        else:
            token = ROMAN.get(SMALL.get(char, char), "")
        if token:
            result.append((token[0] if geminate and token[0] not in "aiueo" else "") + token)
            geminate = False
        index += 1
    return "".join(result)


def roman_keys(value: str) -> tuple[str, ...]:
    value = value.casefold().replace("'", "").replace("-", "").translate(ROMAN_ALIASES)
    aliases = {"sya": "sha", "syu": "shu", "syo": "sho", "tya": "cha", "tyu": "chu", "tyo": "cho",
               "jya": "ja", "jyu": "ju", "jyo": "jo", "si": "shi", "ti": "chi", "tu": "tsu", "hu": "fu", "zi": "ji",
               "tch": "cch"}
    folded = re.sub("|".join(aliases), lambda match: aliases[match[0]], value)
    versions = (value, folded, re.sub(r"nn(?=$|[^aiueoyn])", "n", value))
    return tuple(dict.fromkeys((*versions, *(re.sub(r"ou|oo|uu|aa|ii|ee|ei", lambda match: match[0][0], form)
                                              for form in versions))))


def input_token(text: str) -> tuple[str, str] | None:
    value = unicodedata.normalize("NFKC", text).strip().casefold().replace("’", "'")
    if not 1 <= len(value) <= 40:
        return None
    if ROMAN_INPUT.fullmatch(value):
        return "roman", value
    if JAPANESE_INPUT.fullmatch(value):
        return "japanese", fold_kana(value).replace("・", "")
    return None


def level_allowed(level: str, ceiling: str) -> bool:
    return level in LEVELS and ceiling in LEVELS and LEVELS.index(level) <= LEVELS.index(ceiling)


def link_error(reading: str, level: str | None, ceiling: str, required: str, used: set[str]) -> str | None:
    if level is not None and not level_allowed(level, ceiling):
        return "level_locked"
    if reading in used:
        return "already_used"
    if first_kana(reading) != required or not last_kana(reading):
        return "wrong_initial"
    return "ends_n" if last_kana(reading) == "ん" else None


def utc(value):
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


def clock_state(now, opens, deadline) -> str:
    if utc(now) < utc(opens):
        return "thinking"
    return "timeout" if utc(now) >= utc(deadline) else "ready"
