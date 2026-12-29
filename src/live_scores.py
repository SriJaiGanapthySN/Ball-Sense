"""Live cricket scores from ESPN's public cricket API (the feed behind ESPNcricinfo).

International fixtures, IPL, BBL and SA20 are retained from the multi-competition score panel.
Responses are normalised into the app's match shape and cached briefly so many users share
one upstream request.
"""
import html
import json
import os
import re
import time
from collections import OrderedDict
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from threading import Lock

import requests

BASE_URL = "https://site.api.espn.com/apis/site/v2/sports/cricket"
SOURCE = "ESPNcricinfo"
FEED_TTL = 60
DETAIL_TTL = 60
LIVE_REFRESH_SECONDS = 3
_LIVE_DETAIL_TTL = 1
_BALL_REFRESH_SECONDS = 1.5
_RECENT_BALLS = 60
_ERROR_TTL = 15
_TIMEOUT = 12
# Match ids come from public URLs, so the cache is an LRU to keep memory bounded.
_MAX_CACHE_KEYS = 256

# Optional corporate root CA bundle (PEM) for networks that intercept TLS.
_CA_BUNDLE = os.getenv("LIVE_SCORES_CA_BUNDLE") or True

_session = requests.Session()
_session.headers.update({"User-Agent": "Ballsense/1.0 (+https://github.com/SriJaiGanapthySN/Ball-Sense)", "Accept": "application/json"})

_cache: "OrderedDict[tuple, tuple[float, object]]" = OrderedDict()
_stale: "OrderedDict[tuple, object]" = OrderedDict()
_locks: "OrderedDict[tuple, Lock]" = OrderedDict()
_locks_guard = Lock()


class LiveScoresError(RuntimeError):
    def __init__(self, message: str, status_code: int = 502):
        super().__init__(message)
        self.status_code = status_code


class _Failure(tuple):
    """A cached (message, status_code) failure; stored instead of the exception so its
    traceback frames are not kept alive."""


def _lock_for(key: tuple) -> Lock:
    with _locks_guard:
        lock = _locks.setdefault(key, Lock())
        _locks.move_to_end(key)
        return lock


def _store(table: OrderedDict, key: tuple, value) -> None:
    with _locks_guard:
        table[key] = value
        table.move_to_end(key)
        while len(table) > _MAX_CACHE_KEYS:
            oldest, _ = table.popitem(last=False)
            if table is _cache:
                _stale.pop(oldest, None)
                _locks.pop(oldest, None)


def _cached(key: tuple, ttl: float | Callable[[dict], float], fetch):
    """Per-key TTL cache. Concurrent callers share one fetch; failures are cached briefly and
    fall back to the last good value when one exists."""
    with _lock_for(key):
        cached = _cache.get(key)
        if cached and cached[0] > time.monotonic():
            if isinstance(cached[1], _Failure):
                raise LiveScoresError(*cached[1])
            return cached[1]
        try:
            value = fetch()
        except LiveScoresError as exc:
            if key in _stale:
                _store(_cache, key, (time.monotonic() + _ERROR_TTL, _stale[key]))
                return _stale[key]
            _store(_cache, key, (time.monotonic() + _ERROR_TTL, _Failure((str(exc), exc.status_code))))
            raise
        lifetime = ttl(value) if callable(ttl) else ttl
        _store(_cache, key, (time.monotonic() + lifetime, value))
        _store(_stale, key, value)
        return value


def clear_cache() -> None:
    with _locks_guard:
        _cache.clear()
        _stale.clear()
        _locks.clear()


def _get(path: str, params: dict | None = None) -> dict:
    try:
        resp = _session.get(f"{BASE_URL}/{path}", params=params, timeout=_TIMEOUT, verify=_CA_BUNDLE)
    except requests.exceptions.SSLError as exc:
        raise LiveScoresError(
            "TLS certificate verification failed. On a corporate network that intercepts TLS, "
            "set LIVE_SCORES_CA_BUNDLE=<path-to-root-ca.pem> in your .env file."
        ) from exc
    except requests.exceptions.RequestException as exc:
        raise LiveScoresError("The live score feed is temporarily unreachable. Please try again shortly.") from exc
    if resp.status_code == 404:
        raise LiveScoresError("Match not found.", 404)
    if resp.status_code == 429:
        raise LiveScoresError("The live score feed is busy. Please try again shortly.", 429)
    if not resp.ok:
        raise LiveScoresError("The live score feed returned an error. Please try again shortly.")
    try:
        payload = resp.json()
    except ValueError as exc:
        raise LiveScoresError("The live score feed returned an invalid response.") from exc
    if not isinstance(payload, dict):
        raise LiveScoresError("The live score feed returned an invalid response.")
    return payload


# ------------------------------------------------------------------------ normalisation

def match_type(cricket_class: dict | None) -> str | None:
    """Maps ESPN's match class to 't20' / 'odi' / 'test' (or a lowercase label for others)."""
    cricket_class = cricket_class or {}
    # "Other OD" / "Other match" are non-standard lengths (e.g. 10-over street leagues) despite eventType ODI.
    if str(cricket_class.get("generalClassCard") or "").lower().startswith("other"):
        return "other"
    text = " ".join(str(cricket_class.get(key) or "") for key in ("eventType", "generalClassCard", "name")).lower()
    if "t20" in text or "twenty20" in text:
        return "t20"
    if "odi" in text or "one-day" in text or "list a" in text:
        return "odi"
    if "test" in text or "first-class" in text:
        return "test"
    label = cricket_class.get("generalClassCard") or cricket_class.get("eventType")
    return str(label).lower() if label else None


def _number(value, kind=float):
    try:
        number = kind(value)
    except (TypeError, ValueError):
        return None
    return number


_SCORE_PART = re.compile(r"(\d+)(?:/(\d+))?(?:\s*d)?(?:\s*\((\d+(?:\.\d)?)\s*ov)?", re.I)


