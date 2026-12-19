"""Independent 60-day scenario model. Reads source defaults, never imports the app."""

import argparse
import ast
from dataclasses import dataclass, field
from pathlib import Path
from statistics import fmean


DAYS = 60
APP = Path(__file__).resolve().parents[1] / "app"
XP = {"daily": 18, "grammar": 8, "listening": 8, "flashcard": 6, "kanji": 6, "minigame": 3}
BASE_XP_CAP = 40
BONUS_XP_CAP = 6
MAX_LEVEL = 30


def read_constants(path, names, class_name=None):
    """Read literal assignments and Pydantic Field(default=...) without executing them."""
    body = ast.parse(path.read_text(encoding="utf-8")).body
    if class_name:
        body = next(node.body for node in body if isinstance(node, ast.ClassDef) and node.name == class_name)
    values = {}
    for node in body:
        if isinstance(node, ast.Assign):
            targets = node.targets
        elif isinstance(node, ast.AnnAssign):
            targets = [node.target]
        else:
            continue
        for target in targets:
            if isinstance(target, ast.Name) and target.id in names:
                value = node.value
                if isinstance(value, ast.Call) and isinstance(value.func, ast.Name) and value.func.id == "Field":
                    value = next(keyword.value for keyword in value.keywords if keyword.arg == "default")
                values[target.id] = ast.literal_eval(value)
    if missing := set(names) - values.keys():
        raise ValueError(f"{path}: missing source defaults {sorted(missing)}")
    return values


class CurrentRewards:
    def __init__(self, daily_cap_override=None):
        self.daily = read_constants(APP / "core/rewards_config.py", (
            "DAILY_BASE_POINTS", "POINTS_PER_CORRECT", "PERFECT_BONUS",
            "STREAK_BONUS_PER_DAY", "STREAK_BONUS_CAP_DAYS", "STREAK_MILESTONE_BONUSES",
            "DAILY_ITEM_COUNT", "SHOP_CATALOG",
        ))
        self.mini = read_constants(APP / "services/minigame_rewards.py", (
            "BASE", "PER_CORRECT", "COUNTED_CORRECT", "PERFECT",
        ))
        settings = read_constants(APP / "core/config.py", ("minigame_daily_coin_cap", "app_timezone"), "Settings")
        self.daily_cap = settings["minigame_daily_coin_cap"] if daily_cap_override is None else daily_cap_override
        self.timezone = settings["app_timezone"]
        self.theme_price = next(item["price"] for item in self.daily["SHOP_CATALOG"]["themes"] if item["id"] == "sakura")

    @property
    def round_cap(self):
        return self.mini["BASE"] + self.mini["PER_CORRECT"] * self.mini["COUNTED_CORRECT"] + self.mini["PERFECT"]

    def daily_gold(self, correct, gradable, streak):
        d = self.daily
        if not 0 <= correct <= gradable <= d["DAILY_ITEM_COUNT"]:
            raise ValueError("Invalid daily completion")
        return (
            d["DAILY_BASE_POINTS"] + correct * d["POINTS_PER_CORRECT"]
            + (d["PERFECT_BONUS"] if gradable > 0 and correct == gradable else 0)
            + min(streak, d["STREAK_BONUS_CAP_DAYS"]) * d["STREAK_BONUS_PER_DAY"]
            + d["STREAK_MILESTONE_BONUSES"].get(streak, 0)
        )

    def round_gold(self, correct, mistakes, already_earned, charm=False):
        m = self.mini
        if correct == 0:
            return 0, False
        raw = (
            m["BASE"] + m["PER_CORRECT"] * min(correct, m["COUNTED_CORRECT"])
            + (m["PERFECT"] if correct >= m["COUNTED_CORRECT"] and mistakes == 0 else 0)
        )
        remaining = max(0, self.daily_cap - already_earned)
        normal = min(raw, remaining)
        boosted = min(raw + (2 if charm else 0), self.round_cap, remaining)
        return boosted, boosted > normal


@dataclass(frozen=True)
class Item:
    id: str
    price: int
    level: int
    study_days: int = 0


