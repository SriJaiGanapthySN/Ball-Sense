"""Captaincy records for the Dream XI captain step: how many matches each player has captained.

Cricsheet records no captains, so the counts come from Wikipedia's captain lists (CC BY-SA 4.0): the IPL list and each
Full Member's Test, ODI and T20I tables. The Women's Premier League has only four seasons, so it uses a short table of
season captains (club announcements) and counts the matches the captain played for that team that season.

    python -m src.dream_captains      # fetch the lists into dataset/cricsheet/_captains.json
    python -m src.build_dream_data    # joins them into frontend/src/lib/dream/<competition>.json
"""
from __future__ import annotations

import json
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import date
from difflib import SequenceMatcher
from html.parser import HTMLParser
from pathlib import Path

CACHE = Path(__file__).resolve().parent.parent / "dataset" / "cricsheet" / "_captains.json"
API = "https://en.wikipedia.org/w/api.php"
USER_AGENT = {"User-Agent": "Ballsense/1.0 (cricket stats project; captaincy lookup)"}
IPL_PAGE = "List of Indian Premier League captains"
NATIONAL_PAGES = {
    "India": "List of India national cricket captains", "Australia": "List of Australia national cricket captains",
    "England": "List of England cricket captains", "Pakistan": "List of Pakistan national cricket captains",
    "South Africa": "List of South Africa national cricket captains", "New Zealand": "List of New Zealand national cricket captains",
    "Sri Lanka": "List of Sri Lanka national cricket captains", "Bangladesh": "List of Bangladesh national cricket captains",
    "West Indies": "List of West Indies cricket captains", "Zimbabwe": "List of Zimbabwe national cricket captains",
    "Ireland": "List of Ireland cricket captains",
}
# WPL season captains (club announcements). A stand-in who led a few matches is not counted.
WPL_CAPTAINS = {
    2023: {"mi": "Harmanpreet Kaur", "rcb": "Smriti Mandhana", "dc": "Meg Lanning", "gg": "Beth Mooney", "upw": "Alyssa Healy"},
    2024: {"mi": "Harmanpreet Kaur", "rcb": "Smriti Mandhana", "dc": "Meg Lanning", "gg": "Beth Mooney", "upw": "Alyssa Healy"},
    2025: {"mi": "Harmanpreet Kaur", "rcb": "Smriti Mandhana", "dc": "Meg Lanning", "gg": "Ashleigh Gardner", "upw": "Deepti Sharma"},
    2026: {"mi": "Harmanpreet Kaur", "rcb": "Smriti Mandhana", "dc": "Jemimah Rodrigues", "gg": "Ashleigh Gardner", "upw": "Meg Lanning"},
}
NAME_HEADS = {"name", "player", "captain"}
PLAYED_HEADS = {"played", "matches", "mat", "m", "p"}
# Wikipedia name -> the player's Cricsheet name, for nicknames and renamed players.
ALIASES = {"Rassie van der Dussen": "HE van der Dussen", "Nurul Sohan": "Nurul Hasan", "Mohammad Yousuf": "Yousuf Youhana"}