def _innings_from_score_text(team: str, text: str) -> list[dict]:
    innings = []
    for part in str(text or "").split("&"):
        found = _SCORE_PART.search(part)
        if found:
            runs, wickets, overs = found.groups()
            innings.append({"r": int(runs), "w": int(wickets) if wickets else 10, "o": _number(overs), "team": team})
    return innings


def _innings(competitors: list[dict]) -> list[dict]:
    rows = []
    for competitor in competitors:
        team = (competitor.get("team") or {}).get("displayName") or ""
        for line in competitor.get("linescores") or []:
            batted = line.get("isBatting")
            if batted is False or (batted is None and not line.get("runs") and not line.get("overs")):
                continue
            rows.append({"team": team, "period": _number(line.get("period"), int) or 0, "r": _number(line.get("runs"), int),
                         "w": _number(line.get("wickets"), int), "o": _number(line.get("overs")),
                         "target": _number(line.get("target"), int) or None})
    if not rows:
        # Some feeds only carry a display string such as "245 & 120/3 (31 ov)".
        for order, competitor in enumerate(competitors):
            team = (competitor.get("team") or {}).get("displayName") or ""
            for index, entry in enumerate(_innings_from_score_text(team, competitor.get("score"))):
                rows.append({**entry, "period": index * 2 + order + 1, "target": None})
    rows.sort(key=lambda row: row["period"])
    counts: dict[str, int] = {}
    result = []
    for row in rows:
        counts[row["team"]] = counts.get(row["team"], 0) + 1
        entry = {"inning": f"{row['team']} Inning {counts[row['team']]}", "r": row["r"], "w": row["w"], "o": row["o"]}
        if row.get("target"):
            entry["target"] = row["target"]
        result.append(entry)
    return result


def _iso(value) -> str | None:
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return (parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)).isoformat()


_NOT_STARTED = re.compile(r"\bstarts?\b|\bscheduled\b|yet to begin|\bdelayed\b|\bpostponed\b", re.I)
# Status descriptions that only repeat the match state; others ("Stumps", "Lunch", "Innings break") describe the moment.
_PLAIN_STATUS = {"Scheduled", "In Progress", "Live", "Result", "Final"}


def _team_color(team: dict) -> str | None:
    value = str(team.get("color") or "").lstrip("#")
    return f"#{value.lower()}" if re.fullmatch(r"[0-9a-fA-F]{6}", value) else None


def normalize_match(event: dict, league: dict | None = None) -> dict:
    """Converts an ESPN event (scoreboard or summary header) into the app's match shape."""
    league = league or {}
    competition = (event.get("competitions") or [{}])[0]
    competitors = sorted(competition.get("competitors") or [], key=lambda item: _number(item.get("order"), int) or 0)
    status = competition.get("status") or event.get("status") or {}
    state = (status.get("type") or {}).get("state")
    summary = status.get("summary") or (status.get("type") or {}).get("detail") or ""
    moment = (status.get("type") or {}).get("description")
    session = ", ".join(part for part in (None if moment in _PLAIN_STATUS else moment, status.get("session")) if part) or None
    innings = _innings(competitors)
    ended = state == "post"
    started = ended or (state == "in" and (bool(innings) or not _NOT_STARTED.search(summary)))
    venue = competition.get("venue") or {}
    cricket_class = competition.get("class") or {}
    teams = [(item.get("team") or {}).get("displayName") or "" for item in competitors]
    return {
        "id": str(event.get("id") or competition.get("id") or ""),
        "league_id": str(event.get("leagueId") or league.get("id") or ""),
        "series": league.get("name") or league.get("abbreviation"),
        "name": event.get("name") or " v ".join(teams) or "Unknown match",
        "description": competition.get("description") or event.get("description"),
        "status": summary,
        "session": session,
        "state": "finished" if ended else "live" if started else "upcoming",
        "teams": teams,
        "team_info": [
            {
                "name": (item.get("team") or {}).get("displayName"),
                "abbreviation": (item.get("team") or {}).get("abbreviation"),
                "logo": (item.get("team") or {}).get("logo") or None,
                "color": _team_color(item.get("team") or {}),
                "home": item.get("homeAway") == "home",
                "winner": str(item.get("winner")).lower() == "true",
                "score": item.get("score") or None,
            }
            for item in competitors
        ],
        "venue": venue.get("fullName"),
        "date": (event.get("date") or competition.get("date") or "")[:10] or None,
        "start_time": _iso(competition.get("startDate") or competition.get("date") or event.get("date")),
        "match_started": started,
        "match_ended": ended,
        "match_type": match_type(cricket_class),
        "format_label": cricket_class.get("generalClassCard"),
        "international": str(cricket_class.get("internationalClassId") or "0") != "0",
        "score": innings,
        "toss_winner": None,
        "toss_choice": None,
    }


def _toss(notes: list[dict]) -> tuple[str | None, str | None]:
    for note in notes or []:
        if note.get("type") == "toss":
            found = re.match(r"\s*(.+?)\s*,\s*elected to (bat|field|bowl)", note.get("text") or "", re.I)
            if found:
                return found.group(1), found.group(2).lower()
    return None, None


# ------------------------------------------------------------------------ public API

DAYS_BACK = 7
DAYS_AHEAD = 14
_FAR_DAY_TTL = 900
_LEAGUES = json.loads((Path(__file__).resolve().parents[1] / "data" / "leagues.json").read_text(encoding="utf-8"))
_SERIES_NAMES = {name.casefold(): league["label"] for key, league in _LEAGUES.items() for name in (key, league["label"])}


def _series_name(league: dict) -> str | None:
    # Match the whole name, not a substring of another competition such as Women's Big Bash League.
    name = (league.get("name") or league.get("abbreviation") or "").strip().casefold()
    name = re.sub(r"^(?:tata|kfc|betway)\s+|\s+\d{4}(?:[/-]\d{2,4})?$", "", name)
    return _SERIES_NAMES.get(name)


