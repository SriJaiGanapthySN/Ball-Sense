"""Player-level lookup and comparison helpers.

Stats come from two sources, merged per player+format:
  - the static leaderboard CSVs (data_loader.py) — top-N all-time career lists,
    scraped once and never updated.
  - dataset/ball_by_ball_data.csv aggregated via ballbyball_stats.py — covers
    2003-2024 internationals and stays "fresh" for players still active.
For each player+format we keep whichever source shows the larger career total
(more runs / more wickets), since a smaller number always means that source is
missing data (either the static snapshot is stale, or the ball-by-ball window
misses a career that started before 2003).
"""
from functools import lru_cache
import json
from pathlib import Path
import re
from typing import Optional
import unicodedata

import pandas as pd

from . import ballbyball_stats
from .data_loader import load_all

_BATTING_TABLES = {"ODI": "odi_batting", "Test": "test_batting", "T20I": "t20_batting"}
_BOWLING_TABLES = {"ODI": "odi_bowling", "Test": "test_bowling", "T20I": "t20_bowling"}


@lru_cache(maxsize=1)
def _source_tables() -> dict[str, pd.DataFrame]:
    return load_all()


@lru_cache(maxsize=1)
def _source_batting() -> pd.DataFrame:
    return ballbyball_stats.load_batting()


@lru_cache(maxsize=1)
def _source_bowling() -> pd.DataFrame:
    return ballbyball_stats.load_bowling()


def _identity_parts(label: str) -> tuple[str, set[str]]:
    match = re.fullmatch(r"(.+?)\s+\(([^()]*)\)", label.strip())
    if not match:
        return label.strip(), set()
    tags = {tag.replace(".", "").strip().upper() for tag in match.group(2).split("/")}
    return match.group(1).strip(), tags - {"ASIA", "AFR", "ICC", "WORLD"}


def _build_aliases(names: set[str], preferred: set[str]) -> dict[str, str]:
    by_name: dict[str, list[tuple[str, set[str]]]] = {}
    for label in sorted(names):
        short, countries = _identity_parts(label)
        by_name.setdefault(short, []).append((label, countries))
    aliases = {}
    for short, entries in by_name.items():
        while entries:
            label, countries = entries.pop(0)
            members = [label]
            changed = True
            while changed:
                changed = False
                for candidate, tags in entries[:]:
                    if countries & tags:
                        members.append(candidate)
                        countries |= tags
                        entries.remove((candidate, tags))
                        changed = True
            preferred_tags = {
                next(iter(tags)) for member in members if member in preferred
                if len(tags := _identity_parts(member)[1]) == 1
            }
            display_tags = preferred_tags if len(preferred_tags) == 1 else countries
            canonical = f"{short} ({'/'.join(sorted(display_tags))})" if display_tags else label
            aliases.update({member: canonical for member in members})
    return aliases


@lru_cache(maxsize=1)
def _player_aliases() -> dict[str, str]:
    preferred = set(_source_batting()["player"]) | set(_source_bowling()["player"])
    names = set(preferred)
    for table_name in list(_BATTING_TABLES.values()) + list(_BOWLING_TABLES.values()):
        names.update(_source_tables()[table_name]["Player"])
    return _build_aliases(names, preferred)


def canonical_player(player: str) -> str:
    return _player_aliases().get(player.strip(), player.strip())


def _canonical_rows(frame: pd.DataFrame, column: str, metric: str) -> pd.DataFrame:
    result = frame.copy()
    result[column] = result[column].map(canonical_player)
    result = result.assign(_total=result[metric].map(_num)).sort_values("_total", ascending=False)
    identity = [column, "format"] if "format" in result else [column]
    return result.drop_duplicates(identity).drop(columns="_total")


@lru_cache(maxsize=1)
def _tables() -> dict[str, pd.DataFrame]:
    return {
        name: _canonical_rows(frame, "Player", "Runs" if name in _BATTING_TABLES.values() else "Wkts")
        if "Player" in frame else frame
        for name, frame in _source_tables().items()
    }