PORRIDGE = Item("rice_porridge", 12, 1)
PUMPKIN = Item("pumpkin_bites", 26, 3)
HAT = Item("ribbon_hat", 100, 3)
CHARM = Item("lucky_charm", 30, 4)
TIMER = Item("time_ticket", 24, 4)
VEST = Item("study_vest", 220, 5, 7)
GLASSES = Item("round_glasses", 360, 7, 14)
SHOPPING_ORDER = (HAT, CHARM, TIMER, VEST, GLASSES)
CATALOG = (PORRIDGE, PUMPKIN, *SHOPPING_ORDER)
TRACKS = ("grammar", "listening", "flashcard", "kanji")


@dataclass(frozen=True)
class Learner:
    name: str
    cycle: int
    days: tuple[int, ...]
    daily_every: int
    correct: int
    rounds: tuple[tuple[int, int], ...]
    tracks: int

    def active(self, day):
        return (day - 1) % self.cycle + 1 in self.days


PROFILES = (
    Learner("Chăm chỉ", 7, (1, 2, 3, 4, 5, 6, 7), 1, 7, ((5, 0), (4, 1)), 3),
    Learner("Vừa phải", 7, (1, 2, 4, 6), 2, 6, ((3, 1),), 2),
    Learner("Thỉnh thoảng", 14, (1, 5), 2, 4, ((2, 1),), 1),
)


def xp_threshold(level):
    preceding = level - 1
    return 30 * preceding + 10 * preceding**2


def pet_level(exp):
    return next(level for level in range(MAX_LEVEL, 0, -1) if xp_threshold(level) <= exp)


def decay(fullness, happiness, snapshot_day, last_visit, day):
    elapsed = max(0, min(day, last_visit + 7) - snapshot_day)
    return max(20, fullness - 8 * elapsed), max(25, happiness - 5 * elapsed)


@dataclass
class Outcome:
    wallet: int = 0
    daily_gold: int = 0
    mini_gold: int = 0
    spent: dict[str, int] = field(default_factory=dict)
    first_purchase: dict[str, int] = field(default_factory=dict)
    first_affordable: dict[str, int] = field(default_factory=dict)
    exp: int = 0
    study_days: int = 0
    streak: int = 0
    longest_streak: int = 0
    last_daily: int = 0
    fullness_samples: list[int] = field(default_factory=list)
    happiness_samples: list[int] = field(default_factory=list)
    sleep_days: int = 0
    mini_capped_days: int = 0
    charm_extra: int = 0
    timer_rounds: int = 0

    def can_buy(self, item, reserve=0):
        return self.wallet >= item.price + reserve and pet_level(self.exp) >= item.level and self.study_days >= item.study_days

    def buy(self, item, day):
        if not self.can_buy(item):
            raise ValueError(f"Unfunded or locked purchase: {item.id}")
        self.wallet -= item.price
        self.spent[item.id] = self.spent.get(item.id, 0) + item.price
        self.first_purchase.setdefault(item.id, day)

    def record_affordable(self, items, day):
        for item in items:
            if item.id not in self.first_affordable and self.can_buy(item):
                self.first_affordable[item.id] = day


