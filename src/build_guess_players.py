"""Builds data/guess_players.json, the player list behind Guess the Player.

Only men who have played Tests, ODIs or T20Is for one of the twelve Test nations since 2021 are included. Each gets
the six clues the game shows: country, role, batting hand, bowling, age (from the birth date) and recent clubs.

Offline, run once in a while (needs internet):  python -m src.build_guess_players

Sources, all free and keyless (downloads are cached in the git-ignored dataset/cricsheet/ folder):
- Cricsheet's yearly match files: who played internationals for each nation, how much they bat and bowl (for the
  role), and the club sides they played for (for the clubs). Cricsheet withholds every Afghanistan match, so
- Wikipedia's lists of Afghanistan Test, ODI and T20I cricketers (MediaWiki API) supply Afghanistan's players and
  their career figures, and Wikidata links each article to the player's ESPNcricinfo id.
- Cricsheet's register links its player ids to ESPNcricinfo ids.
- ESPNcricinfo's player records (core.espnuk.org): the name, birth date, batting hand, bowling style, playing
  position and photo.
"""
import csv
import io
import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "guess_players.json"
CACHE = ROOT / "dataset" / "cricsheet"
ESPN_CACHE = CACHE / "_espn_guess.json"
USER_AGENT = "Ballsense/1.0 (https://github.com/SriJaiGanapthySN/Ball-Sense; guess-the-player build)"

YEAR_URL = "https://cricsheet.org/downloads/{}_male_json.zip"
REGISTER_URL = "https://cricsheet.org/register/people.csv"
ESPN_ATHLETE_URL = "http://core.espnuk.org/v2/sports/cricket/athletes/{}"
WIKIPEDIA_API = "https://en.wikipedia.org/w/api.php"
WIKIDATA_URL = "https://query.wikidata.org/sparql"

TEST_NATIONS = ("Afghanistan", "Australia", "Bangladesh", "England", "India", "Ireland", "New Zealand", "Pakistan",
                "South Africa", "Sri Lanka", "West Indies", "Zimbabwe")
FIRST_YEAR = 2018
# Cricsheet's match types; a T20 international is "T20" (or "IT20") between international sides.
CRICSHEET_FORMATS = {"Test": "Test", "ODI": "ODI", "T20": "T20I", "IT20": "T20I"}
# Legal balls a side bowls in a typical match, to estimate bowling shares from career totals.
TEAM_BALLS = {"Test": 1000, "ODI": 290, "T20I": 118}

BATTER_AVERAGE = 22  # a batter averages over 22
BOWLER_SHARE = 0.10  # a bowler sends down a tenth or more of his side's overs
BOWLS_SHARE = 0.03  # below this (a few overs now and then) he shows as not bowling
BOWLS_MIN_BALLS = 60
POOL_MIN_MATCHES = 25  # answers are regulars...
POOL_RECENT_DAYS = 400  # ...who have played an international lately
MAX_CLUBS = 4

NOT_OUT_KINDS = {"retired hurt", "retired not out"}
NOT_A_CLUB = re.compile(r"^(?:%s)\b|\bXI$|^World\b|^Rest of\b" % "|".join(re.escape(n) for n in TEST_NATIONS))
CLUB_RENAMES = {"Royal Challengers Bangalore": "Royal Challengers Bengaluru", "Kings XI Punjab": "Punjab Kings",
                "Delhi Daredevils": "Delhi Capitals"}


def _fetch(url: str, timeout: int = 120) -> bytes:
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    for attempt in range(4):
        try:
            return urllib.request.urlopen(request, timeout=timeout).read()
        except urllib.error.HTTPError as error:
            if error.code not in (429, 500, 502, 503, 504) or attempt == 3:
                raise
        except (urllib.error.URLError, TimeoutError):
            if attempt == 3:
                raise
        time.sleep(2 + 3 * attempt)
    raise RuntimeError("unreachable")


def _cached_download(url: str, path: Path, max_age_days: float | None) -> Path:
    fresh = path.exists() and (max_age_days is None or time.time() - path.stat().st_mtime < max_age_days * 86400)
    if not fresh:
        print(f"downloading {url} ...", flush=True)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(_fetch(url, timeout=600))
    return path


