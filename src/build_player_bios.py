"""Builds data/player_bios.json: the everyday name, date of birth and playing role for each player in the
ball-by-ball stats, so the site can say "Jos Buttler, wicketkeeper, 36" instead of "JC Buttler (ENG), batter".

Offline, run once after the data changes (needs internet):  python -m src.build_player_bios

Chain: stats player -> Dream XI player (same Cricinfo photo, or same name and country) -> Cricsheet id
-> Cricsheet register -> ESPNcricinfo id -> English Wikipedia's article title and birth date (via Wikidata, CC0)
and ESPNcricinfo's own player record (the name Cricinfo shows, birth date, position). Roles come from the Dream XI
data, which marks wicketkeepers from real keeping records, then from Cricinfo's listed position.
"""
import csv
import io
import json
import re
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from . import player_stats

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "player_bios.json"
DREAM_DIR = ROOT / "frontend" / "src" / "lib" / "dream"
# International data first: a player's international role wins over a league one.
DREAM_ORDER = ("odi", "t20i", "test", "ipl", "wpl")
REGISTER_URL = "https://cricsheet.org/register/people.csv"
# ESPNcricinfo's own player records (name as Cricinfo shows it, birth date, position), keyed by the Cricinfo id.
ESPN_ATHLETE_URL = "http://core.espnuk.org/v2/sports/cricket/athletes/{}"
# Lookups are cached in the (git-ignored) Cricsheet download folder so re-running the build doesn't refetch them.
ESPN_CACHE = ROOT / "dataset" / "cricsheet" / "_espn_athletes.json"
WIKIDATA_URL = "https://query.wikidata.org/sparql"
USER_AGENT = "Ballsense/1.0 (https://github.com/SriJaiGanapthySN/Ball-Sense; player bios build)"
ROLE = {"WK": "Wicketkeeper", "BAT": "Batter", "BOWL": "Bowler", "AR": "All-rounder"}
INITIALS_RE = re.compile(r"^([A-Z]{1,4})\s+(\S.*)$")  # "LT Bichard", "HE van der Dussen"
DOTTED_RE = re.compile(r"\b[A-Z]\.")  # "R. P. Singh"


def _espn_role(position: str | None) -> str | None:
    text = (position or "").lower()
    if "wicketkeeper" in text:
        return "Wicketkeeper"
    if "allrounder" in text or "all-rounder" in text:
        return "All-rounder"
    if "bowler" in text:
        return "Bowler"
    if "batter" in text or "batsman" in text:
        return "Batter"
    return None


def _fetch(url: str, timeout: int = 90) -> bytes:
    return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": USER_AGENT}), timeout=timeout).read()


def _image_key(url) -> str | None:
    found = re.search(r"(\d+/\d+(?:\.\d+)?\.(?:png|jpg|jpeg))", str(url or ""))
    return found.group(1) if found else None


def _name_key(name: str) -> str:
    return player_stats.fold_name(player_stats.short_name(name))


INTERNATIONAL = ("odi", "t20i", "test")


def _dream_players() -> tuple[dict, dict, dict, dict]:
    """Cricsheet id -> player, lookups by photo and by (short name, country), and each player's last international year."""
    by_id, by_image, by_name, last_intl = {}, {}, {}, {}
    for comp in DREAM_ORDER:
        path = DREAM_DIR / f"{comp}.json"
        if not path.exists():
            continue
        data = json.loads(path.read_text(encoding="utf-8"))
        if comp in INTERNATIONAL:
            for card_key in (data["cards"] if isinstance(data["cards"], dict) else dict(data["cards"])):
                pid, _, year = card_key.partition(":")
                if year.isdigit():
                    last_intl[pid] = max(last_intl.get(pid, 0), int(year))
        for pid, player in data["players"].items():
            if pid in by_id:
                continue
            by_id[pid] = player
            if _image_key(player.get("img")):
                by_image.setdefault(_image_key(player.get("img")), pid)
            by_name.setdefault((_name_key(player["n"]), str(player.get("c", "")).lower()), pid)
    return by_id, by_image, by_name, last_intl