# ----------------------------------------------------------------------------------------------
# Reading Wikipedia tables
# ----------------------------------------------------------------------------------------------
class _Tables(HTMLParser):
    """Collects every <table> as {"heading", "rows"}; rowspan and colspan cells are repeated so columns line up."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.tables, self._open, self._heading, self._last, self._mute = [], [], None, "", 0

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        table = self._open[-1] if self._open else None
        if tag in ("h2", "h3", "h4"):
            self._heading = []
        elif tag == "table":
            self._open.append({"heading": self._last, "rows": [], "carry": {}, "row": None, "cell": None})
        elif tag == "tr" and table:
            table["row"] = []
        elif tag in ("td", "th") and table and table["row"] is not None:
            span = lambda key: int(re.sub(r"\D", "", attrs.get(key) or "") or 1)  # noqa: E731
            table["cell"] = {"text": [], "rows": span("rowspan"), "cols": span("colspan")}
        elif tag in ("sup", "style", "script"):
            self._mute += 1  # footnote marks and inline CSS are not cell text

    def handle_endtag(self, tag):
        table = self._open[-1] if self._open else None
        if tag in ("sup", "style", "script"):
            self._mute = max(0, self._mute - 1)
        elif tag in ("h2", "h3", "h4") and self._heading is not None:
            self._last = re.sub(r"\s+", " ", "".join(self._heading)).replace("[edit]", "").strip()
            self._heading = None
        elif tag in ("td", "th") and table and table["cell"] is not None:
            self._place(table)
        elif tag == "tr" and table and table["row"] is not None:
            self._fill(table)
            if table["row"]:
                table["rows"].append(table["row"])
            table["row"] = None
        elif tag == "table" and table:
            self.tables.append(self._open.pop())

    def handle_data(self, data):
        if self._mute:
            return
        if self._heading is not None:
            self._heading.append(data)
        if self._open and self._open[-1]["cell"] is not None:
            self._open[-1]["cell"]["text"].append(data)

    @staticmethod
    def _fill(table):
        """Appends cells carried down from rowspans above, up to the next free column."""
        row, carry = table["row"], table["carry"]
        while len(row) in carry:
            left, text = carry[len(row)]
            row.append(text)
            if left > 1:
                carry[len(row) - 1][0] = left - 1
            else:
                del carry[len(row) - 1]

    def _place(self, table):
        cell = table["cell"]
        text = re.sub(r"\s+", " ", "".join(cell["text"])).strip()
        for _ in range(cell["cols"]):
            self._fill(table)
            table["row"].append(text)
            if cell["rows"] > 1:
                table["carry"][len(table["row"]) - 1] = [cell["rows"] - 1, text]
        table["cell"] = None


def _clean_name(text: str) -> str:
    return re.sub(r"\s*[\[(].*", "", text).strip(" \u2020\u2021*\u00a0")


def extract(rows: list[list[str]]) -> list[dict]:
    """Matches captained per name from one captain table, else []. Per-series Test tables are summed, or use their Total row."""
    for at, row in enumerate(rows[:4]):
        head = [cell.lower().strip() for cell in row]
        name = next((i for i, c in enumerate(head) if c in NAME_HEADS), None)
        played = next((i for i, c in enumerate(head) if c in PLAYED_HEADS), None)
        if played is None:  # a few headers hold only styling text: the played column sits just before "won"
            won = next((i for i, c in enumerate(head) if c in ("w", "won")), None)
            played = won - 1 if won else None
        if name is not None and played is not None:
            break
    else:
        return []
    years = [i for i, c in enumerate(head) if re.match(r"(year|season|span|period|first|last)", c)]
    country = next((i for i, c in enumerate(head) if c == "country"), None)
    totals: dict[str, dict] = {}
    stated: dict[str, int] = {}
    for row in rows[at + 1:]:
        if len(row) <= max(name, played):
            continue
        who, matches = _clean_name(row[name]), re.sub(r"\D", "", row[played])
        if not who or not matches or len(who) > 40 or re.search(r"\d", who):
            continue
        if any(cell.lower() in ("total", "totals") for cell in row):
            stated[who] = int(matches)
            continue
        span = [int(y) for i in years if i < len(row) for y in re.findall(r"(?:19|20)\d\d", row[i])]
        entry = totals.setdefault(who, {"name": who, "n": 0, "y0": 9999, "y1": 0, "country": row[country] if country is not None and country < len(row) else ""})
        entry["n"] += int(matches)
        if span:
            entry["y0"], entry["y1"] = min(entry["y0"], *span), max(entry["y1"], *span)
    for who, matches in stated.items():
        if who in totals:
            totals[who]["n"] = matches
    return list(totals.values())


def kind_of(table: dict) -> str | None:
    """test / odi / t20i for a men's senior captain table, else None (women's, youth, ICC events, rebel tours)."""
    rows = table["rows"]
    text = f"{table['heading']} {rows[0][0] if rows and len(rows[0]) == 1 else ''}".lower()
    if re.search(r"women|youth|under|u-?19|icc|rebel|rest of the world|world series|wtest|wodi|wt20", text):
        return None
    for kind, pattern in (("test", r"test"), ("odi", r"one.day|odi"), ("t20i", r"twenty20|t20")):
        if re.search(pattern, text):
            return kind
    return None


def _page_tables(title: str) -> list[dict]:
    url = API + "?" + urllib.parse.urlencode({"action": "parse", "page": title, "prop": "text", "format": "json", "formatversion": 2, "redirects": 1})
    for attempt in range(6):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=USER_AGENT), timeout=60) as response:
                html = json.load(response)["parse"]["text"]
            break
        except urllib.error.HTTPError as error:  # Wikipedia asks scripts to slow down: wait and retry
            if error.code != 429 or attempt == 5:
                raise
            time.sleep(10 * (attempt + 1))
    time.sleep(1)
    parser = _Tables()
    parser.feed(html)
    return parser.tables


def fetch() -> dict:
    ipl: list[dict] = []
    for table in _page_tables(IPL_PAGE):
        ipl = extract(table["rows"]) if len(table["rows"]) > 30 else []
        if ipl:
            break
    national: dict[str, dict] = {"test": {}, "odi": {}, "t20i": {}}
    for country, title in NATIONAL_PAGES.items():
        for table in _page_tables(title):
            kind = kind_of(table)
            found = extract(table["rows"]) if kind and country not in national[kind] else []
            if found:
                national[kind][country] = found
    data = {"fetched": date.today().isoformat(), "source": "Wikipedia (CC BY-SA 4.0)", "ipl": ipl, "national": national}
    CACHE.parent.mkdir(parents=True, exist_ok=True)
    CACHE.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    return data


def load() -> dict | None:
    return json.loads(CACHE.read_text(encoding="utf-8")) if CACHE.exists() else None


# ----------------------------------------------------------------------------------------------
# Matching names to players
# ----------------------------------------------------------------------------------------------
def _tokens(text: str) -> list[str]:
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z ]+", " ", re.sub(r"\(.*?\)", " ", text)).split()


def _score(name: str, player: dict) -> int:
    """3 when his first name is one of the player's names, 2 for a spelling variant, 1 when it fits his initials, else 0."""
    wiki, short, full = _tokens(name), _tokens(player["n"]), _tokens(player.get("f", ""))
    if not wiki or not short:
        return 0
    if len(wiki) == 1:  # single-name captains (Mahmudullah): the whole name must be one of his names
        return 3 if wiki == short or wiki[0] in full else 0
    if wiki[-1] not in short + full:  # the surname may sit anywhere in the full name ("Wanindu Hasaranga" is "PWH de Silva")
        return 0
    given = set(short + full) - {wiki[-1]}
    if wiki[0] in given:
        return 3
    if any(len(g) > 3 and SequenceMatcher(None, wiki[0], g).ratio() >= 0.8 for g in given):  # Younus / Younis
        return 2
    initials = re.fullmatch(r"[A-Z]{1,5}", player["n"].split()[0]) and len(short) > 1
    return 1 if initials and wiki[0][0] in short[0] else 0