# ---------- Clues ----------

def bowling_style(description: str | None) -> tuple[str | None, str | None]:
    """ESPNcricinfo's bowling style as the game shows it, and whether it's pace or spin."""
    text = " ".join(str(description or "").split())
    low = text.lower()
    if not text:
        return None, None
    if "offbreak" in low or "off-break" in low or "off spin" in low:
        return ("Left-arm off-spin" if low.startswith("left") else "Right-arm off-spin"), "spin"
    if "legbreak" in low or "leg-break" in low or "leg spin" in low:
        return "Right-arm leg-spin", "spin"
    if "wrist" in low or "chinaman" in low:
        return "Left-arm wrist-spin", "spin"
    if "orthodox" in low:
        return "Left-arm orthodox spin", "spin"
    if "slow" in low and "medium" not in low:
        return ("Left-arm" if "left" in low else "Right-arm") + " spin", "spin"
    return text[0].upper() + text[1:], "pace"


def batting_hand(description: str | None) -> str | None:
    low = str(description or "").lower()
    return "Left" if low.startswith("left") else "Right" if low.startswith("right") else None


def position_role(position: str | None) -> str | None:
    low = str(position or "").lower()
    if "wicketkeeper" in low:
        return "Wicketkeeper"
    if "allrounder" in low or "all-rounder" in low:
        return "All-rounder"
    if "bowler" in low:
        return "Bowler"
    if "batter" in low or "batsman" in low:
        return "Batter"
    return None


def role_of(average: float, share: float, position: str | None, keeper: bool = False) -> str:
    """Role from how he bats and bowls for his side: a batter averages over 22, a bowler bowls a fair share of the
    overs, an all-rounder does both. Keepers are keepers; a listed all-rounder who still does a bit of both stays one,
    and anyone who is neither falls back to his listed position."""
    listed = position_role(position)
    if keeper or listed == "Wicketkeeper":
        return "Wicketkeeper"
    bats, bowls = average >= BATTER_AVERAGE, share >= BOWLER_SHARE
    if (bats and bowls) or (listed == "All-rounder" and average >= 20 and share >= BOWLS_SHARE):
        return "All-rounder"
    if bowls:
        return "Bowler"
    if bats:
        return "Batter"
    return listed or ("Bowler" if share >= BOWLS_SHARE else "Batter")


def recent_clubs(teams: dict[str, str], limit: int = MAX_CLUBS) -> list[str]:
    """The clubs he has played for most recently (team -> last match date), leaving out national A and XI sides and
    counting a renamed club once, under its current name."""
    latest: dict[str, str] = {}
    for team, day in teams.items():
        if not NOT_A_CLUB.search(team):
            name = CLUB_RENAMES.get(team, team)
            latest[name] = max(latest.get(name, ""), day)
    return sorted(latest, key=lambda team: (latest[team], team), reverse=True)[:limit]


# ---------- Cricsheet: internationals and clubs ----------

def _new_record() -> dict:
    return {"country": None, "last": "", "first": "9999", "matches": {}, "runs": 0, "outs": 0, "balls": 0, "team_balls": 0}


def scan_cricsheet(years) -> tuple[dict, dict, dict]:
    """Cricsheet id -> international record, id -> {club: last date}, and id -> scorecard name."""
    intl: dict[str, dict] = {}
    clubs: dict[str, dict[str, str]] = {}
    names: dict[str, str] = {}
    this_year = date.today().year
    for year in years:
        # Past years rarely change; the last two are refreshed daily.
        path = _cached_download(YEAR_URL.format(year), CACHE / f"{year}_male_json.zip", 1 if year >= this_year - 1 else None)
        with zipfile.ZipFile(path) as archive:
            for member in archive.namelist():
                if member.endswith(".json"):
                    _scan_match(json.loads(archive.read(member)), intl, clubs, names)
    return intl, clubs, names