def _scorepanel(date: str | None) -> list[dict]:
    """One scorepanel page (ESPN's current window, or a single YYYYMMDD day) as normalised matches."""
    payload = _get("scorepanel", {"dates": date} if date else None)
    groups = payload.get("scores")
    if not isinstance(groups, list):
        raise LiveScoresError("The live score feed returned an invalid match list.")
    matches = []
    for group in groups:
        league = (group.get("leagues") or [{}])[0]
        series = _series_name(league)
        if series:
            league = {**league, "name": series}
        for event in group.get("events") or []:
            if isinstance(event, dict):
                match = normalize_match(event, league)
                if series or match["international"]:
                    matches.append(match)
    return matches


def _day_matches(offset: int, today) -> list[dict]:
    date = (today + timedelta(days=offset)).strftime("%Y%m%d")
    # Days around today change by the minute; older results and later fixtures rarely do.
    ttl = FEED_TTL if abs(offset) <= 1 else _FAR_DAY_TTL
    return _cached(("day", date), ttl, lambda: _scorepanel(date))


def get_current_matches_feed(*, current_only: bool = False) -> dict:
    """Selected leagues across the fixture window, or just the current panel while it loads.

    ESPN only accepts one date per request, so days are fetched in parallel and merged. The freshest
    copy of a match wins: the current panel first, then today, yesterday, tomorrow and outward."""
    def _fetch():
        today = datetime.now(timezone.utc).date()
        def current():
            return _cached(("day", "current"), _LIVE_DETAIL_TTL, lambda: _scorepanel(None))

        pages, errors = [], []
        if current_only:
            pages.append(current())
        else:
            offsets = sorted(range(-DAYS_BACK, DAYS_AHEAD + 1), key=lambda offset: (abs(offset), -offset))
            with ThreadPoolExecutor(max_workers=8) as pool:
                futures = [pool.submit(current), *(pool.submit(_day_matches, offset, today) for offset in offsets)]
                for future in futures:
                    try:
                        pages.append(future.result())
                    except LiveScoresError as exc:
                        errors.append(exc)
            if not pages:
                raise errors[0]
        matches, seen = [], set()
        for page in pages:
            for match in page:
                if match["id"] and match["id"] not in seen:
                    seen.add(match["id"])
                    matches.append(match)
        live = any(match["state"] == "live" for match in matches)
        feed = {"matches": matches, "fetched_at": datetime.now(timezone.utc).isoformat(), "source": SOURCE,
                "refresh_after_seconds": LIVE_REFRESH_SECONDS if live else FEED_TTL, "partial": bool(errors)}
        if current_only:
            feed["current_only"] = True
        else:
            feed["window"] = {"from": (today - timedelta(days=DAYS_BACK)).isoformat(), "to": (today + timedelta(days=DAYS_AHEAD)).isoformat()}
        return feed

    return _fetch() if current_only else _cached(("feed",), lambda feed: feed["refresh_after_seconds"], _fetch)


def _batting_row(row: dict) -> dict:
    runs, balls = _number(row.get("runs"), int), _number(row.get("ballsFaced"), int)
    dismissal = row.get("dismissal") or ("did not bat" if runs is None and balls is None else "not out")
    return {"player": row.get("playerName"), "dismissal": dismissal, "runs": runs, "balls": balls,
            "fours": _number(row.get("fours"), int), "sixes": _number(row.get("sixes"), int)}


def _bowling_row(row: dict) -> dict:
    return {"player": row.get("playerName"), "overs": _number(row.get("overs")), "maidens": _number(row.get("maidens"), int),
            "runs": _number(row.get("conceded"), int), "wickets": _number(row.get("wickets"), int),
            "economy": _number(row.get("economyRate")), "extras": row.get("nbw") or None}


def _flat_stats(statistics: dict | None) -> dict:
    return {stat.get("name"): stat.get("value", stat.get("displayValue"))
            for category in (statistics or {}).get("categories") or [] for stat in category.get("stats") or []}


def _headshot(athlete: dict) -> str | None:
    href = (athlete.get("headshot") or {}).get("href")
    return None if not href or "default-player-logo" in href else href


def _overs_text(value) -> str | None:
    number = _number(value)
    return None if number is None else (f"{number:g}" if number != int(number) else str(int(number)))


def _extras_text(stats: dict) -> str | None:
    parts = [(label, _number(stats.get(key), int)) for key, label in (("byes", "b"), ("legbyes", "lb"), ("wides", "w"), ("noballs", "nb"), ("penalties", "pen"))]
    total = _number(stats.get("extras"), int)
    if total is None:
        return None
    detail = ", ".join(f"{label} {count}" for label, count in parts if count)
    return f"{total} ({detail})" if detail else str(total)


def _team_innings(payload: dict) -> dict[tuple[str, int], dict]:
    """Team totals, extras and fall of wickets keyed by (team, innings period)."""
    lines = {}
    for competitor in (payload.get("header") or {}).get("competitions", [{}])[0].get("competitors") or []:
        team = (competitor.get("team") or {}).get("displayName")
        for line in competitor.get("linescores") or []:
            if line.get("isBatting") is False:
                continue
            stats = _flat_stats(line.get("statistics"))
            runs, wickets, overs = _number(line.get("runs"), int), _number(line.get("wickets"), int), _overs_text(line.get("overs"))
            total = None if runs is None else f"{runs}{'' if wickets == 10 else f'/{wickets}'}" + (f" ({overs} ov)" if overs else "")
            lines[(team, _number(line.get("period"), int))] = {
                "total": total, "extras": _extras_text(stats), "run_rate": _number(stats.get("runRate")),
                "target": _number(line.get("target"), int) or None,
                "fall_of_wickets": [{"wicket": _number(fow.get("wicketNumber"), int), "runs": _number(fow.get("runs"), int),
                                     "over": _number(fow.get("wicketOver")), "player": (fow.get("athlete") or {}).get("displayName")}
                                    for fow in line.get("fow") or [] if fow.get("fowType", "out") == "out"],
            }
    return lines


