"""Server-owned definitions for learning badges. Thresholds are lifetime totals."""

from dataclasses import dataclass

PIN_LIMIT = 3
LIFETIME_COIN_CAP = 12
TIERS = ("bronze", "silver", "gold")
RARITIES = ("common", "uncommon", "rare")


@dataclass(frozen=True)
class Badge:
    code: str
    tier: str
    rarity: str
    threshold: int
    icon: str
    coins: int = 0
    hidden: bool = False

    @property
    def name_key(self):
        return f"badges.catalog.{self.code}.name"

    @property
    def description_key(self):
        return f"badges.catalog.{self.code}.description"


def series(code, icon, thresholds, coins=(0, 0, 0), hidden_gold=False):
    return tuple(
        Badge(code, tier, rarity, threshold, icon, reward, hidden_gold and tier == "gold")
        for tier, rarity, threshold, reward in zip(TIERS, RARITIES, thresholds, coins, strict=True)
    )


CATALOG = (
    *series("streak", "Flame", (3, 7, 30), coins=(0, 2, 4)),
    *series("daily", "CalendarCheck", (3, 15, 60), coins=(0, 2, 4)),
    *series("grammar", "BookOpen", (5, 30, 100)),
    *series("kanji", "Languages", (5, 30, 100)),
    *series("writing", "PenTool", (1, 8, 25)),
    *series("listening", "Headphones", (1, 8, 15)),
    *series("flashcard", "Layers", (1, 5, 15)),
    *series("minigame", "Gamepad2", (1, 5, 15)),
    *series("placement", "ClipboardCheck", (1, 2, 3)),
    *series("library", "Library", (2, 8, 20)),
    *series("chat", "MessagesSquare", (3, 10, 30), hidden_gold=True),
)
BY_KEY = {(badge.code, badge.tier): badge for badge in CATALOG}
GROUPS = tuple(dict.fromkeys(badge.code for badge in CATALOG))
TARGETS = {group: max(badge.threshold for badge in CATALOG if badge.code == group) for group in GROUPS}