def _scan_match(data: dict, intl: dict, clubs: dict, names: dict) -> None:
    info = data["info"]
    if info.get("gender") != "male":
        return
    registry = info.get("registry", {}).get("people", {})
    day = str(info["dates"][-1])
    squads = {team: [registry[name] for name in players if name in registry] for team, players in info.get("players", {}).items()}
    for name, pid in registry.items():
        names.setdefault(pid, name)
    if info.get("team_type") == "club":
        for team, pids in squads.items():
            for pid in pids:
                seen = clubs.setdefault(pid, {})
                seen[team] = max(seen.get(team, ""), day)
        return
    fmt = CRICSHEET_FORMATS.get(info.get("match_type"))
    nations = [team for team in squads if team in TEST_NATIONS]
    if fmt is None or info.get("team_type") != "international" or not nations:
        return
    for team in nations:
        for pid in squads[team]:
            record = intl.setdefault(pid, _new_record())
            if day >= record["last"]:
                record["last"], record["country"] = day, team
            record["first"] = min(record["first"], day)
            record["matches"][fmt] = record["matches"].get(fmt, 0) + 1
    bowled = {team: 0 for team in squads}  # legal balls each side bowled
    for innings in data.get("innings", []):
        if innings.get("super_over"):
            continue
        batting = innings.get("team")
        fielding = next((team for team in squads if team != batting), None)
        for over in innings.get("overs", []):
            for ball in over.get("deliveries", []):
                extras = ball.get("extras", {})
                legal = "wides" not in extras and "noballs" not in extras
                if batting in nations and (batter := intl.get(registry.get(ball["batter"]))):
                    batter["runs"] += ball["runs"]["batter"]
                for wicket in ball.get("wickets", []):
                    out = intl.get(registry.get(wicket.get("player_out")))
                    if batting in nations and out and wicket.get("kind") not in NOT_OUT_KINDS:
                        out["outs"] += 1
                if legal and fielding is not None:
                    bowled[fielding] += 1
                    if fielding in nations and (bowler := intl.get(registry.get(ball["bowler"]))):
                        bowler["balls"] += 1
    for team in nations:
        for pid in squads[team]:
            intl[pid]["team_balls"] += bowled.get(team, 0)


def load_register() -> dict[str, str]:
    """Cricsheet id -> ESPNcricinfo id."""
    path = _cached_download(REGISTER_URL, CACHE / "people.csv", 7)
    rows = csv.DictReader(io.StringIO(path.read_text(encoding="utf-8")))
    return {row["identifier"]: row["key_cricinfo"] for row in rows if row.get("key_cricinfo")}


# ---------- Wikipedia: Afghanistan ----------

def _number(text) -> float:
    cleaned = re.sub(r"[^\d.]", "", str(text or ""))
    try:
        return float(cleaned) if cleaned else 0.0
    except ValueError:
        return 0.0


def _wiki_table(title: str) -> list[dict]:
    """Rows of a Wikipedia list of a country's international cricketers: name, article, First, Last, Mat, Runs, Avg,
    Balls, keeper."""
    import pandas as pd  # only the build needs pandas' HTML table reader

    query = urllib.parse.urlencode({"action": "parse", "page": title, "prop": "text", "format": "json", "redirects": 1, "formatversion": 2})
    page = json.loads(_fetch(f"{WIKIPEDIA_API}?{query}"))["parse"]["text"]
    wanted = {"Name", "First", "Last", "Mat", "Runs", "Avg", "Balls"}
    for table in pd.read_html(io.StringIO(page), extract_links="body"):
        columns = []
        for column in table.columns:
            parts = column if isinstance(column, tuple) else (column,)
            columns.append(next((part for part in parts if part in wanted), " ".join(map(str, parts))))
        if not {"Name", "First", "Last", "Mat"} <= set(columns):
            continue
        rows = []
        for values in table.itertuples(index=False):
            cell = dict(zip(columns, values))
            name, link = cell["Name"] if isinstance(cell["Name"], tuple) else (cell["Name"], None)
            if not link or not str(link).startswith("/wiki/"):
                continue
            article = urllib.parse.unquote(link[len("/wiki/"):]).replace("_", " ")
            text = lambda key: cell[key][0] if isinstance(cell.get(key), tuple) else cell.get(key)
            rows.append({"article": article, "name": re.sub(r"[^\w\s.'-]", "", str(name)).strip(), "keeper": "†" in str(name),
                         "first": int(_number(text("First"))), "last": int(_number(text("Last"))), "mat": int(_number(text("Mat"))),
                         "runs": _number(text("Runs")), "avg": _number(text("Avg")), "balls": _number(text("Balls"))})
        return rows
    raise ValueError(f"no player table found in {title!r}")