@lru_cache(maxsize=1)
def _fresh_batting() -> pd.DataFrame:
    return _canonical_rows(_source_batting(), "player", "runs")


@lru_cache(maxsize=1)
def _fresh_bowling() -> pd.DataFrame:
    return _canonical_rows(_source_bowling(), "player", "wickets")


@lru_cache(maxsize=1)
def _all_players() -> list[str]:
    names: set[str] = set()
    tables = _tables()
    for table_name in list(_BATTING_TABLES.values()) + list(_BOWLING_TABLES.values()):
        names.update(tables[table_name]["Player"].tolist())
    names.update(_fresh_batting()["player"].tolist())
    names.update(_fresh_bowling()["player"].tolist())
    return sorted(names)


@lru_cache(maxsize=1)
def _prominence_scores() -> dict[str, float]:
    """A rough "how well-known is this player" score (runs, or wickets weighted up since
    they're numerically smaller) used to rank search results — without it, obscure associate
    players alphabetically ahead of e.g. "SPD Smith" push real stars past the result limit."""
    scores: dict[str, float] = {}

    def _bump(player, value):
        if value is None:
            return
        if value > scores.get(player, 0):
            scores[player] = value

    tables = _tables()
    for table in _BATTING_TABLES.values():
        for player, runs in zip(tables[table]["Player"], tables[table]["Runs"]):
            _bump(player, _num(runs) or 0)
    for table in _BOWLING_TABLES.values():
        for player, wkts in zip(tables[table]["Player"], tables[table]["Wkts"]):
            _bump(player, (_num(wkts) or 0) * 20)
    for player, runs in zip(_fresh_batting()["player"], _fresh_batting()["runs"]):
        _bump(player, float(runs))
    for player, wkts in zip(_fresh_bowling()["player"], _fresh_bowling()["wickets"]):
        _bump(player, float(wkts) * 20)
    return scores


def search_players(query: str, limit: int = 15, active_only: bool = False) -> list[str]:
    """Search by name only, ranked by prominence (see _prominence_scores): scorecard names and everyday names
    ("jos" finds JC Buttler), ignoring case and accents. Country tags are not searched, so "eng" or "india"
    doesn't list a whole team. `active_only` keeps current internationals only."""
    q = _search_text(query)
    players = _all_players()
    if active_only:
        players = [p for p in players if is_active(p)]
    if q:
        names = _search_names()
        players = [p for p in players if q in (names.get(p) or _search_text(short_name(p)))]
    scores = _prominence_scores()
    players = sorted(players, key=lambda p: (-scores.get(p, 0), p))
    return players[:limit]


def _search_text(text: str) -> str:
    """Lower-case ASCII words: "Morné" -> "morne", "O'Rourke" -> "orourke", "Imam-ul-Haq" -> "imam ul haq"."""
    text = unicodedata.normalize("NFKD", str(text)).encode("ascii", "ignore").decode().lower()
    return " ".join(re.sub(r"[^a-z0-9]", " ", re.sub(r"['.]", "", text)).split())


@lru_cache(maxsize=1)
def _search_names() -> dict[str, str]:
    """Player key -> every name they go by (scorecard spellings and the everyday name), "|"-joined so a query
    never matches across two names."""
    names: dict[str, set[str]] = {}
    for alias, canonical in _player_aliases().items():
        names.setdefault(canonical, set()).add(_search_text(short_name(alias)))
    for key, bio in player_bios().items():
        if bio.get("name"):
            names.setdefault(canonical_player(key), set()).add(_search_text(bio["name"]))
    return {key: "|".join(sorted(values)) for key, values in names.items()}


# "Active" means an international in the latest season the data covers, worked out from the data so it never goes stale.
# The Dream XI data (last_intl in the bios) runs to the current season; players outside it (associate nations) fall back
# to the ball-by-ball stats, which end a season or two earlier, so they count if they played in its last two seasons.


@lru_cache(maxsize=1)
def _stats_last_year() -> dict[str, int]:
    frame = _fresh_batting()
    return {player: int(year) for player, year in frame.groupby("player")["last_year"].max().items()}