def _roster_scorecard(payload: dict) -> tuple[list[dict], dict[str, dict]]:
    """Full scorecard for every innings, rebuilt from per-player roster statistics."""
    innings: dict[int, dict] = {}
    players: dict[str, dict] = {}
    for side in payload.get("rosters") or []:
        team = (side.get("team") or {}).get("displayName")
        for player in side.get("roster") or []:
            athlete = player.get("athlete") or {}
            name = athlete.get("displayName") or athlete.get("battingName")
            label = f"{name} (c)" if player.get("captain") else name
            players[str(athlete.get("id"))] = {"name": name, "team": team}
            for period_entry in player.get("linescores") or []:
                period = _number(period_entry.get("period"), int)
                for entry in period_entry.get("linescores") or []:
                    stats = _flat_stats(entry.get("statistics"))
                    card = innings.setdefault(period, {"innings": period, "batting_team": None, "bowling_team": None, "batting": [],
                                                       "did_not_bat": [], "bowling": [], "partnerships": []})
                    if "batted" in stats:
                        card["batting_team"] = team
                        if not _number(stats.get("batted"), int):
                            card["did_not_bat"].append(label)
                            continue
                        batting = (entry.get("statistics") or {}).get("batting") or entry.get("batting") or {}
                        out = batting.get("outDetails") or {}
                        runs, balls = _number(stats.get("runs"), int), _number(stats.get("ballsFaced"), int)
                        dismissal = html.unescape(out.get("shortText") or "") or stats.get("retiredDescription") or ("not out" if not _number(stats.get("outs"), int) else "out")
                        card["batting"].append({"player": label, "dismissal": dismissal, "runs": runs, "balls": balls,
                                                "fours": _number(stats.get("fours"), int), "sixes": _number(stats.get("sixes"), int),
                                                "strike_rate": _number(stats.get("strikeRate")), "order": _number(stats.get("battingPosition"), int) or 99,
                                                "player_id": str(athlete.get("id"))})
                    elif "bowled" in stats:
                        card["bowling_team"] = team
                        if not (_number(stats.get("bowled"), int) or _number(stats.get("balls"), int)):
                            continue
                        extras = ", ".join(f"{count}{label}" for key, label in (("noballs", "nb"), ("wides", "w"))
                                           if (count := _number(stats.get(key), int)))
                        card["bowling"].append({"player": label, "overs": _number(stats.get("overs")), "maidens": _number(stats.get("maidens"), int),
                                                "runs": _number(stats.get("conceded"), int), "wickets": _number(stats.get("wickets"), int),
                                                "economy": _number(stats.get("economyRate")), "dots": _number(stats.get("dots"), int),
                                                "extras": f"({extras})" if extras else None,
                                                "order": _number(stats.get("bowlingPosition"), int) or 99, "player_id": str(athlete.get("id"))})
    totals = _team_innings(payload)
    result = []
    for period in sorted(card for card in innings if card is not None):
        card = innings[period]
        if not card["batting"] and not card["bowling"]:
            continue
        card["batting"].sort(key=lambda row: row["order"])
        card["bowling"].sort(key=lambda row: row["order"])
        card.update(totals.get((card["batting_team"], period)) or {"total": None, "extras": None, "run_rate": None, "target": None, "fall_of_wickets": []})
        result.append(card)
    return result, players


def _awards(payload: dict, scorecard: list[dict], players: dict) -> list[dict]:
    """Player of the match / series with that player's figures in this match."""
    status = ((payload.get("header") or {}).get("competitions") or [{}])[0].get("status") or {}
    awards = []
    for featured in status.get("featuredAthletes") or []:
        athlete = featured.get("athlete") or {}
        player_id = str(athlete.get("id") or featured.get("playerId") or "")
        figures = []
        for card in scorecard:
            for row in card["batting"]:
                if row["player_id"] == player_id and row["runs"] is not None:
                    figures.append(f"{row['runs']}{'*' if row['dismissal'] == 'not out' else ''} ({row['balls']})")
            for row in card["bowling"]:
                if row["player_id"] == player_id and row["wickets"] is not None:
                    figures.append(f"{row['wickets']}/{row['runs']} ({_overs_text(row['overs'])} ov)")
        aliases = [name for name in (athlete.get("displayName"), athlete.get("fullName"), athlete.get("battingName"), athlete.get("name")) if name]
        awards.append({"award": featured.get("displayName") or "Player of the match", "player": athlete.get("displayName"),
                       "team": (featured.get("team") or {}).get("name") or players.get(player_id, {}).get("team"),
                       "headshot": _headshot(athlete), "figures": figures, "aliases": list(dict.fromkeys(aliases))})
    return awards


_WIKI_API = "https://en.wikipedia.org/w/api.php"
_WIKI_TTL = 24 * 3600


def wikipedia_image(name: str) -> str | None:
    """Freely licensed Wikimedia photo for a cricketer, or None. Only accepted when the matched
    article title contains the player's surname, so a different person's face is never shown."""
    surname = re.sub(r"[^a-z]", "", (name or "").split()[-1].lower()) if (name or "").split() else ""
    if len(surname) < 2:
        return None

    def _fetch():
        try:
            resp = _session.get(_WIKI_API, timeout=_TIMEOUT, verify=_CA_BUNDLE, params={
                "action": "query", "format": "json", "generator": "search", "gsrsearch": f"{name} cricketer",
                "gsrlimit": 1, "prop": "pageimages", "piprop": "thumbnail", "pithumbsize": 240})
            pages = ((resp.json() if resp.ok else {}).get("query") or {}).get("pages") or {}
        except (requests.exceptions.RequestException, ValueError) as exc:
            raise LiveScoresError("Wikipedia is unreachable.") from exc
        for page in pages.values():
            if surname in re.sub(r"[^a-z]", "", re.sub(r"\(.*\)", "", page.get("title", "")).lower()):
                return (page.get("thumbnail") or {}).get("source")
        return None

    try:
        return _cached(("wiki", name.lower()), _WIKI_TTL, _fetch)
    except LiveScoresError:
        return None


