"""Guess the Player: a daily puzzle over well-known international cricketers.

Everyone gets the same current international on a given day in India: a new player starts at midnight IST. There
are no clues: each wrong guess is scored against the answer (country, role, age, debut, matches, runs, wickets), and
the answer itself never leaves the server until the game is over.
"""
from datetime import date, datetime, time, timedelta, timezone
from functools import lru_cache
from hashlib import sha256

import pandas as pd

from . import player_stats

MAX_GUESSES = 8
# India Standard Time, UTC+5:30 all year (India has no daylight saving).
IST = timezone(timedelta(hours=5, minutes=30), "IST")


def today(now: datetime | None = None) -> date:
    """The puzzle day: today's date in India."""
    return (now or datetime.now(timezone.utc)).astimezone(IST).date()


def seconds_until_next_puzzle(now: datetime | None = None) -> int:
    """Seconds until midnight IST, when the next player starts."""
    now = (now or datetime.now(timezone.utc)).astimezone(IST)
    return max(1, int((datetime.combine(now.date() + timedelta(days=1), time(), IST) - now).total_seconds()))


def _role(runs: int, wickets: int, matches: int) -> str:
    if wickets >= max(40, matches * 0.6) and runs >= matches * 15:
        return "All-rounder"
    if wickets >= max(40, matches * 0.6):
        return "Bowler"
    return "Batter"


@lru_cache(maxsize=1)
def _profiles() -> dict[str, dict]:
    """Career summary for every player in the ball-by-ball data, keyed by canonical name."""
    bat, bowl = player_stats._fresh_batting(), player_stats._fresh_bowling()
    players: dict[str, dict] = {}

    def entry_for(row) -> dict:
        return players.setdefault(row.player, {"player": row.player, "full_name": row.full_name, "country": row.country,
                                               "image_url": row.image_url, "formats": {}, "runs": 0, "wickets": 0, "first": None})

    for row in bat.itertuples(index=False):
        entry = entry_for(row)
        entry["formats"][row.format] = max(entry["formats"].get(row.format, 0), int(row.matches))
        entry["runs"] += int(row.runs)
        first = int(row.first_year)
        entry["first"] = first if entry["first"] is None else min(entry["first"], first)
    for row in bowl.itertuples(index=False):
        entry = entry_for(row)
        entry["formats"][row.format] = max(entry["formats"].get(row.format, 0), int(row.matches))
        entry["wickets"] += int(row.wickets)
    bios = player_stats.player_bios()
    for key, entry in players.items():
        bio = bios.get(key, {})
        entry["matches"] = sum(entry["formats"].values())
        # The bio role comes from real keeping records, so keepers like Jos Buttler are not reported as batters.
        entry["role"] = bio.get("role") or _role(entry["runs"], entry["wickets"], entry["matches"])
        entry["name"] = player_stats.display_name(key)
        entry["dob"] = date.fromisoformat(bio["dob"]) if bio.get("dob") else None
    return players


def age_on(entry: dict, day: date) -> int | None:
    born = entry.get("dob")
    if not born:
        return None
    return day.year - born.year - ((day.month, day.day) < (born.month, born.day))


@lru_cache(maxsize=1)
def _pool() -> list[dict]:
    """Recognisable current players: still playing internationals, long careers, a photo and a notable aggregate."""
    pool = [entry for entry in _profiles().values()
            if not pd.isna(entry["image_url"]) and isinstance(entry["country"], str) and entry["first"] is not None
            and entry["matches"] >= 80 and (entry["runs"] >= 3000 or entry["wickets"] >= 120)
            and player_stats.is_active(entry["player"])]
    return sorted(pool, key=lambda item: item["player"])


def _compare(value, target) -> str:
    if value is None or target is None:
        return "unknown"
    return "same" if value == target else ("higher" if target > value else "lower")


def feedback(guess: dict, answer: dict, day: date | None = None) -> dict:
    """How a wrong guess relates to the answer. Directions say where the answer lies ("higher" = the
    answer's number is bigger), so the guessed player's own numbers are the only values shown."""
    day = day or today()
    guess_age, answer_age = age_on(guess, day), age_on(answer, day)
    return {
        "country": {"value": guess["country"], "match": guess["country"] == answer["country"]},
        "role": {"value": guess["role"], "match": guess["role"] == answer["role"]},
        "age": {"value": guess_age, "direction": _compare(guess_age, answer_age)},
        "debut": {"value": guess["first"], "direction": _compare(guess["first"], answer["first"])},
        "matches": {"value": guess["matches"], "direction": _compare(guess["matches"], answer["matches"])},
        "runs": {"value": guess["runs"], "direction": _compare(guess["runs"], answer["runs"])},
        "wickets": {"value": guess["wickets"], "direction": _compare(guess["wickets"], answer["wickets"])},
    }


def puzzle_for(day: date) -> dict:
    pool = _pool()
    entry = pool[int(sha256(f"ballsense-guess-{day.isoformat()}".encode()).hexdigest(), 16) % len(pool)]
    return {"entry": entry, "number": (day - date(2026, 1, 1)).days + 1}


def public_puzzle(day: date) -> dict:
    puzzle = puzzle_for(day)
    return {"day": day.isoformat(), "number": puzzle["number"], "max_guesses": MAX_GUESSES,
            "pool_size": len(_pool())}


def check_guess(day: date, guess: str, attempt: int) -> dict:
    """Result of guess number `attempt` (1-based). Reveals the answer on a win or the final miss."""
    entry = puzzle_for(day)["entry"]
    canonical = player_stats.canonical_player(guess)
    correct = canonical == entry["player"]
    guessed = _profiles().get(canonical)
    result = {"correct": correct, "attempt": attempt, "finished": correct or attempt >= MAX_GUESSES,
              "guess": {"player": canonical, "name": player_stats.display_name(canonical),
                        "image_url": None if guessed is None or pd.isna(guessed["image_url"]) else guessed["image_url"]},
              "feedback": None if correct or guessed is None else feedback(guessed, entry, day)}
    if result["finished"]:
        result["answer"] = {"player": entry["name"], "full_name": entry["full_name"], "short_name": entry["player"],
                            "country": entry["country"], "role": entry["role"], "image_url": entry["image_url"],
                            "age": age_on(entry, day), "matches": entry["matches"], "runs": entry["runs"],
                            "wickets": entry["wickets"], "debut": entry["first"]}
    return result