def simulate(learner, rewards, porridge_price=PORRIDGE.price, theme_first=False, study_happiness=5):
    result = Outcome()
    theme = Item("theme_sakura", rewards.theme_price, 1)
    porridge = Item(PORRIDGE.id, porridge_price, PORRIDGE.level)
    items = (porridge, PUMPKIN, *SHOPPING_ORDER, theme)
    fullness, happiness = 65, 65
    last_visit = snapshot_day = 1
    charm_pending = timer_pending = False
    for day in range(1, DAYS + 1):
        fullness, happiness = decay(fullness, happiness, snapshot_day, last_visit, day)
        snapshot_day = day
        if not learner.active(day):
            result.sleep_days += day - last_visit >= 7
            result.fullness_samples.append(fullness)
            result.happiness_samples.append(happiness)
            continue

        last_visit = day
        result.study_days += 1
        visit = result.study_days
        result.record_affordable(items, day)
        # One free care increment on the first qualifying activity of a study day.
        fullness, happiness = min(100, fullness + 12), min(100, happiness + study_happiness)
        if theme_first and theme.id not in result.first_purchase and result.can_buy(theme):
            result.buy(theme, day)
        saving_for_theme = theme_first and theme.id not in result.first_purchase
        pumpkin_bonus = 0
        # These are purchase heuristics for this scenario, not additional game rules.
        if not saving_for_theme and fullness < 72 and visit % 5 == 0 and result.can_buy(PUMPKIN, reserve=36):
            result.buy(PUMPKIN, day)
            fullness, happiness = min(100, fullness + 38), min(100, happiness + 8)
            pumpkin_bonus = 3
        elif not saving_for_theme and fullness < 62 and result.can_buy(porridge, reserve=24):
            result.buy(porridge, day)
            fullness, happiness = min(100, fullness + 24), min(100, happiness + 4)

        base_xp = 0
        if (visit - 1) % learner.daily_every == 0:
            result.streak = result.streak + 1 if result.last_daily == day - 1 else 1
            result.last_daily = day
            result.longest_streak = max(result.longest_streak, result.streak)
            # Scenario uses one self-recall item in each daily task.
            gradable = rewards.daily["DAILY_ITEM_COUNT"] - 1
            correct = gradable if learner.cycle == 7 and visit % 4 == 0 else min(learner.correct, gradable)
            daily_gold = rewards.daily_gold(correct, gradable, result.streak)
            result.daily_gold += daily_gold
            result.wallet += daily_gold
            base_xp += XP["daily"]
        base_xp += sum(XP[TRACKS[(visit - 1 + offset) % len(TRACKS)]] for offset in range(learner.tracks))

        rounds = ((5, 0),) * 7 if learner.tracks == 3 and day % 7 == 0 else learner.rounds
        earned_today = 0
        if timer_pending and rounds:
            # Hypothetical timed practice round. The extra time changes no input scores.
            result.timer_rounds += 1
            timer_pending = False
        for index, (correct, mistakes) in enumerate(rounds):
            normal, _ = rewards.round_gold(correct, mistakes, earned_today)
            earned, used = rewards.round_gold(correct, mistakes, earned_today, charm_pending)
            if used:
                charm_pending = False
                result.charm_extra += earned - normal
            earned_today += earned
            if index < 2 and correct > 0:
                base_xp += XP["minigame"]
        result.mini_gold += earned_today
        result.wallet += earned_today
        result.mini_capped_days += rewards.daily_cap > 0 and earned_today == rewards.daily_cap

        base_xp = min(BASE_XP_CAP, base_xp)
        well_fed = base_xp // 10 if fullness >= 70 and happiness >= 60 else 0
        bonus = min(BONUS_XP_CAP, well_fed + pumpkin_bonus)
        result.exp = min(xp_threshold(MAX_LEVEL), result.exp + base_xp + bonus)
        result.record_affordable(items, day)

        if theme_first and theme.id not in result.first_purchase and result.can_buy(theme):
            result.buy(theme, day)
        if not theme_first or theme.id in result.first_purchase:
            for item in SHOPPING_ORDER:
                if item.id in result.first_purchase:
                    continue
                if result.can_buy(item, reserve=36):
                    result.buy(item, day)
                    charm_pending |= item == CHARM
                    timer_pending |= item == TIMER
                else:
                    break
        result.fullness_samples.append(fullness)
        result.happiness_samples.append(happiness)
    return result


def print_results(title, results):
    print(f"\n### {title}\n")
    print("| Kiểu người học | Ngày học | Chuỗi nhiệm vụ dài nhất | Vàng hằng ngày | Vàng minigame | Tổng kiếm | Tiêu | Ví cuối | Độ no TB | Hạnh phúc TB | Ngày ngủ | Cấp (EXP) | Ngày chạm trần minigame |")
    print("|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|")
    for learner, r in results:
        print(f"| {learner} | {r.study_days} | {r.longest_streak} | {r.daily_gold} | {r.mini_gold} | "
              f"{r.daily_gold + r.mini_gold} | {sum(r.spent.values())} | {r.wallet} | "
              f"{fmean(r.fullness_samples):.1f} | {fmean(r.happiness_samples):.1f} | "
              f"{r.sleep_days} | {pet_level(r.exp)} ({r.exp}) | {r.mini_capped_days} |")
    print("\n| Món (ngày mua / ngày đầu đủ điều kiện và Vàng) | " + " | ".join(name for name, _ in results) + " |")
    print("|---|" + "---:|" * len(results))
    for item in (*CATALOG, Item("theme_sakura", 0, 1)):
        dates = [f"{r.first_purchase.get(item.id, '—')} / {r.first_affordable.get(item.id, '—')}" for _, r in results]
        print(f"| {item.id} | " + " | ".join(dates) + " |")
    for name, r in results:
        food = sum(r.spent.get(item.id, 0) for item in (PORRIDGE, PUMPKIN))
        print(f"- {name} · tiền ăn {food}, Vàng tăng thêm nhờ bùa {r.charm_extra}, ván dùng vé {r.timer_rounds}.")