def _matchcard_scorecard(payload: dict) -> list[dict]:
    """Fallback: ESPN's pre-built card, which only covers the latest innings."""
    innings: dict[str, dict] = {}
    for card in payload.get("matchcards") or []:
        number = str(card.get("inningsNumber") or "")
        entry = innings.setdefault(number, {"innings": _number(number, int), "batting_team": None, "bowling_team": None, "total": None,
                                            "extras": None, "run_rate": None, "target": None, "batting": [], "did_not_bat": [],
                                            "bowling": [], "partnerships": [], "fall_of_wickets": []})
        rows = card.get("playerDetails") or []
        if card.get("headline") == "Batting":
            total = " ".join(str(part) for part in (card.get("runs"), card.get("total")) if part not in (None, ""))
            batting = [_batting_row(row) for row in rows]
            entry.update(batting_team=card.get("teamName"), total=total or None, extras=card.get("extras"),
                         batting=[row for row in batting if row["dismissal"] != "did not bat"],
                         did_not_bat=[row["player"] for row in batting if row["dismissal"] == "did not bat"])
        elif card.get("headline") == "Bowling":
            entry.update(bowling_team=card.get("teamName"), bowling=[_bowling_row(row) for row in rows])
    return sorted(innings.values(), key=lambda entry: entry["innings"] or 0)


def _partnerships(payload: dict) -> dict[int, list[dict]]:
    found = {}
    for card in payload.get("matchcards") or []:
        if card.get("headline") == "Partnerships":
            found[_number(card.get("inningsNumber"), int)] = [
                {"wicket": row.get("partnershipWicketName"), "runs": _number(row.get("partnershipRuns"), int),
                 "overs": _number(row.get("partnershipOvers")), "batters": [row.get("player1Name"), row.get("player2Name")]}
                for row in card.get("playerDetails") or []]
    return found


def _clean_comm_text(raw: str | None) -> str:
    if not raw:
        return ""
    text = re.sub(r"<[^>]+>", " ", str(raw))
    return " ".join(html.unescape(text).split())


def _over_details(item: dict, snapshot=False) -> dict:
    details = {}
    highlights = []
    complete = snapshot or item['over'].get('complete')
    for key, role in (('batsman', 'striker'), ('otherBatsman', 'non_striker'), ('bowler', 'bowler'), ('otherBowler', 'previous_bowler')):
        player = item.get(key) or {}
        athlete = player.get('athlete') or {}
        name = athlete.get('displayName') or athlete.get('name')
        if not name:
            continue
        if role in ('bowler', 'previous_bowler'):
            wickets = _number(player.get('wickets'), int)
            dismissal = item.get('dismissal') or {}
            if role == 'bowler' and wickets in (3, 5, 10) and dismissal.get('dismissal') and dismissal.get('bowled'):
                highlights.append(f'{name}: {wickets} wickets')
            if complete:
                details[role] = {'name': name, 'overs': player.get('overs'), 'maidens': player.get('maidens'),
                                 'runs': player.get('conceded'), 'wickets': wickets}
        else:
            total = _number(player.get('totalRuns'), int)
            if complete:
                details[role] = {'name': name, 'runs': total, 'balls': player.get('faced')}
                details[role].update({stat: player[stat] for stat in ('fours', 'sixes') if stat in player})
            if role == 'striker' and total is not None:
                mark = total // 50 * 50
                if mark and total - (_number(player.get('runs'), int) or 0) < mark:
                    highlights.append(f'{name}: {mark} runs')
    for field in ('preText', 'text', 'postText'):
        text = _clean_comm_text(item.get(field))
        for sentence in re.split(r'(?<=[.!?])\s+', text):
            if re.search(r'\b(records?|fastest|highest|first[ -]ever|career[ -]best|personal best|hat[ -]trick)\b', sentence, re.I):
                highlights.append(sentence)
    if highlights:
        details['highlights'] = highlights
    return details


def _normalize_ball(item: dict) -> dict | None:
    over = item.get("over") or {}
    if over.get("overs") is None:
        return None
    play_type = ((item.get("playType") or {}).get("description") or "").lower()
    runs = _number(item.get("scoreValue"), int)
    if runs is None:
        runs = 0
    is_wicket = bool((item.get("dismissal") or {}).get("dismissal")) or "out" in play_type or "wicket" in play_type
    is_wide = bool(over.get("wide"))
    is_noball = bool(over.get("noBall"))
    innings = item.get("innings") or {}
    total = _number(innings.get("runs"), int)
    wickets = _number(innings.get("wickets"), int)
    home, away = item.get("homeScore"), item.get("awayScore")
    # The non-batting team's score on a play is often the literal string "0".
    score = home if home not in (None, "", 0, "0") else away or home
    if total is not None and wickets is not None:
        score = f"{total}/{wickets}"
    batter = item.get('batsman') or {}
    bowler = item.get('bowler') or {}
    dismissal = item.get('dismissal') or {}
    return {
        'sequence': _number(item.get('sequence'), int),
        'timestamp': item.get('bbbTimestamp') or None,
        'team': (item.get('team') or {}).get('displayName') or (item.get('team') or {}).get('name'),
        'batter': (batter.get('athlete') or {}).get('displayName'),
        'partner': ((item.get('otherBatsman') or {}).get('athlete') or {}).get('displayName'),
        'bowling': (bowler.get('athlete') or {}).get('displayName'),
        'bat_runs': _number(batter.get('runs'), int),
        'credited': bool(dismissal.get('dismissal') and dismissal.get('bowled')),
        'total': total, 'wickets': wickets, 'legal': innings.get('balls'),
        'limit': innings.get('ballLimit'), 'target': innings.get('target'),
        'remaining': innings.get('remainingBalls'), 'required': innings.get('remainingRuns'),
        'before': _clean_comm_text(item.get('preText')),
        'after': _clean_comm_text(item.get('postText')),
        "id": str(item.get("id") or f"{item.get('period')}-{over.get('overs')}"),
        "over": over.get("overs"),
        "over_number": over.get("number"),
        "ball": over.get("ball"),
        "period": item.get("period"),
        "period_text": item.get("periodText") or "",
        "title": html.unescape(item.get("shortText") or ""),
        "text": _clean_comm_text(item.get("text")),
        "runs": runs,
        "is_wicket": is_wicket,
        "is_four": play_type == "four" or (runs == 4 and not is_wide and not is_noball),
        "is_six": play_type == "six" or (runs == 6 and not is_wide and not is_noball),
        "is_wide": is_wide,
        "is_noball": is_noball,
        "home_score": home,
        "away_score": away,
        "batting_score": score,
        "complete": bool(over.get("complete")),
        "over_runs": over.get("runs"),
        **_over_details(item),
    }