def _register() -> tuple[dict[str, str], dict[str, list[str]]]:
    """Cricsheet id -> ESPNcricinfo id, and short name -> Cricsheet ids (to resolve players the Dream data lacks)."""
    cricinfo, by_name = {}, {}
    for row in csv.DictReader(io.StringIO(_fetch(REGISTER_URL).decode("utf-8"))):
        if row.get("key_cricinfo"):
            cricinfo[row["identifier"]] = row["key_cricinfo"]
            by_name.setdefault(_name_key(row["name"]), []).append(row["identifier"])
    return cricinfo, by_name


def _wikidata(cricinfo_ids: list[str]) -> dict[str, dict]:
    """ESPNcricinfo id -> {"title", "label", "dob"}, queried in batches."""
    found: dict[str, dict] = {}
    for start in range(0, len(cricinfo_ids), 400):
        batch = " ".join(f'"{cid}"' for cid in cricinfo_ids[start:start + 400])
        query = f"""SELECT ?cid ?title ?label ?dob WHERE {{
          VALUES ?cid {{ {batch} }}
          ?p wdt:P2697 ?cid .
          OPTIONAL {{ ?article schema:about ?p ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?title . }}
          OPTIONAL {{ ?p rdfs:label ?label FILTER(LANG(?label) = "en") }}
          OPTIONAL {{ ?p wdt:P569 ?dob }}
        }}"""
        payload = json.loads(_fetch(f"{WIKIDATA_URL}?{urllib.parse.urlencode({'query': query, 'format': 'json'})}"))
        for row in payload["results"]["bindings"]:
            entry = found.setdefault(row["cid"]["value"], {})
            for field in ("title", "label"):
                if field in row:
                    entry.setdefault(field, row[field]["value"])
            if "dob" in row:
                entry.setdefault("dob", row["dob"]["value"][:10])
        time.sleep(1)  # be polite to the public endpoint
    return found