@lru_cache(maxsize=1)
def _active_since() -> tuple[int, int]:
    latest_intl = max((bio.get("last_intl", 0) for bio in player_bios().values()), default=0)
    latest_stats = max(_stats_last_year().values(), default=0)
    return latest_intl, latest_stats - 1


def is_active(player: str) -> bool:
    bio = player_bios().get(player) or {}
    intl_since, stats_since = _active_since()
    if bio.get("last_intl"):
        return bio["last_intl"] >= intl_since
    return _stats_last_year().get(player, 0) >= stats_since


BIOS_PATH = Path(__file__).resolve().parent.parent / "data" / "player_bios.json"
# Trailing "(ENG)" country tags and "(2)" namesake numbers on player keys.
_TAGS_RE = re.compile(r"(\s*\([^)]*\))+\s*$")


def short_name(player: str) -> str:
    """The scorecard name without its tags: "Kamran Khan (2) (UAE)" -> "Kamran Khan"."""
    return _TAGS_RE.sub("", str(player)).strip()


def fold_name(text: str) -> str:
    """Letters only, lower-case, accents dropped, so "Morné", "morne" and "de Kock"/"dekock" compare equal."""
    return re.sub(r"[^a-z]", "", unicodedata.normalize("NFKD", str(text)).encode("ascii", "ignore").decode().lower())


