"""Server-owned companion catalog and absolute effect limits."""

from dataclasses import dataclass
from typing import Literal

from . import pet_config as care
from .config import settings

Slot = Literal["hat", "shirt", "glasses", "charm", "timer"]
MAX_CONSUMABLE_STOCK = 20
DAILY_ORDERS = 5
MAX_EQUIPPED_EXP_PERCENT = 10
MAX_MINIGAME_GOLD = 2
MAX_MINIGAME_SECONDS = 3
TIMED_PRACTICE_SECONDS = 60
TIMED_PRACTICE_GAMES = frozenset({"falling"})


@dataclass(frozen=True)
class Effects:
    satiety: int = 0
    happiness: int = 0
    next_study_exp: int = 0
    pet_exp_percent: int = 0
    minigame_gold: int = 0
    minigame_seconds: int = 0


@dataclass(frozen=True)
class Item:
    name_vi: str
    name_ja: str
    kind: Literal["food", "outfit", "buff"]
    price: int
    min_level: int = 1
    min_study_days: int = 0
    slot: Slot | None = None
    effects: Effects = Effects()
    flag: str | None = None

    @property
    def enabled(self) -> bool:
        return self.flag is None or getattr(settings, self.flag)

    @property
    def max_stock(self) -> int:
        return 1 if self.kind == "outfit" else MAX_CONSUMABLE_STOCK


PET_CATALOG = {
    "rice_porridge": Item("Cháo gạo", "おかゆ", "food", care.FOOD_PRICE,
                         effects=Effects(satiety=care.FOOD_SATIETY, happiness=care.FOOD_HAPPINESS)),
    "pumpkin_bites": Item("Bánh bí đỏ", "かぼちゃのおやつ", "food", 26, min_level=3,
                          effects=Effects(satiety=38, happiness=8, next_study_exp=3)),
    "ribbon_hat": Item("Mũ nơ", "リボン帽子", "outfit", 100, min_level=3, slot="hat"),
    "study_vest": Item("Áo gile học tập", "勉強ベスト", "outfit", 220, min_level=5, min_study_days=7, slot="shirt"),
    "round_glasses": Item("Kính tròn", "丸眼鏡", "outfit", 360, min_level=7, min_study_days=14, slot="glasses"),
    "lucky_charm": Item("Bùa may mắn nhỏ", "小さなお守り", "buff", 30, min_level=4, slot="charm",
                        effects=Effects(minigame_gold=2), flag="pet_gold_charm_enabled"),
    "time_ticket": Item("Vé thêm giờ", "延長券", "buff", 24, min_level=4, slot="timer",
                        effects=Effects(minigame_seconds=3), flag="pet_time_ticket_enabled"),
}