def _espn_athletes(cricinfo_ids: list[str]) -> dict[str, dict]:
    """ESPNcricinfo id -> {"name", "full", "first", "dob", "role"} from Cricinfo's player records (cached between runs)."""
    try:
        cache = json.loads(ESPN_CACHE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        cache = {}

    def fetch(cid: str):
        for attempt in range(3):
            try:
                athlete = json.loads(_fetch(ESPN_ATHLETE_URL.format(cid), timeout=30))
                text = lambda field: " ".join(str(athlete.get(field) or "").replace("\u2019", "'").split()) or None
                return cid, {k: v for k, v in {"name": text("name") or text("displayName"), "full": text("fullName"),
                                              "first": text("firstName"), "dob": (athlete.get("dateOfBirth") or "")[:10] or None,
                                              "role": _espn_role((athlete.get("position") or {}).get("name"))}.items() if v}
            except Exception:  # noqa: BLE001 - a missing record just means no Cricinfo data for this player
                time.sleep(1 + attempt)
        return cid, None

    missing = [cid for cid in cricinfo_ids if cid not in cache]
    with ThreadPoolExecutor(max_workers=8) as pool:
        for cid, record in pool.map(fetch, missing):
            if record is not None:
                cache[cid] = record
    ESPN_CACHE.parent.mkdir(parents=True, exist_ok=True)
    ESPN_CACHE.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
    return {cid: cache[cid] for cid in cricinfo_ids if cid in cache}


def _words(text: str) -> list[str]:
    return [word for word in (player_stats.fold_name(part) for part in re.split(r"[\s\-]+", text)) if word]


def _pick_name(key: str, wiki: dict, espn: dict, full_name=None) -> str:
    """The name fans know: "Jos Buttler" for "JC Buttler (ENG)", "Wanindu Hasaranga" for "PWH de Silva (SL)".

    1. English Wikipedia's article title, which is the common name, if it shares the scorecard's surname (in either
       order, "Muhammad Waseem" for "Waseem Muhammad"; this also skips the odd wrong Wikidata link) and it isn't
       written with dotted initials ("R. P. Singh").
    2. Cricinfo's "known as" name, when Cricinfo has one that differs from the full name ("Wanindu Hasaranga").
    3. A scorecard name in full words ("Babar Azam") as it is; one with initials ("LT Bichard") gets the first given
       name in front ("Luke Bichard"), never every middle name.
    """
    short = player_stats.short_name(key)
    title = re.sub(r"\s*\(.*\)$", "", wiki.get("title") or "").strip()
    key_words, title_words = _words(short), _words(title)
    if title_words and key_words and (key_words[-1] in title_words or title_words[-1] in key_words) and not DOTTED_RE.search(title):
        return title
    if espn.get("name") and espn.get("full") and espn["name"] != espn["full"]:
        return espn["name"]
    initials = INITIALS_RE.match(short)
    if not initials:
        return short
    surname = _words(initials.group(2))
    for source in (espn.get("first"), espn.get("full"), espn.get("name"), full_name, wiki.get("label")):
        given = str(source or "").split()[:1]
        # A real first name: not another initial, starting with the scorecard's first initial, and not the surname
        # itself (South Indian scorecards put the family initial first: "R Rohan" is Rohan Rangarajan).
        if (given and len(given[0]) > 1 and not given[0].isupper() and given[0][0].upper() == initials.group(1)[0]
                and not set(_words(given[0])) & set(surname)):
            return f"{given[0]} {initials.group(2)}"
    return espn.get("name") or short


def build() -> dict:
    by_id, by_image, by_name, last_intl = _dream_players()
    register, register_names = _register()
    links: dict[str, str] = {}  # stats player key -> cricsheet id
    full_names: dict[str, str] = {}  # stats player key -> full name in the stats data
    for frame in (player_stats._fresh_batting(), player_stats._fresh_bowling()):
        for key, image, country, full_name in zip(frame["player"], frame["image_url"], frame["country"], frame["full_name"]):
            if isinstance(full_name, str):
                full_names.setdefault(key, full_name)
            if key in links:
                continue
            pid = by_image.get(_image_key(image)) or by_name.get((_name_key(key), str(country).lower()))
            # Associate-nation players are not in the Dream data: accept a register match only when the name is unique.
            if not pid and len(register_names.get(_name_key(key), [])) == 1:
                pid = register_names[_name_key(key)][0]
            if pid:
                links[key] = pid
    cricinfo_ids = sorted({register[pid] for pid in links.values() if pid in register})
    wiki, espn = _wikidata(cricinfo_ids), _espn_athletes(cricinfo_ids)
    bios = {}
    for key, pid in sorted(links.items()):
        player, cid = by_id.get(pid, {}), register.get(pid)
        extra, cricinfo = wiki.get(cid, {}), espn.get(cid, {})
        bios[key] = {k: v for k, v in {"name": _pick_name(key, extra, cricinfo, full_names.get(key)),
                                       "dob": extra.get("dob") or cricinfo.get("dob"),
                                       "role": ROLE.get(player.get("r")) or cricinfo.get("role"), "cricinfo": cid,
                                       "last_intl": last_intl.get(pid)}.items() if v}
    # Players with no Cricinfo link still get a first name in place of scorecard initials ("SK Patel" -> "Smit Patel").
    for key, full_name in full_names.items():
        if key not in bios and (name := _pick_name(key, {}, {}, full_name)) != player_stats.short_name(key):
            bios[key] = {"name": name}
    return bios


if __name__ == "__main__":
    result = build()
    OUT.write_text(json.dumps(result, ensure_ascii=False, indent=0, sort_keys=True), encoding="utf-8")
    with_dob = sum(1 for bio in result.values() if "dob" in bio)
    keepers = sum(1 for bio in result.values() if bio.get("role") == "Wicketkeeper")
    print(f"Wrote {len(result)} bios to {OUT} ({with_dob} with a birth date, {keepers} wicketkeepers)")
