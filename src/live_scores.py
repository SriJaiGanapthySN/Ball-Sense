"""Live cricket scores from ESPN's public cricket API (the feed behind ESPNcricinfo).

No API key or daily quota: it covers internationals, franchise leagues and domestic cricket.
Responses are normalised into the app's match shape and cached briefly so many users share
one upstream request.
"""
import html
import os
import re
import time
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from threading import Lock

import requests

BASE_URL = "https://site.api.espn.com/apis/site/v2/sports/cricket"
SOURCE = "ESPNcricinfo"
FEED_TTL = 60
DETAIL_TTL = 60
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


def _cached(key: tuple, ttl: float, fetch):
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
        _store(_cache, key, (time.monotonic() + ttl, value))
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


def normalize_match(event: dict, league: dict | None = None) -> dict:
    """Converts an ESPN event (scoreboard or summary header) into the app's match shape."""
    league = league or {}
    competition = (event.get("competitions") or [{}])[0]
    competitors = sorted(competition.get("competitors") or [], key=lambda item: _number(item.get("order"), int) or 0)
    status = competition.get("status") or event.get("status") or {}
    state = (status.get("type") or {}).get("state")
    summary = status.get("summary") or (status.get("type") or {}).get("detail") or ""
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
        "state": "finished" if ended else "live" if started else "upcoming",
        "teams": teams,
        "team_info": [
            {
                "name": (item.get("team") or {}).get("displayName"),
                "abbreviation": (item.get("team") or {}).get("abbreviation"),
                "logo": (item.get("team") or {}).get("logo") or None,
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


def _scorepanel(date: str | None) -> list[dict]:
    """One scorepanel page (ESPN's current window, or a single YYYYMMDD day) as normalised matches."""
    payload = _get("scorepanel", {"dates": date} if date else None)
    groups = payload.get("scores")
    if not isinstance(groups, list):
        raise LiveScoresError("The live score feed returned an invalid match list.")
    matches = []
    for group in groups:
        league = (group.get("leagues") or [{}])[0]
        matches.extend(normalize_match(event, league) for event in group.get("events") or [] if isinstance(event, dict))
    return matches


def _day_matches(offset: int, today) -> list[dict]:
    date = (today + timedelta(days=offset)).strftime("%Y%m%d")
    # Days around today change by the minute; older results and later fixtures rarely do.
    ttl = FEED_TTL if abs(offset) <= 1 else _FAR_DAY_TTL
    return _cached(("day", date), ttl, lambda: _scorepanel(date))


def get_current_matches_feed() -> dict:
    """Every match from DAYS_BACK days ago to DAYS_AHEAD days ahead, across all competitions ESPN tracks.

    ESPN only accepts one date per request, so days are fetched in parallel and merged. The freshest
    copy of a match wins: the current panel first, then today, yesterday, tomorrow and outward."""
    def _fetch():
        today = datetime.now(timezone.utc).date()
        offsets = sorted(range(-DAYS_BACK, DAYS_AHEAD + 1), key=lambda offset: (abs(offset), -offset))
        jobs = [lambda: _cached(("day", "current"), FEED_TTL, lambda: _scorepanel(None))]
        jobs += [lambda offset=offset: _day_matches(offset, today) for offset in offsets]
        with ThreadPoolExecutor(max_workers=8) as pool:
            futures = [pool.submit(job) for job in jobs]
        pages, errors = [], []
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
        return {"matches": matches, "fetched_at": datetime.now(timezone.utc).isoformat(), "source": SOURCE,
                "refresh_after_seconds": FEED_TTL, "partial": bool(errors),
                "window": {"from": (today - timedelta(days=DAYS_BACK)).isoformat(), "to": (today + timedelta(days=DAYS_AHEAD)).isoformat()}}

    return _cached(("feed",), FEED_TTL, _fetch)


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


def _roster_scorecard(payload: dict) -> list[dict]:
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
    return {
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
        "home_score": item.get("homeScore"),
        "away_score": item.get("awayScore"),
        "complete": bool(over.get("complete")),
        "over_runs": over.get("runs"),
    }


def _play_by_play(league_id: str, event_id: str) -> list[dict]:
    """Latest balls from ESPN's play-by-play feed, newest first."""
    try:
        first = _get(f"{league_id}/playbyplay", {"event": event_id, "page": 1})
    except LiveScoresError:
        return []
    comm = first.get("commentary") or {}
    page_count = _number(comm.get("pageCount"), int) or 1
    if page_count <= 1:
        raw_items = comm.get("items") or []
    else:
        pages_to_fetch = [page_count - 1, page_count] if page_count >= 2 else [page_count]
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda p: _get(f"{league_id}/playbyplay", {"event": event_id, "page": p}), pages_to_fetch))
        raw_items = [item for res in results for item in ((res.get("commentary") or {}).get("items") or [])]
    balls = [ball for item in raw_items if (ball := _normalize_ball(item)) is not None]
    balls.reverse()
    return balls[:60]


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
    link = next((l.get("href") for l in (header.get("links") or []) if l.get("href")), None)
    return {"channels": channels, "match_url": link}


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


def get_match_detail(league_id: str, event_id: str) -> dict:
    """Score summary, toss, officials, awards, ball-by-ball commentary and the full scorecard for one match."""
    if not re.fullmatch(r"\d{1,12}", str(league_id)) or not re.fullmatch(r"\d{1,12}", str(event_id)):
        raise LiveScoresError("Unknown match.", 404)

    def _fetch():
        payload = _get(f"{league_id}/summary", {"event": event_id})
        header = payload.get("header") or {}
        if not header.get("competitions"):
            raise LiveScoresError("Match not found.", 404)
        league = header.get("league") or {}
        event = {**header, "leagueId": league_id, "name": header.get("name") or None}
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
        balls = _play_by_play(league_id, event_id) if match["match_started"] else []
        return {
            "match": match,
            "awards": _awards(payload, scorecard, players),
            "notes": [note.get("text") for note in notes if note.get("type") in ("seriesnote", "matchdays", "matchnumber", "season") and note.get("text")],
            "officials": [official.get("displayName") for official in game_info.get("officials") or [] if official.get("displayName")],
            "scorecard": scorecard,
            "balls": balls,
            "videos": _videos(payload),
            "where_to_watch": _where_to_watch(payload, match),
            "fetched_at": datetime.now(timezone.utc).isoformat(),
            "source": SOURCE,
            "refresh_after_seconds": DETAIL_TTL,
        }

    return _cached(("detail", str(league_id), str(event_id)), DETAIL_TTL, _fetch)
