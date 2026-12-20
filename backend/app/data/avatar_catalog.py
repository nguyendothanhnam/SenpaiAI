"""Server-owned catalog and stable keys for theme-aware initial colors."""

AVATAR_COLORS = ("theme", "rose", "amber", "jade", "sky", "violet")


def preset(code, vi, en, ja, group):
    return {
        "code": code,
        "names": {"vi": vi, "en": en, "ja": ja},
        "group": group,
        "asset_path": f"/avatars/{code}.webp",
        "unlock": {"kind": "free", "key": None},
    }


# A future badge or shop entry can use unlock.kind and unlock.key. Until an
# entitlement source is implemented in the API, those entries stay locked.
PRESET_AVATARS = {
    item["code"]: item for item in (
        preset("sakura", "Hoa anh đào", "Cherry blossom", "桜", "nature"),
        preset("ume", "Hoa mơ", "Plum blossom", "梅", "nature"),
        preset("bamboo", "Tre", "Bamboo", "竹", "nature"),
        preset("maple", "Lá phong", "Maple leaf", "紅葉", "nature"),
        preset("fuji", "Núi Phú Sĩ", "Mount Fuji", "富士山", "scenery"),
        preset("wave", "Sóng biển", "Ocean wave", "波", "scenery"),
        preset("moon", "Trăng lưỡi liềm", "Crescent moon", "三日月", "scenery"),
        preset("sunrise", "Bình minh", "Sunrise", "日の出", "scenery"),
        preset("fan", "Quạt giấy", "Paper fan", "扇子", "objects"),
        preset("lantern", "Đèn lồng", "Lantern", "提灯", "objects"),
        preset("origami", "Hạc giấy", "Paper crane", "折り鶴", "objects"),
        preset("daruma", "Búp bê Daruma", "Daruma doll", "だるま", "objects"),
    )
}


def is_unlocked(item):
    return item["unlock"]["kind"] == "free"