def _match(name: str, pool: dict, span: tuple[int, int] | None = None, country: str = "", start: int = 0) -> str | None:
    """The one player in `pool` ({pid: (player, seasons)}) that `name` refers to; None when nobody or several fit.

    A namesake is ruled out when the player debuted inside the data window (after `start`) but the captain's career ended
    over 3 years earlier (Rohan Gavaskar is not Sunil). Players already active in the first data year may have debuted
    long before it, so they always pass. The 3-year slack covers typos in Wikipedia's spans."""
    names = [name, ALIASES.get(name, name)]
    scored = []
    for pid, (player, seasons) in pool.items():
        base = max(_score(n, player) for n in names)
        debut = min(seasons, default=0)
        if base and not (span and debut > start + 1 and span[1] < debut - 3):
            scored.append((base * 10 + (bool(country) and player.get("c") == country), pid))
    scored.sort(reverse=True)
    return scored[0][1] if scored and (len(scored) == 1 or scored[0][0] > scored[1][0]) else None


def captain_counts(cid: str, players: dict, cards: dict, rosters: dict, raw: dict | None = None) -> tuple[dict[str, int], list[dict]]:
    """({player id: matches captained}, captains who matched nobody) for one competition."""
    seasons = defaultdict(set)
    for key in cards:
        pid, year = key.split(":")
        seasons[pid].add(int(year))
    counts: dict[str, int] = {}
    missing: list[dict] = []
    if cid == "wpl":
        for year, teams in WPL_CAPTAINS.items():
            for team, name in teams.items():
                roster = rosters.get(f"{team}:{year}", [])
                pid = _match(name, {p: (players[p], ()) for p, _, _ in roster})
                if pid:
                    counts[pid] = counts.get(pid, 0) + next(apps for p, apps, _ in roster if p == pid)
                else:
                    missing.append({"name": name, "team": team, "year": year})
        return counts, missing
    raw = raw or load()
    if not raw:
        return {}, []
    lists = [("", raw["ipl"])] if cid == "ipl" else list(raw["national"][cid].items())
    start = min((year for years in seasons.values() for year in years), default=0)
    for country, entries in lists:
        pool = {pid: (player, seasons[pid]) for pid, player in players.items() if cid == "ipl" or player.get("c") == country}
        for entry in entries:
            span = (entry["y0"], entry["y1"]) if entry["y1"] else None
            pid = _match(entry["name"], pool, span, entry.get("country") or country, start)
            if pid:
                counts[pid] = counts.get(pid, 0) + entry["n"]
            else:
                missing.append({**entry, "list": country or cid})
    return counts, missing


if __name__ == "__main__":
    data = fetch()
    print(f"IPL captains: {len(data['ipl'])}")
    for kind, by_country in data["national"].items():
        print(f"{kind}: " + ", ".join(f"{country} {len(entries)}" for country, entries in by_country.items()))
    sys.exit(0)