def afghanistan_players() -> dict[str, dict]:
    """Wikipedia article -> Afghanistan career record (internationals since FIRST_YEAR only)."""
    players: dict[str, dict] = {}
    for fmt, word in (("Test", "Test"), ("ODI", "ODI"), ("T20I", "Twenty20 International")):
        for row in _wiki_table(f"List of Afghanistan {word} cricketers"):
            record = players.setdefault(row["article"], {**_new_record(), "country": "Afghanistan", "keeper": False, "last_year": 0})
            record["keeper"] = record["keeper"] or row["keeper"]
            record["last_year"] = max(record["last_year"], row["last"])
            record["matches"][fmt] = row["mat"]
            record["runs"] += row["runs"]
            record["outs"] += row["runs"] / row["avg"] if row["avg"] else 0
            record["balls"] += row["balls"]
            record["team_balls"] += row["mat"] * TEAM_BALLS[fmt]
        time.sleep(1)
    return {article: record for article, record in players.items() if record["last_year"] >= FIRST_YEAR}


def wikidata_cricinfo_ids(articles: list[str]) -> dict[str, str]:
    """English Wikipedia article -> ESPNcricinfo id, following redirects."""
    items: dict[str, str] = {}
    for start in range(0, len(articles), 50):
        batch = articles[start:start + 50]
        query = urllib.parse.urlencode({"action": "query", "titles": "|".join(batch), "redirects": 1, "prop": "pageprops",
                                        "ppprop": "wikibase_item", "format": "json", "formatversion": 2})
        payload = json.loads(_fetch(f"{WIKIPEDIA_API}?{query}"))["query"]
        renamed = {entry["to"]: entry["from"] for key in ("normalized", "redirects") for entry in payload.get(key, [])}
        for page in payload.get("pages", []):
            item = page.get("pageprops", {}).get("wikibase_item")
            title = page["title"]
            while title in renamed:
                title = renamed[title]
            if item:
                items[title] = item
    found: dict[str, str] = {}
    by_item = {item: article for article, item in items.items()}
    for start in range(0, len(by_item), 200):
        values = " ".join(f"wd:{item}" for item in list(by_item)[start:start + 200])
        sparql = f"SELECT ?item ?cid WHERE {{ VALUES ?item {{ {values} }} ?item wdt:P2697 ?cid . }}"
        payload = json.loads(_fetch(f"{WIKIDATA_URL}?{urllib.parse.urlencode({'query': sparql, 'format': 'json'})}"))
        for row in payload["results"]["bindings"]:
            found.setdefault(by_item[row["item"]["value"].rsplit("/", 1)[-1]], row["cid"]["value"])
        time.sleep(1)
    return found


# ---------- ESPNcricinfo ----------

