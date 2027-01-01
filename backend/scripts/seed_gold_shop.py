"""Run from backend: python scripts/seed_gold_shop.py. Never replaces existing rows."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.core.database import engine
from app.services.gold_shop import seed


if __name__ == "__main__":
    with engine.begin() as conn:
        count = seed(conn)
    print(f"Gold shop: {count} new items")
