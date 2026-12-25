"""Builds data/player_bios.json: the everyday name, date of birth and playing role for each player in the
ball-by-ball stats, so the site can say "Jos Buttler, wicketkeeper, 36" instead of "JC Buttler (ENG), batter".

Offline, run once after the data changes (needs internet):  python -m src.build_player_bios

Chain: stats player -> Dream XI player (same Cricinfo photo, or same name and country) -> Cricsheet id
-> Cricsheet register -> ESPNcricinfo id -> Wikidata (common name, birth date). Roles come from the Dream XI
data, which marks wicketkeepers from real keeping records. Wikidata content is CC0.
"""
import csv
import io
import json
import re
import time
import urllib.parse
import urllib.request
from pathlib import Path

from . import player_stats

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "player_bios.json"
DREAM_DIR = ROOT / "frontend" / "src" / "lib" / "dream"
# International data first: a player's international role wins over a league one.
DREAM_ORDER = ("odi", "t20i", "test", "ipl", "wpl")
REGISTER_URL = "https://cricsheet.org/register/people.csv"
WIKIDATA_URL = "https://query.wikidata.org/sparql"
USER_AGENT = "Ballsense/1.0 (https://github.com/SriJaiGanapthySN/Ball-Sense; player bios build)"
ROLE = {"WK": "Wicketkeeper", "BAT": "Batter", "BOWL": "Bowler", "AR": "All-rounder"}


def _fetch(url: str, timeout: int = 90) -> bytes:
    return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": USER_AGENT}), timeout=timeout).read()


def _image_key(url) -> str | None:
    found = re.search(r"(\d+/\d+(?:\.\d+)?\.(?:png|jpg|jpeg))", str(url or ""))
    return found.group(1) if found else None


def _name_key(name: str) -> str:
    return re.sub(r"[^a-z]", "", re.sub(r"\s*\([^)]*\)\s*$", "", str(name)).lower())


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
    """ESPNcricinfo id -> {"name", "dob"}, queried in batches."""
    found: dict[str, dict] = {}
    for start in range(0, len(cricinfo_ids), 400):
        batch = " ".join(f'"{cid}"' for cid in cricinfo_ids[start:start + 400])
        query = f"""SELECT ?cid ?label ?alt ?dob WHERE {{
          VALUES ?cid {{ {batch} }}
          ?p wdt:P2697 ?cid .
          OPTIONAL {{ ?p rdfs:label ?label FILTER(LANG(?label) = "en") }}
          OPTIONAL {{ ?p skos:altLabel ?alt FILTER(LANG(?alt) = "en") }}
          OPTIONAL {{ ?p wdt:P569 ?dob }}
        }}"""
        payload = json.loads(_fetch(f"{WIKIDATA_URL}?{urllib.parse.urlencode({'query': query, 'format': 'json'})}"))
        for row in payload["results"]["bindings"]:
            entry = found.setdefault(row["cid"]["value"], {})
            if "label" in row:
                entry.setdefault("name", row["label"]["value"])
            if "alt" in row:
                entry.setdefault("aliases", set()).add(row["alt"]["value"])
            if "dob" in row:
                entry.setdefault("dob", row["dob"]["value"][:10])
        time.sleep(1)  # be polite to the public endpoint
    return found


def _everyday_name(extra: dict, key: str) -> str | None:
    """The name fans use. Wikidata's label is sometimes the formal one ("Mohammad Babar Azam") with the familiar one
    as an alias ("Babar Azam"), so take the shortest candidate of two or more words that still ends with the
    scorecard surname. Requiring the surname keeps nicknames out."""
    if not extra.get("name"):
        return None
    clean = lambda text: re.sub(r"\s*\(.*\)$", "", text).strip()
    label = clean(extra["name"])
    surname = re.sub(r"[^a-z]", "", re.sub(r"\s*\([^)]*\)$", "", key).split()[-1].lower())
    candidates = [label] + [clean(alias) for alias in sorted(extra.get("aliases", ()))]
    fits = [name for name in candidates
            if len(name.split()) >= 2 and re.sub(r"[^a-z]", "", name.split()[-1].lower()) == surname]
    return min(fits, key=lambda name: (len(name.split()), name != label)) if fits else label


def build() -> dict:
    by_id, by_image, by_name, last_intl = _dream_players()
    register, register_names = _register()
    links: dict[str, str] = {}  # stats player key -> cricsheet id
    for frame in (player_stats._fresh_batting(), player_stats._fresh_bowling()):
        for key, image, country in zip(frame["player"], frame["image_url"], frame["country"]):
            if key in links:
                continue
            pid = by_image.get(_image_key(image)) or by_name.get((_name_key(key), str(country).lower()))
            # Associate-nation players are not in the Dream data: accept a register match only when the name is unique.
            if not pid and len(register_names.get(_name_key(key), [])) == 1:
                pid = register_names[_name_key(key)][0]
            if pid:
                links[key] = pid
    wiki = _wikidata(sorted({register[pid] for pid in links.values() if pid in register}))
    bios = {}
    for key, pid in sorted(links.items()):
        player, cid = by_id.get(pid, {}), register.get(pid)
        extra = wiki.get(cid, {}) if cid else {}
        name = _everyday_name(extra, key) or player.get("n") or re.sub(r"\s*\([^)]*\)$", "", key)
        bios[key] = {k: v for k, v in {"name": name, "dob": extra.get("dob"), "role": ROLE.get(player.get("r")), "cricinfo": cid,
                                       "last_intl": last_intl.get(pid)}.items() if v}
    return bios


if __name__ == "__main__":
    result = build()
    OUT.write_text(json.dumps(result, ensure_ascii=False, indent=0, sort_keys=True), encoding="utf-8")
    with_dob = sum(1 for bio in result.values() if "dob" in bio)
    keepers = sum(1 for bio in result.values() if bio.get("role") == "Wicketkeeper")
    print(f"Wrote {len(result)} bios to {OUT} ({with_dob} with a birth date, {keepers} wicketkeepers)")