def _play_by_play(league_id: str, event_id: str, page_hint: int) -> tuple[list[dict], int, dict]:
    """The feed is oldest first. Recheck its moving last page, not the whole match."""
    def load(page):
        payload = _get(f"{league_id}/playbyplay", {"event": event_id, "page": page, "limit": _RECENT_BALLS})
        return payload.get("commentary") or {}

    def deliveries(page):
        for item in reversed(page.get("items") or []):
            ball = _normalize_ball(item)
            if ball is not None:
                yield ball, item

    first = load(page_hint)
    last_page = _number(first.get("pageCount"), int) or 1
    latest = list(deliveries(first if page_hint == last_page else load(last_page)))
    balls = [ball for ball, _ in latest]
    if last_page > 1 and len(balls) < _RECENT_BALLS:
        # A full previous page doesn't change on each delivery; keep only its compact rows.
        def previous_page():
            page = first if page_hint == last_page - 1 else load(last_page - 1)
            return [ball for ball, _ in deliveries(page)]

        older = _cached(("balls", league_id, event_id, last_page - 1), _FAR_DAY_TTL, previous_page)
        balls.extend(older[:_RECENT_BALLS - len(balls)])
    return balls, last_page, latest[0][1] if latest else {}


def _sync_live_total(match: dict, scorecard: list[dict], play: dict) -> bool:
    """Keep the fresher total and report when the commentary trails the summary."""
    innings = play.get("innings") or {}
    team = (play.get("team") or {}).get("displayName") or (play.get('team') or {}).get('name')
    period = _number(play.get("period"), int)
    runs, wickets, balls = (_number(innings.get(key), int) for key in ("runs", "wickets", "balls"))
    if not team or not period or None in (runs, wickets, balls):
        return False
    if period != len(match["score"]):
        return period < len(match["score"])
    row = match["score"][-1]
    if not row["inning"].startswith(f"{team} Inning "):
        return False
    overs = balls // 6 + (balls % 6) / 10
    if overs < (row["o"] or 0) or runs < (row["r"] or 0) or wickets < (row["w"] or 0):
        return True
    if (overs, runs, wickets) == (row["o"], row["r"], row["w"]):
        return False
    row.update(r=runs, w=wickets, o=overs)
    total = f"{runs}" + (f"/{wickets}" if wickets < 10 else "") + f" ({_overs_text(overs)} ov)"
    for side in match["team_info"]:
        if side["name"] == team:
            earlier, separator, _ = (side.get("score") or "").rpartition("&")
            side["score"] = f"{earlier}{separator} {total}".strip()
    for card in scorecard:
        if card["innings"] == period and card["batting_team"] == team:
            card.update(total=total, run_rate=_number(innings.get("runRate")))
    needed = _number(innings.get("remainingRuns"), int)
    remaining = _number(innings.get("remainingBalls"), int)
    if needed and remaining is not None and innings.get("ballLimit"):
        match["status"] = f"{team} need {needed} runs from {remaining} balls"
    return False


_LEAGUE_WATCH = (
    (re.compile(r"indian premier league|\bipl\b", re.I), [{"region": "India", "channels": "JioHotstar / Star Sports"}, {"region": "UK", "channels": "Sky Sports"}, {"region": "USA", "channels": "Willow TV"}]),
    (re.compile(r"women'?s premier league|\bwpl\b", re.I), [{"region": "India", "channels": "JioHotstar / Sports18"}, {"region": "UK", "channels": "Sky Sports"}]),
    (re.compile(r"big bash|\bbbl\b", re.I), [{"region": "Australia", "channels": "Fox Cricket / Kayo / Channel 7"}, {"region": "India", "channels": "JioHotstar / Star Sports"}, {"region": "UK", "channels": "Sky Sports"}]),
    (re.compile(r"pakistan super league|\bpsl\b", re.I), [{"region": "Pakistan", "channels": "A Sports / PTV Sports / Tamasha"}, {"region": "India", "channels": "FanCode"}, {"region": "UK", "channels": "Sky Sports"}]),
    (re.compile(r"sa20", re.I), [{"region": "South Africa", "channels": "SuperSport"}, {"region": "India", "channels": "JioHotstar / Sports18"}, {"region": "UK", "channels": "Sky Sports"}]),
    (re.compile(r"caribbean premier league|\bcpl\b", re.I), [{"region": "West Indies", "channels": "SportsMax / Flow"}, {"region": "India", "channels": "FanCode"}, {"region": "UK", "channels": "TNT Sports"}]),
    (re.compile(r"hundred", re.I), [{"region": "UK", "channels": "Sky Sports / BBC"}, {"region": "India", "channels": "SonyLIV / FanCode"}]),
    (re.compile(r"ilt20|international league t20", re.I), [{"region": "UAE", "channels": "Zee / CricLife"}, {"region": "India", "channels": "Zee5 / Zee Cinema"}]),
    (re.compile(r"icc|world cup|champions trophy", re.I), [{"region": "India", "channels": "JioHotstar / Star Sports"}, {"region": "UK", "channels": "Sky Sports"}, {"region": "Australia", "channels": "Prime Video"}, {"region": "USA", "channels": "Willow TV"}]),
)

