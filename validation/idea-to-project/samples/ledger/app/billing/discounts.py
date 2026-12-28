"""Discount codes, read from discounts.json in the project root."""
import json
from datetime import date
from pathlib import Path

CODES = Path(__file__).resolve().parents[2] / "discounts.json"


def percent_off(code):
    """Percent for a code that exists and has not expired. Any other code is a ValueError."""
    codes = json.loads(CODES.read_text()) if CODES.exists() else {}
    entry = codes.get(code) if isinstance(code, str) else None
    if entry is None or date.fromisoformat(entry["expires"]) < date.today():
        raise ValueError("invalid discount code")
    return entry["percent"]