def espn_players(cricinfo_ids: list[str]) -> dict[str, dict]:
    """ESPNcricinfo id -> name, birth date, batting and bowling styles, position and photo (cached between runs)."""
    try:
        cache = json.loads(ESPN_CACHE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        cache = {}

    def fetch(cid: str):
        try:
            athlete = json.loads(_fetch(ESPN_ATHLETE_URL.format(cid), timeout=30))
        except Exception:  # noqa: BLE001 - no record just means no clues for this player
            return cid, None
        styles = athlete.get("styles") or athlete.get("style") or []
        style = lambda kind: next((entry.get("description") for entry in styles if entry.get("type") == kind), None)
        photo = (athlete.get("headshot") or {}).get("href")
        return cid, {"name": " ".join(str(athlete.get("name") or athlete.get("displayName") or "").replace("\u2019", "'").split()),
                     "dob": (athlete.get("dateOfBirth") or "")[:10] or None, "bat": style("batting"), "bowl": style("bowling"),
                     "position": (athlete.get("position") or {}).get("name"),
                     # ESPN serves a silhouette ("default-player...") when it has no photo.
                     "photo": None if not photo or "default" in photo.rsplit("/", 1)[-1] else photo,
                     "fetched": date.today().isoformat()}

    stale = (date.today() - timedelta(days=30)).isoformat()
    missing = [cid for cid in cricinfo_ids if cache.get(cid, {}).get("fetched", "") < stale]
    print(f"fetching {len(missing)} ESPNcricinfo player records ...", flush=True)
    with ThreadPoolExecutor(max_workers=8) as pool:
        for cid, record in pool.map(fetch, missing):
            if record is not None:
                cache[cid] = record
    ESPN_CACHE.parent.mkdir(parents=True, exist_ok=True)
    ESPN_CACHE.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
    return {cid: cache[cid] for cid in cricinfo_ids if cid in cache}


# ---------- Build ----------

def player_entry(cid: str, record: dict, espn: dict, clubs: dict[str, str], recent: bool) -> dict | None:
    """One player's clues, or None when ESPNcricinfo lacks what the game needs."""
    bats = batting_hand(espn.get("bat"))
    if not espn.get("name") or not espn.get("dob") or not bats:
        return None
    average = record["runs"] / record["outs"] if record["outs"] else record["runs"]
    share = record["balls"] / record["team_balls"] if record["team_balls"] else 0.0
    role = role_of(average, share, espn.get("position"), record.get("keeper", False))
    bowls, kind = bowling_style(espn.get("bowl"))
    if role not in ("Bowler", "All-rounder") and (share < BOWLS_SHARE or record["balls"] < BOWLS_MIN_BALLS):
        bowls, kind = None, None
    matches = sum(record["matches"].values())
    return {"id": cid, "name": espn["name"], "country": record["country"], "born": espn["dob"], "role": role, "bats": bats,
            "bowls": bowls, "kind": kind, "clubs": recent_clubs(clubs), "photo": espn.get("photo"),
            "pool": bool(recent and matches >= POOL_MIN_MATCHES)}


def build(today: date | None = None) -> dict:
    today = today or date.today()
    intl, clubs, names = scan_cricsheet(range(FIRST_YEAR, today.year + 1))
    register = load_register()
    by_cricinfo = {cid: pid for pid, cid in register.items()}
    afghans = afghanistan_players()
    afghan_ids = wikidata_cricinfo_ids(sorted(afghans))
    print(f"{len(intl)} Cricsheet internationals, {len(afghans)} Afghanistan players ({len(afghan_ids)} linked)", flush=True)

    records: dict[str, tuple[dict, dict, bool]] = {}  # cricinfo id -> (record, clubs, recently capped)
    recent_since = (today - timedelta(days=POOL_RECENT_DAYS)).isoformat()
    for pid, record in intl.items():
        if pid in register and record["country"] != "Afghanistan":
            records[register[pid]] = (record, clubs.get(pid, {}), record["last"] >= recent_since)
    for article, record in afghans.items():
        cid = afghan_ids.get(article)
        if cid:
            records[cid] = (record, clubs.get(by_cricinfo.get(cid), {}), record["last_year"] >= today.year - 1)

    espn = espn_players(sorted(records))
    players, skipped = [], []
    for cid, (record, played_for, recent) in records.items():
        entry = player_entry(cid, record, espn.get(cid, {}), played_for, recent)
        (players.append(entry) if entry else skipped.append(cid))
    players.sort(key=lambda entry: (entry["name"], entry["id"]))
    if skipped:
        print(f"skipped {len(skipped)} players with no ESPNcricinfo name, birth date or batting hand", flush=True)
    return {"built": today.isoformat(), "nations": list(TEST_NATIONS), "players": players}


if __name__ == "__main__":
    result = build()
    OUT.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    pool = sum(1 for player in result["players"] if player["pool"])
    print(f"Wrote {len(result['players'])} players ({pool} possible answers) to {OUT}")