_HOST_WATCH = {
    "india": [{"region": "India", "channels": "JioHotstar / Star Sports / Sports18"}, {"region": "UK", "channels": "TNT Sports / Sky Sports"}, {"region": "USA", "channels": "Willow TV"}],
    "australia": [{"region": "Australia", "channels": "Fox Cricket / Kayo / Channel 7"}, {"region": "India", "channels": "JioHotstar / Star Sports"}, {"region": "UK", "channels": "TNT Sports"}],
    "england": [{"region": "UK", "channels": "Sky Sports Cricket"}, {"region": "India", "channels": "SonyLIV / Sony Sports"}],
    "united kingdom": [{"region": "UK", "channels": "Sky Sports Cricket"}, {"region": "India", "channels": "SonyLIV / Sony Sports"}],
    "south africa": [{"region": "South Africa", "channels": "SuperSport"}, {"region": "India", "channels": "JioHotstar / Sports18"}, {"region": "UK", "channels": "Sky Sports"}],
    "new zealand": [{"region": "New Zealand", "channels": "TVNZ+ / Sky Sport NZ"}, {"region": "India", "channels": "SonyLIV / Prime Video"}, {"region": "UK", "channels": "TNT Sports"}],
    "pakistan": [{"region": "Pakistan", "channels": "PTV Sports / A Sports / Tamasha"}, {"region": "India", "channels": "FanCode / SonyLIV"}, {"region": "UK", "channels": "Sky Sports"}],
    "sri lanka": [{"region": "Sri Lanka", "channels": "Supreme TV / Ten Cricket"}, {"region": "India", "channels": "SonyLIV / FanCode"}],
    "bangladesh": [{"region": "Bangladesh", "channels": "T Sports / GTV / Rabbitholebd"}, {"region": "India", "channels": "FanCode"}],
    "west indies": [{"region": "West Indies", "channels": "Flow Sports / ESPN+"}, {"region": "India", "channels": "FanCode"}, {"region": "UK", "channels": "TNT Sports"}],
    "zimbabwe": [{"region": "Zimbabwe", "channels": "ZBC / SuperSport"}, {"region": "India", "channels": "FanCode"}],
    "ireland": [{"region": "Ireland / UK", "channels": "TNT Sports"}, {"region": "India", "channels": "FanCode"}],
    "united arab emirates": [{"region": "UAE", "channels": "CricLife / StarzPlay"}, {"region": "India", "channels": "FanCode / SonyLIV"}],
}


def _where_to_watch(payload: dict, match: dict) -> dict:
    header = payload.get("header") or {}
    comp = (header.get("competitions") or [{}])[0]
    channels: list[dict] = []
    for b in comp.get("broadcasts") or []:
        names = [n for n in (b.get("names") or []) if n]
        if names:
            channels.append({"region": (b.get("market") or {}).get("type") or "TV", "channels": ", ".join(names)})
    for b in comp.get("geoBroadcasts") or []:
        name = (b.get("media") or {}).get("shortName")
        market = (b.get("market") or {}).get("type") or "Stream"
        if name:
            channels.append({"region": market, "channels": name})
    if not channels:
        series_text = " ".join(filter(None, [match.get("series"), match.get("name")]))
        for pattern, entries in _LEAGUE_WATCH:
            if pattern.search(series_text):
                channels = list(entries)
                break
    if not channels:
        host = (((payload.get("gameInfo") or {}).get("venue") or {}).get("address") or {}).get("country") or ""
        channels = list(_HOST_WATCH.get(host.lower(), []))
    return {"channels": channels}


def _videos(payload: dict) -> list[dict]:
    items = []
    for v in payload.get("videos") or []:
        links = v.get("links") or {}
        source = links.get("source") or {}
        mp4 = (source.get("HD") or {}).get("href") or source.get("href")
        url = (links.get("web") or {}).get("href")
        if not (mp4 or url):
            continue
        items.append({
            "id": str(v.get("id") or len(items)),
            "headline": v.get("headline") or "Match video",
            "description": v.get("description") or "",
            "duration": _number(v.get("duration"), int),
            "thumbnail": v.get("thumbnail"),
            "mp4": mp4,
            "url": url,
        })
    return items


def _summary(league_id, event_id):
    return _cached(('summary', league_id, event_id), 3,
                   lambda: _get(f'{league_id}/summary', {'event': event_id}))


