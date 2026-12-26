"""Guess the Player: one mystery men's international from a Test nation each day.

Each guess is scored against the day's player on six clues: country, role, batting hand, bowling, age and clubs.
Green (hit) is a match; amber (near) is close: a role that shares a skill, the same kind of bowling (pace or spin), or
at least one club in common. Age is a hit only when equal, otherwise an arrow points towards the answer.

Everyone gets the same player on a given day in India (a new one at midnight IST). The answer never leaves the server
until the game is over, and the server replays the whole list of guesses on every request, so a game can't be cut
short: the answer is revealed only after a correct guess or eight different wrong ones.

Players come from data/guess_players.json, built by `python -m src.build_guess_players`.
"""
import json
from datetime import date, datetime, time, timedelta, timezone
from functools import lru_cache
from hashlib import sha256
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "data" / "guess_players.json"
MAX_GUESSES = 8
FIRST_PUZZLE = date(2026, 1, 1)
# India Standard Time, UTC+5:30 all year (India has no daylight saving).
IST = timezone(timedelta(hours=5, minutes=30), "IST")
# Roles that share a skill: an all-rounder beside a batter or a bowler, a wicketkeeper beside a batter.
NEAR_ROLES = {frozenset({"All-rounder", "Batter"}), frozenset({"All-rounder", "Bowler"}), frozenset({"Wicketkeeper", "Batter"})}


class GuessError(ValueError):
    """A request that can't be scored (unknown player, repeated guess, too many guesses...)."""


def today(now: datetime | None = None) -> date:
    """The puzzle day: today's date in India."""
    return (now or datetime.now(timezone.utc)).astimezone(IST).date()


def seconds_until_next_puzzle(now: datetime | None = None) -> int:
    """Seconds until midnight IST, when the next player starts."""
    now = (now or datetime.now(timezone.utc)).astimezone(IST)
    return max(1, int((datetime.combine(now.date() + timedelta(days=1), time(), IST) - now).total_seconds()))


@lru_cache(maxsize=1)
def _players() -> dict[str, dict]:
    return {player["id"]: player for player in json.loads(DATA.read_text(encoding="utf-8"))["players"]}


@lru_cache(maxsize=1)
def _order() -> list[str]:
    """Possible answers in a fixed shuffled order; day N takes the Nth, so nobody repeats until all have had a turn."""
    pool = [pid for pid, player in _players().items() if player["pool"]]
    return sorted(pool, key=lambda pid: sha256(f"ballsense-guess-{pid}".encode()).hexdigest())


def puzzle_number(day: date) -> int:
    return (day - FIRST_PUZZLE).days + 1


def answer_for(day: date) -> dict:
    order = _order()
    return _players()[order[(puzzle_number(day) - 1) % len(order)]]


def public_puzzle(day: date) -> dict:
    return {"day": day.isoformat(), "number": puzzle_number(day), "max_guesses": MAX_GUESSES}


@lru_cache(maxsize=1)
def guessable_players() -> list[dict]:
    """Everyone who can be guessed, for the search box: name, country and birth year only (no clues, no answers)."""
    return [{"id": player["id"], "name": player["name"], "country": player["country"], "born": int(player["born"][:4])}
            for player in _players().values()]


def age_on(born: str, day: date) -> int:
    birth = date.fromisoformat(born)
    return day.year - birth.year - ((day.month, day.day) < (birth.month, birth.day))


def tiles(guess: dict, answer: dict, day: date) -> list[dict]:
    """The six clue tiles for one guess, each marked hit, near or miss against the answer."""
    same = lambda key: "hit" if guess[key] == answer[key] else "miss"
    role = same("role")
    if role == "miss" and frozenset({guess["role"], answer["role"]}) in NEAR_ROLES:
        role = "near"
    bowls, note = same("bowls"), None
    if bowls == "miss" and guess["kind"] and guess["kind"] == answer["kind"]:
        bowls, note = "near", f"Both {guess['kind']}"
    guess_age, answer_age = age_on(guess["born"], day), age_on(answer["born"], day)
    shared = [club for club in guess["clubs"] if club in answer["clubs"]]
    clubs = "hit" if set(guess["clubs"]) == set(answer["clubs"]) else "near" if shared else "miss"
    return [
        {"clue": "country", "label": "Country", "value": guess["country"], "state": same("country")},
        {"clue": "role", "label": "Role", "value": guess["role"], "state": role},
        {"clue": "bats", "label": "Bats", "value": guess["bats"], "state": same("bats")},
        {"clue": "bowls", "label": "Bowls", "value": guess["bowls"] or "Doesn't bowl", "state": bowls, "note": note},
        {"clue": "age", "label": "Age", "value": guess_age, "state": "hit" if guess_age == answer_age else "miss",
         "arrow": None if guess_age == answer_age else "up" if answer_age > guess_age else "down"},
        {"clue": "clubs", "label": "Clubs", "value": guess["clubs"], "shared": shared, "state": clubs},
    ]


def _card(player: dict) -> dict:
    return {"id": player["id"], "name": player["name"], "country": player["country"], "photo": player.get("photo")}


def check_guesses(day: date, guesses: list[str]) -> dict:
    """Score the latest of a game's guesses (all of them, in order, are sent each time and checked).

    Reveals the answer only on a correct guess or after MAX_GUESSES different players."""
    players = _players()
    if not 1 <= len(guesses) <= MAX_GUESSES:
        raise GuessError(f"A game has 1 to {MAX_GUESSES} guesses.")
    if len(set(guesses)) != len(guesses):
        raise GuessError("You've already tried that player.")
    if any(pid not in players for pid in guesses):
        raise GuessError("Pick a player from the list.")
    answer = answer_for(day)
    if answer["id"] in guesses[:-1]:
        raise GuessError("This game is already over.")
    guess = players[guesses[-1]]
    correct = guess["id"] == answer["id"]
    result = {"attempt": len(guesses), "correct": correct, "finished": correct or len(guesses) == MAX_GUESSES,
              "guess": _card(guess), "tiles": tiles(guess, answer, day)}
    if result["finished"]:
        result["answer"] = {**_card(answer), "role": answer["role"], "born": answer["born"], "age": age_on(answer["born"], day)}
    return result