def self_check(rewards, runs):
    assert xp_threshold(1) == 0 and xp_threshold(5) == 280 and pet_level(279) == 4
    assert decay(65, 65, 1, 1, 30) == (20, 30)
    assert decay(50, 38, 1, 1, 30) == (20, 25)
    assert decay(30, 29, 8, 1, 30) == (30, 29)
    assert rewards.round_gold(0, 1, 0, True) == (0, False)
    assert rewards.round_gold(rewards.mini["COUNTED_CORRECT"], 0, 0, True) == (min(rewards.round_cap, rewards.daily_cap), False)
    assert rewards.round_gold(3, 1, rewards.daily_cap, True) == (0, False)
    if rewards.daily_cap >= 12 and rewards.round_cap >= 12:
        assert rewards.round_gold(3, 1, rewards.daily_cap - 12, True) == (12, True)
    for _, result in runs:
        assert len(result.fullness_samples) == DAYS and len(result.happiness_samples) == DAYS
        assert all(20 <= value <= 100 for value in result.fullness_samples)
        assert all(25 <= value <= 100 for value in result.happiness_samples)
        assert result.wallet >= 0 and result.wallet + sum(result.spent.values()) == result.daily_gold + result.mini_gold
        assert result.mini_gold <= result.study_days * rewards.daily_cap
        assert result.exp <= min(xp_threshold(MAX_LEVEL), result.study_days * (BASE_XP_CAP + BONUS_XP_CAP))
        assert all(1 <= day <= DAYS for day in result.first_purchase.values())
        assert all(result.first_affordable.get(item, DAYS + 1) <= day for item, day in result.first_purchase.items())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--minigame-daily-cap", type=int, help="Optional explicit deployment or sensitivity override (0–10000).")
    args = parser.parse_args()
    if args.minigame_daily_cap is not None and not 0 <= args.minigame_daily_cap <= 10000:
        parser.error("--minigame-daily-cap must be between 0 and 10000")
    rewards = CurrentRewards(args.minigame_daily_cap)
    baseline = [(learner.name, simulate(learner, rewards)) for learner in PROFILES]
    cheaper = [(learner.name, simulate(learner, rewards, porridge_price=8)) for learner in PROFILES]
    happier = [(learner.name, simulate(learner, rewards, study_happiness=9)) for learner in PROFILES]
    theme_first = [(learner.name, simulate(learner, rewards, theme_first=True)) for learner in PROFILES]
    self_check(rewards, baseline + cheaper + happier + theme_first)
    print(f"{DAYS} ngày · ví đầu = 0 · {rewards.timezone} · trần {rewards.round_cap}/ván, {rewards.daily_cap}/ngày.")
    print(f"Ví dụ hằng ngày 7/9 đúng, chuỗi 1/7/30: {', '.join(str(rewards.daily_gold(7, 9, n)) for n in (1, 7, 30))} Vàng.")
    print_results("Kịch bản cơ sở", baseline)
    print_results("Độ nhạy · Cháo 8 Vàng", cheaper)
    print_results("Độ nhạy · Chăm sóc khi học tăng 9 hạnh phúc", happier)
    print_results(f"Chi phí cơ hội · ưu tiên giao diện Sakura {rewards.theme_price} Vàng", theme_first)
    print("\nPASS · kiểm tra sàn/trần, ngưỡng cấp, giới hạn buff và phương trình số dư.")


if __name__ == "__main__":
    main()