def match_insights(league_id: str, event_id: str) -> dict:
    if not all(re.fullmatch(r'\d{1,12}', value) for value in (league_id, event_id)):
        raise LiveScoresError('Unknown match.', 404)

    def fetch():
        payload = _summary(league_id, event_id)
        squads = {}
        for section in ('squads', 'rosters'):
            for team in payload.get(section) or []:
                name = (team.get('team') or {}).get('displayName')
                if not name:
                    continue
                players = squads.setdefault(name, {})
                for row in team.get('athletes') or team.get('roster') or []:
                    athlete = row.get('athlete') or row
                    player = athlete.get('displayName') or athlete.get('name')
                    if not player:
                        continue
                    entry = players.setdefault(athlete.get('id') or player, {'name': player})
                    entry['role'] = (athlete.get('position') or {}).get('name') or entry.get('role')
                    for flag in ('captain', 'keeper', 'starter', 'subbedIn', 'subbedOut'):
                        if row.get(flag) or athlete.get(flag):
                            entry[flag] = True
        leaders = [{'team': team['team'].get('displayName'), 'period': inning.get('period'),
                    'stat': group.get('displayName'), 'name': (row.get('athlete') or {}).get('displayName'),
                    'value': row.get('displayValue') or row.get('value')}
                   for team in payload.get('leaders') or [] if team.get('team')
                   for inning in team.get('linescores') or [] for group in inning.get('leaders') or []
                   for row in group.get('leaders') or []]
        tables = []
        standings = payload.get('standings') or {}
        for group in standings.get('children') or [standings]:
            rows = []
            for row in (group.get('standings') or group).get('entries') or []:
                rows.append({'Team': (row.get('team') or {}).get('displayName'),
                             **{stat.get('abbreviation') or stat.get('name'): stat.get('displayValue', stat.get('value'))
                                for stat in row.get('stats') or [] if stat.get('name')}})
            if rows:
                tables.append({'name': group.get('name') or standings.get('name'), 'rows': rows})
        articles = []
        for article in (payload.get('news') or {}).get('articles') or []:
            url = ((article.get('links') or {}).get('web') or {}).get('href') or ''
            articles.append({'title': article.get('headline'), 'url': url if url.startswith('https://') else None})
        history = []
        incomplete = False
        competition = ((payload.get('header') or {}).get('competitions') or [{}])[0]
        if ((competition.get('status') or {}).get('type') or {}).get('state') != 'pre':
            try:
                for page in range(1, 11):
                    data = _get(f'{league_id}/playbyplay', {'event': event_id, 'page': page, 'limit': 500}).get('commentary') or {}
                    history.extend(ball for item in data.get('items') or [] if (ball := _normalize_ball(item)))
                    if page >= (_number(data.get('pageCount'), int) or 1):
                        break
                else:
                    incomplete = True
            except LiveScoresError:
                incomplete = True
        return {'squads': {team: list(players.values()) for team, players in squads.items()},
                'leaders': leaders, 'tables': tables, 'articles': articles,
                'notes': [_clean_comm_text(note.get('text')) for note in payload.get('notes') or [] if note.get('type') == 'matchnote'],
                'debuts': [name for row in payload.get('debuts') or [] if isinstance(row, dict)
                           if (name := (row.get('athlete') or row).get('displayName') or row.get('name'))],
                'history': history, 'incomplete': incomplete}

    return _cached(('insights', league_id, event_id), 45, fetch)


def get_match_detail(league_id: str, event_id: str) -> dict:
    """Score summary, toss, officials, awards, ball-by-ball commentary and the full scorecard for one match."""
    if not re.fullmatch(r"\d{1,12}", str(league_id)) or not re.fullmatch(r"\d{1,12}", str(event_id)):
        raise LiveScoresError("Unknown match.", 404)

    key = ("detail", str(league_id), str(event_id))

    def _fetch():
        payload = _summary(league_id, event_id)
        header = payload.get("header") or {}
        if not header.get("competitions"):
            raise LiveScoresError("Match not found.", 404)
        league = header.get("league") or {}
        event = {**header, "id": event_id, "leagueId": league_id, "name": header.get("name") or None}
        match = normalize_match(event, {"id": league_id, "name": league.get("name")})
        game_info = payload.get("gameInfo") or {}
        if not match["venue"]:
            match["venue"] = (game_info.get("venue") or {}).get("fullName")
        notes = payload.get("notes") or []
        match["toss_winner"], match["toss_choice"] = _toss(notes)
        scorecard, players = _roster_scorecard(payload)
        if not scorecard:
            scorecard = _matchcard_scorecard(payload)
        for card in scorecard:
            card["partnerships"] = card.get("partnerships") or _partnerships(payload).get(card["innings"], [])
        live = match["state"] == "live"
        previous = _stale.get(key) or {}
        competition = header['competitions'][0]
        count = _number(competition.get('commentaryCount'), int) or 0
        page = max(previous.get('_page', 1), (count + _RECENT_BALLS - 1) // _RECENT_BALLS)
        balls, newest, delayed = [], {}, False
        if match["match_started"]:
            try:
                balls, page, newest = _play_by_play(league_id, event_id, page)
            except LiveScoresError as exc:
                delayed = exc.status_code != 404 or bool(previous.get("balls"))
            # The provider sometimes returns an older replica or an empty page during rollover.
            prior = previous.get("balls") or []
            recent = competition.get('commentaries') or {}
            if isinstance(recent, dict):
                recent = recent.values()
            if not balls and prior:
                balls, page, newest = prior, previous['_page'], previous['_newest']
                delayed = True
            for item in sorted(recent, key=lambda row: _number(row.get('sequence'), int) or 0):
                if (_number(item.get('sequence'), int) or 0) <= (_number(newest.get('sequence'), int) or 0):
                    continue
                ball = _normalize_ball(item)
                if ball:
                    balls = [ball, *balls[:_RECENT_BALLS - 1]]
                    newest = item
                    delayed = False
            sequence = _number(newest.get("sequence"), int)
            last_sequence = _number(previous.get("_newest", {}).get("sequence"), int)
            if prior and (not balls or (live and sequence is not None and last_sequence is not None and sequence < last_sequence)):
                balls, page, newest, delayed = prior, previous["_page"], previous["_newest"], True
            if live:
                delayed = _sync_live_total(match, scorecard, newest) or delayed
        return {
            "match": match,
            "awards": _awards(payload, scorecard, players),
            "notes": [note.get("text") for note in notes if note.get("type") in ("seriesnote", "matchdays", "matchnumber", "season") and note.get("text")],
            "officials": [official.get("displayName") for official in game_info.get("officials") or [] if official.get("displayName")],
            "scorecard": scorecard,
            "balls": balls,
            "last_delivery": _over_details(newest, snapshot=True) if newest else {},
            "_page": page,
            "_newest": newest,
            "commentary_delayed": delayed,
            "videos": _videos(payload),
            "where_to_watch": _where_to_watch(payload, match),
            "fetched_at": datetime.now(timezone.utc).isoformat(),
            "source": SOURCE,
            "refresh_after_seconds": _BALL_REFRESH_SECONDS if live else DETAIL_TTL,
        }

    detail = _cached(key, lambda data: _LIVE_DETAIL_TTL if data["match"]["state"] == "live" else DETAIL_TTL, _fetch)
    return {name: value for name, value in detail.items() if not name.startswith("_")}
