"""Index the bundled minigame words and the public vocabulary table."""

from collections import defaultdict
from dataclasses import dataclass, asdict
from random import Random
from threading import Lock
from time import monotonic
from weakref import WeakKeyDictionary

from sqlalchemy import select

from ..models.database import Vocabulary
from .minigame_learning import words
from .shiritori_rules import LEVELS, ROMAN, first_kana, input_token, kana_romaji, last_kana, normalize_reading, roman_keys

TTL_SECONDS = 300
INITIALS = tuple(char for char in ROMAN if char != "ん")


@dataclass(frozen=True, slots=True)
class Word:
    id: str
    word: str
    reading: str
    level: str
    meaning_vi: str | None
    meaning_en: str | None
    first: str
    last: str

    @property
    def identity(self):
        return word_identity(self.id)

    def payload(self):
        return {**asdict(self), "verified": True}


def word_identity(key):
    return key.rsplit(":", 1)[0] if key.startswith("vocab:") else key


def _word(key, spelling, reading, level, vi=None, en=None):
    if not isinstance(reading, str) or not isinstance(spelling, str):
        return None
    normalized = normalize_reading(reading)
    if (not normalized or len(normalized) > 40 or level not in LEVELS or not input_token(spelling)
            or not last_kana(normalized) or len(key) > 80):
        return None
    return Word(key, spelling, normalized, level, vi.strip()[:500] if vi else None, en.strip()[:500] if en else None,
                first_kana(normalized), last_kana(normalized))


def _values(metadata, key):
    value = metadata.get(key)
    return (item for item in value if isinstance(item, str)) if isinstance(value, list) else ()


def vocabulary_words(row):
    metadata = row.source_metadata if isinstance(row.source_metadata, dict) else {}
    for reading in dict.fromkeys((row.reading, *_values(metadata, "other_readings"))):
        normalized = normalize_reading(reading)
        candidate = _word(f"vocab:{row.id}:{normalized}", row.japanese_word, reading, row.jlpt_level,
                          row.meaning if row.meaning_vi_status != "automatic" else None, row.meaning_en)
        if candidate:
            # The stored romanization is for the primary reading only.
            roman = row.romaji if normalized == normalize_reading(row.reading) else None
            yield candidate, tuple(_values(metadata, "other_forms")), roman


class Lexicon:
    def __init__(self, entries):
        aliases, buckets, exact = defaultdict(dict), defaultdict(list), defaultdict(set)
        known = {}
        self.by_id = {}
        for word, forms, roman in entries:
            token = input_token(word.word)
            pair = (token, word.reading)
            if pair not in known:
                known[pair] = word
                exact[word.level].add(word.id)
                buckets[word.level, word.first].append(word)
            self.by_id[word.id] = word
            chosen = known[pair]
            for form in (word.word, word.reading, *forms):
                if key := input_token(form):
                    aliases[key][chosen.id] = chosen
            for romanization in (kana_romaji(word.reading), roman):
                if romanization and (key := input_token(romanization)) and key[0] == "roman":
                    for variant in roman_keys(key[1]):
                        aliases["roman", variant][chosen.id] = chosen
        self.aliases = {key: tuple(matches.values()) for key, matches in aliases.items()}
        self.buckets, self.safe_readings, self.openers, self.coverage = {}, {}, {}, {}
        self.identity_readings = defaultdict(set)
        for word in known.values():
            self.identity_readings[word.identity].add(word.reading)
        initials = sorted(set(INITIALS) | {head for _, head in buckets})
        for pos, level in enumerate(LEVELS):
            for initial in initials:
                pool = tuple(word for easier in LEVELS[:pos + 1] for word in buckets[easier, initial])
                self.buckets[level, initial] = pool
                self.safe_readings[level, initial] = frozenset(word.reading for word in pool if word.last != "ん")
            self.openers[level] = tuple(
                word for initial in initials if initial != "ん" for word in self.buckets[level, initial]
                if word.last != "ん" and self.count_next(level, word.last, {word.reading, word.identity})
            )
            counts = {initial: len(self.safe_readings[level, initial]) for initial in initials if initial != "ん"}
            self.coverage[level] = {
                "exact_entries": len(exact[level]),
                "playable_entries": sum(len(self.buckets[level, initial]) for initial in initials),
                "initial_counts": counts,
                "sparse_initials": [initial for initial, count in counts.items() if count < 3],
                "available": bool(self.openers[level]),
            }

    def resolve(self, value):
        token = input_token(value)
        if token is None:
            return ()
        keys = (token,) if token[0] == "japanese" else tuple(("roman", key) for key in roman_keys(token[1]))
        return tuple({word.id: word for key in keys for word in self.aliases.get(key, ())}.values())

    def continuations(self, level, initial, used, safe=False):
        return [word for word in self.buckets.get((level, initial), ())
                if word.reading not in used and word.identity not in used and (not safe or word.last != "ん")]

    def count_next(self, level, initial, used):
        readings = self.safe_readings.get((level, initial), frozenset())
        # Only a lexeme's alternate readings can change the precomputed count beyond the played reading.
        if any(readings.intersection(self.identity_readings.get(key, ())).difference(used) for key in used):
            return len({word.reading for word in self.continuations(level, initial, used, safe=True)})
        return len(readings) - len(readings.intersection(used))

    def choose(self, level, initial, used, difficulty, random: Random) -> Word | None:
        available = self.continuations(level, initial, used)
        if not available or difficulty == "easy":
            return random.choice(available) if available else None
        safe = [word for word in available if word.last != "ん"]
        if not safe:
            return random.choice(available)
        if difficulty == "hard":
            best = {}
            for word in safe:
                size = self.count_next(level, word.last, used | {word.reading, word.identity})
                best.setdefault(size, []).append(word)
            return random.choice(best[min(best)])
        for word in random.sample(safe, min(16, len(safe))):
            next_used = used | {word.reading, word.identity}
            replies = self.continuations(level, word.last, next_used, safe=True)
            if all(self.count_next(level, reply.last, next_used | {reply.reading, reply.identity}) for reply in replies[:16]):
                return word
        return random.choice(safe)


def build(db=None) -> Lexicon:
    def entries():
        if db is not None:
            fields = (Vocabulary.id, Vocabulary.japanese_word, Vocabulary.reading, Vocabulary.jlpt_level,
                      Vocabulary.meaning, Vocabulary.meaning_vi_status, Vocabulary.meaning_en,
                      Vocabulary.romaji, Vocabulary.source_metadata)
            result = db.execute(select(*fields).order_by(Vocabulary.id).execution_options(yield_per=1000))
            try:
                for row in result:
                    yield from vocabulary_words(row)
            finally:
                result.close()
        for row in words().values():
            candidate = _word(row["id"], row["word"], row["reading"], row["level"], row.get("meaning"))
            if candidate:
                yield candidate, (), None
    return Lexicon(entries())


_cache = WeakKeyDictionary()
_lock = Lock()


def get_lexicon(db):
    engine = db.get_bind()
    with _lock:
        cached = _cache.get(engine)
        if cached is None or cached[0] <= monotonic():
            cached = (monotonic() + TTL_SECONDS, build(db))
            _cache[engine] = cached
        return cached[1]