@lru_cache(maxsize=1)
def player_bios() -> dict[str, dict]:
    """Everyday name, date of birth and role per player key (built by src/build_player_bios.py)."""
    try:
        return json.loads(BIOS_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def display_name(player: str) -> str:
    """"Jos Buttler" for "JC Buttler (ENG)"; falls back to the short name without its tags ("Kamran Khan (2) (UAE)" -> "Kamran Khan")."""
    bio = player_bios().get(player) or player_bios().get(canonical_player(player)) or {}
    return bio.get("name") or short_name(player)


_NUMERIC_JUNK_RE = re.compile(r"[^0-9.\-]")


def _num(value, kind=float):
    """Robust numeric coercion: the leaderboard CSVs occasionally have scraping artifacts
    like "111*" (Mat) or "768+" (4s) mixed into otherwise-numeric columns; strip anything
    that isn't a digit/dot/minus instead of crashing the whole request over one bad row."""
    if pd.isna(value):
        return None
    if isinstance(value, str):
        value = _NUMERIC_JUNK_RE.sub("", value)
        if value in ("", "-", "."):
            return None
    try:
        return kind(value)
    except (ValueError, TypeError):
        return None


def _batting_stats(table_name: str, player: str) -> Optional[dict]:
    df = _tables()[table_name]
    row = df[df["Player"] == player]
    if row.empty:
        return None
    r = row.iloc[0]
    return {
        "matches": _num(r.get("Mat"), int),
        "innings": _num(r.get("Inns"), int),
        "runs": _num(r.get("Runs"), int),
        "highest_score": str(r["HS"]) if "HS" in r and pd.notna(r["HS"]) else None,
        "average": _num(r.get("Ave")),
        "strike_rate": _num(r.get("SR")),
        "hundreds": _num(r.get("100"), int),
        "fifties": _num(r.get("50"), int),
        "source": "leaderboard",
    }


def _bowling_stats(table_name: str, player: str) -> Optional[dict]:
    df = _tables()[table_name]
    row = df[df["Player"] == player]
    if row.empty:
        return None
    r = row.iloc[0]
    return {
        "matches": _num(r.get("Mat"), int),
        "innings": _num(r.get("Inns"), int),
        "wickets": _num(r.get("Wkts"), int),
        "best_bowling": str(r["BBI"]) if "BBI" in r and pd.notna(r["BBI"]) else None,
        "average": _num(r.get("Ave")),
        "economy": _num(r.get("Econ")),
        "strike_rate": _num(r.get("SR")),
        "source": "leaderboard",
    }


def _fresh_batting_stats(fmt: str, player: str) -> Optional[dict]:
    row = _fresh_batting()
    row = row[(row["player"] == player) & (row["format"] == fmt)]
    if row.empty:
        return None
    r = row.iloc[0]
    return {
        "matches": int(r["matches"]),
        "innings": int(r["innings"]),
        "runs": int(r["runs"]),
        "highest_score": str(int(r["highest_score"])),
        "average": _num(r.get("average")),
        "strike_rate": _num(r.get("strike_rate")),
        "hundreds": int(r["hundreds"]),
        "fifties": int(r["fifties"]),
        "source": "ball_by_ball_2003_2024",
    }


def _fresh_bowling_stats(fmt: str, player: str) -> Optional[dict]:
    row = _fresh_bowling()
    row = row[(row["player"] == player) & (row["format"] == fmt)]
    if row.empty:
        return None
    r = row.iloc[0]
    return {
        "matches": int(r["matches"]),
        "innings": None,
        "wickets": int(r["wickets"]),
        "best_bowling": None,
        "average": _num(r.get("average")),
        "economy": _num(r.get("economy")),
        "strike_rate": _num(r.get("strike_rate")),
        "source": "ball_by_ball_2003_2024",
    }


def _better(static: Optional[dict], fresh: Optional[dict], metric: str) -> Optional[dict]:
    """Picks whichever of static/fresh has the larger `metric` (runs or wickets) — a
    smaller total always means that source is missing part of the player's career."""
    if fresh is None:
        return static
    if static is None:
        return fresh
    return fresh if fresh[metric] >= static[metric] else static


def _player_image(player: str) -> Optional[str]:
    for df in (_fresh_batting(), _fresh_bowling()):
        row = df[df["player"] == player]
        if not row.empty and pd.notna(row.iloc[0]["image_url"]):
            return str(row.iloc[0]["image_url"])
    return None


def _name_key(name: str) -> str:
    return re.sub(r"[^a-z]", "", re.sub(r"\s*\([^)]*\)\s*$", "", str(name)).lower())


@lru_cache(maxsize=1)
def _image_index() -> dict[str, dict[str, str]]:
    """name key -> {country: image_url}, from both the short ("SS Iyer") and full player names."""
    index: dict[str, dict[str, str]] = {}
    for df in (_fresh_batting(), _fresh_bowling()):
        rows = df[df["image_url"].notna()]
        for player, full_name, country, url in zip(rows["player"], rows["full_name"], rows["country"], rows["image_url"]):
            for name in (player, full_name):
                if isinstance(name, str) and name.strip():
                    index.setdefault(_name_key(name), {}).setdefault(str(country).lower(), str(url))
    return index


def find_player_image(names: list[str], team: Optional[str] = None) -> Optional[str]:
    """Photo for a player known only by name(s), e.g. from the live feed. Returns None when the
    name is unknown or ambiguous (namesakes from different countries) rather than guessing."""
    index = _image_index()
    for name in names:
        by_country = index.get(_name_key(name)) if name else None
        if not by_country:
            continue
        if team and team.lower() in by_country:
            return by_country[team.lower()]
        if len(set(by_country.values())) == 1:
            return next(iter(by_country.values()))
    return None


def get_player_profile(player: str) -> Optional[dict]:
    """Returns {"player": ..., "image_url": ..., "batting": {fmt: {...}}, "bowling": {fmt: {...}}} or None if unknown."""
    player = canonical_player(player)
    batting = {}
    for fmt, table in _BATTING_TABLES.items():
        merged = _better(_batting_stats(table, player), _fresh_batting_stats(fmt, player), "runs")
        if merged:
            batting[fmt] = merged
    bowling = {}
    for fmt, table in _BOWLING_TABLES.items():
        merged = _better(_bowling_stats(table, player), _fresh_bowling_stats(fmt, player), "wickets")
        if merged:
            bowling[fmt] = merged
    if not batting and not bowling:
        return None
    return {"player": player, "name": display_name(player), "image_url": _player_image(player), "batting": batting, "bowling": bowling}
