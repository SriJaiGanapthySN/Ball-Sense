"""Builds the Dream XI datasets (frontend/src/lib/dream/<competition>.json) from Cricsheet JSON.

The playable leagues are ipl, bbl and sa20. The historical WPL and international fixtures are also
supported for engine tests. Sources are Cricsheet zips (ODC-BY licence), looked up in dataset/cricsheet/, the repo root
(ipl_json.zip or an extracted ipl_json/ folder) - `--download` fetches any that are missing.

The output holds raw per-phase outcome counts per player-season ("card") plus exact career-style stats
and league base rates. Ratings and the simulation indices are derived from the counts in
frontend/src/lib/dreamModel.js, so the model has a single implementation.

    python -m src.build_dream_data              # every competition whose sources are present
    python -m src.build_dream_data ipl bbl sa20 # playable leagues
    python -m src.build_dream_data --download   # fetch missing Cricsheet zips and the captain lists first
    python -m src.build_dream_data --names-only # refresh player names ("Tim David", not "TH David") in built files

Matches captained per player come from Wikipedia lists (see dream_captains.py), because Cricsheet has no captain data.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import urllib.request
import zipfile
from array import array
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import pandas as pd

from . import build_guess_players, dream_captains

ROOT = Path(__file__).resolve().parent.parent
LEAGUES = json.loads((ROOT / "data" / "leagues.json").read_text(encoding="utf-8"))
RAW_DIR = ROOT / "dataset" / "cricsheet"
OUT_DIR = ROOT / "frontend" / "src" / "lib" / "dream"
CSV_PATH = ROOT / "dataset" / "ball_by_ball_data.csv"
BIOS_PATH = ROOT / "data" / "player_bios.json"
# The IPL quick games read this on the site and in multiplayer Bingo rooms, so it lives with the API data.
STATS_PATH = ROOT / "data" / "ipl_stats.json"
# Bingo milestone tiles: (stat, minimum).
MILESTONES = [["runs", 1000], ["runs", 3000], ["sixes", 50], ["sixes", 100], ["wickets", 50], ["wickets", 100],
              ["fours", 150], ["matches", 75], ["catches", 40], ["fifties", 10], ["highest", 100]]
DOWNLOAD_URL = "https://cricsheet.org/downloads/{}.zip"
IMG_PREFIX = "https://img1.hscicdn.com/image/upload/f_auto,t_ds_square_w_320,q_50/lsci/db/PICTURES/CMS/"
VERSION = 1

# Batting outcome alphabet. Bowling adds wide and no-ball.
OUTCOMES = ["0", "1", "2", "3", "4", "6", "W"]
RUNS_TO_OUTCOME = [0, 1, 2, 3, 4, 4, 5, 5]  # 5 runs (overthrows) fold into 4, 7 into 6
WIDE, NOBALL = 7, 8

KINDS = ["", "bowled", "caught", "caught and bowled", "lbw", "stumped", "hit wicket", "run out",
         "obstructing the field", "retired out", "retired hurt", "retired not out", "timed out",
         "handled the ball", "hit the ball twice"]
KIND_CODE = {kind: code for code, kind in enumerate(KINDS)}
BOWLER_KINDS = {1, 2, 3, 4, 5, 6}  # credited to the bowler
RUN_OUT_KINDS = {7, 8}
NOT_OUT_KINDS = {10, 11}

FORMATS = {
    "T20": {"overs": 20, "phases": [[1, 6], [7, 16], [17, 20]], "main_balls": 12},
    "ODI": {"overs": 50, "phases": [[1, 10], [11, 40], [41, 50]], "main_balls": 30},
    "Test": {"overs": None, "phases": [[1, 20], [21, 80], [81, 9999]], "main_balls": 60},
}

FULL_MEMBERS = {
    "India": "IND", "Australia": "AUS", "England": "ENG", "South Africa": "SA", "New Zealand": "NZ",
    "Pakistan": "PAK", "Sri Lanka": "SL", "Bangladesh": "BAN", "West Indies": "WI", "Zimbabwe": "ZIM", "Ireland": "IRE",
}
NOT_COUNTRIES = {"ICC World XI", "Asia XI", "Africa XI", "Europe XI", "Rest of the World XI", "World XI"}
MIN_TEAM_MATCHES = 3  # a national team needs this many matches in a year to field a roster
MIN_TEAMS = 6  # and a year needs this many such teams to count as a season
ROSTER_SIZE = 16
MIN_CAREER_BALLS = 12  # players below this (bat + bowl, all seasons) are left out unless on a roster
BAT_BUCKETS = 4  # batting position groups used as shrinkage priors; card code k = bowl bucket * BAT_BUCKETS + bat bucket

# franchise key -> (code, names used over the years)
IPL_TEAMS = {
    "csk": ("CSK", ["Chennai Super Kings"]), "mi": ("MI", ["Mumbai Indians"]),
    "kkr": ("KKR", ["Kolkata Knight Riders"]), "rcb": ("RCB", ["Royal Challengers Bangalore", "Royal Challengers Bengaluru"]),
    "rr": ("RR", ["Rajasthan Royals"]), "dc": ("DC", ["Delhi Daredevils", "Delhi Capitals"]),
    "pbks": ("PBKS", ["Kings XI Punjab", "Punjab Kings"]), "srh": ("SRH", ["Sunrisers Hyderabad"]),
    "dch": ("DCH", ["Deccan Chargers"]), "kts": ("KTK", ["Kochi Tuskers Kerala"]),
    "pw": ("PWI", ["Pune Warriors"]), "gl": ("GL", ["Gujarat Lions"]),
    "rps": ("RPS", ["Rising Pune Supergiants", "Rising Pune Supergiant"]),
    "gt": ("GT", ["Gujarat Titans"]), "lsg": ("LSG", ["Lucknow Super Giants"]),
}
BBL_TEAMS = {
    "str": ("STR", ["Adelaide Strikers"]), "hea": ("HEA", ["Brisbane Heat"]),
    "hur": ("HUR", ["Hobart Hurricanes"]), "ren": ("REN", ["Melbourne Renegades"]),
    "sta": ("STA", ["Melbourne Stars"]), "sco": ("SCO", ["Perth Scorchers"]),
    "six": ("SIX", ["Sydney Sixers"]), "thu": ("THU", ["Sydney Thunder"]),
}
SA20_TEAMS = {
    "dsg": ("DSG", ["Durban's Super Giants"]), "jsk": ("JSK", ["Joburg Super Kings"]),
    "mict": ("MICT", ["MI Cape Town"]), "pr": ("PR", ["Paarl Royals"]),
    "pc": ("PC", ["Pretoria Capitals"]), "sec": ("SEC", ["Sunrisers Eastern Cape"]),
}
WPL_TEAMS = {
    "mi": ("MI", ["Mumbai Indians"]), "dc": ("DC", ["Delhi Capitals"]),
    "rcb": ("RCB", ["Royal Challengers Bangalore", "Royal Challengers Bengaluru"]),
    "gg": ("GG", ["Gujarat Giants"]), "upw": ("UPW", ["UP Warriorz"]),
}

COMPETITIONS = {
    "ipl": dict(label=LEAGUES["ipl"]["label"], short="IPL", fmt="T20", gender="male", kind="club",
                sources=["ipl_json"], teams=IPL_TEAMS, countries="male", home=LEAGUES["ipl"]["home"]),
    "bbl": dict(label=LEAGUES["bbl"]["label"], short="BBL", fmt="T20", gender="male", kind="club",
                sources=["bbl_json"], teams=BBL_TEAMS, countries="male", home=LEAGUES["bbl"]["home"], cross_year=True),
    "sa20": dict(label=LEAGUES["sa20"]["label"], short="SA20", fmt="T20", gender="male", kind="club",
                 sources=["sat_json"], teams=SA20_TEAMS, countries="male", home=LEAGUES["sa20"]["home"], cross_year=True),
    "wpl": dict(label="Women's Premier League", short="WPL", fmt="T20", gender="female", kind="club",
                sources=["wpl_json"], teams=WPL_TEAMS, countries="female", home="India"),
    "t20i": dict(label="T20 Internationals", short="T20I", fmt="T20", gender="male", kind="national",
                 sources=["t20s_male_json"]),
    "odi": dict(label="One-Day Internationals", short="ODI", fmt="ODI", gender="male", kind="national",
                sources=["odis_male_json"]),
    "test": dict(label="Test Matches", short="Test", fmt="Test", gender="male", kind="national",
                 sources=["tests_male_json"]),
}
COUNTRY_SOURCES = {"male": ["t20s_male_json", "odis_male_json", "tests_male_json"], "female": ["t20s_female_json"]}

BALL_COLS = ["mid", "inn", "team", "over", "bat", "non", "bowl", "rb", "wd", "nb", "by", "lb", "tot", "nbd", "kind", "out"]


def slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


# ----------------------------------------------------------------------------------------------
# Reading
# ----------------------------------------------------------------------------------------------
def source_path(name: str) -> Path | None:
    for candidate in (RAW_DIR / f"{name}.zip", ROOT / f"{name}.zip", ROOT / name):
        if candidate.exists():
            return candidate
    return None


def download(name: str) -> None:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    target = RAW_DIR / f"{name}.zip"
    print(f"downloading {name} ...", flush=True)
    urllib.request.urlretrieve(DOWNLOAD_URL.format(name), target)


def iter_matches(path: Path):
    """Yields (match id, parsed json) from a Cricsheet zip or an extracted folder."""
    if path.is_dir():
        for file in sorted(path.glob("*.json")):
            yield int(file.stem), json.loads(file.read_text(encoding="utf-8"))
        return
    with zipfile.ZipFile(path) as archive:
        for name in archive.namelist():
            if name.endswith(".json"):
                yield int(Path(name).stem), json.loads(archive.read(name))


def load_countries(gender: str) -> dict[str, str]:
    """Registry id -> national team (most appearances), from the Cricsheet international files."""
    cache = RAW_DIR / f"_countries_{gender}.json"
    if cache.exists():
        return json.loads(cache.read_text(encoding="utf-8"))
    counts: dict[str, Counter] = defaultdict(Counter)
    for name in COUNTRY_SOURCES[gender]:
        path = source_path(name)
        if path is None:
            print(f"  (no {name}: nationalities for {gender} players will be incomplete)")
            continue
        for _, match in iter_matches(path):
            info = match["info"]
            people = info["registry"]["people"]
            for team, players in info["players"].items():
                if team in NOT_COUNTRIES:
                    continue
                for player in players:
                    counts[people[player]][team] += 1
    countries = {pid: tally.most_common(1)[0][0] for pid, tally in counts.items()}
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    cache.write_text(json.dumps(countries), encoding="utf-8")
    return countries


def load_meta() -> pd.DataFrame | None:
    """Full name, hands, role and photo per short name, from the older ball-by-ball CSV (optional)."""
    cache = RAW_DIR / "_player_meta.parquet"
    if cache.exists():
        return pd.read_parquet(cache)
    if not CSV_PATH.exists():
        return None
    print("  reading player metadata from the ball-by-ball CSV (one-off, ~2 min) ...", flush=True)
    rename = {"full name_{}": "full", "country_{}": "country", "batting style_{}": "bat_style",
              "bowling style_{}": "bowl_style", "playing role_{}": "role", "image url_{}": "img"}
    columns = ["striker", "bowler"] + [key.format(side) for key in rename for side in ("striker", "bowler")]
    parts = []
    for chunk in pd.read_csv(CSV_PATH, usecols=columns, chunksize=500_000, low_memory=False):
        for side in ("striker", "bowler"):
            part = chunk[[side] + [key.format(side) for key in rename]].rename(
                columns={side: "name", **{key.format(side): value for key, value in rename.items()}})
            parts.append(part.dropna(subset=["name"]).drop_duplicates("name"))
        parts = [pd.concat(parts).drop_duplicates("name", keep="last")]
    meta = parts[0].set_index("name")
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    meta.to_parquet(cache)
    return meta


class Parsed:
    """Column store for one competition. Players are small ints (`ids` maps registry id -> int)."""

    def __init__(self, spec: dict):
        self.spec = spec
        self.ids: dict[str, int] = {}
        self.names: dict[int, str] = {}
        self.team_key: dict[str, str] = {}
        if spec["kind"] == "club":
            for key, (_, names) in spec["teams"].items():
                for name in names:
                    self.team_key[name] = key
        self.team_names: dict[str, dict[int, str]] = defaultdict(dict)
        self.cols = {name: array("i") for name in BALL_COLS}
        self.matches: list[dict] = []
        self.lineup: list[tuple] = []
        self.fielding: list[tuple] = []
        self.batpos: list[tuple] = []
        self.innings: list[tuple] = []
        self.pom: list[tuple] = []
        self.skipped_multi_wicket = 0

    def key_of(self, name: str) -> str | None:
        if self.spec["kind"] == "club":
            if name not in self.team_key:
                raise ValueError(f"Unknown {self.spec['short']} team name {name!r}: add it to the franchise map")
            return self.team_key[name]
        return slug(name) if name in FULL_MEMBERS else None

    def pid(self, registry: dict, name: str) -> int:
        hexid = registry[name]
        found = self.ids.get(hexid)
        if found is None:
            found = self.ids[hexid] = len(self.ids)
            self.names[found] = name
        return found

    def add_match(self, mid: int, data: dict) -> None:
        info = data["info"]
        if info.get("gender") != self.spec["gender"]:
            return
        keys = [self.key_of(team) for team in info["teams"]]
        if None in keys:
            return
        date = info["dates"][0]
        year = int(date[:4])
        # A December fixture and its January final belong to the same BBL/SA20 season.
        season = str(info.get("season", ""))
        if self.spec.get("cross_year") and "/" in season:
            year = int(season.split("/")[0]) + 1
        for team, key in zip(info["teams"], keys):
            self.team_names[key][year] = team
        registry = info["registry"]["people"]
        team_index = dict(zip(info["teams"], keys))
        outcome = info.get("outcome", {})
        winner_name = outcome.get("winner") or outcome.get("eliminator") or outcome.get("bowl_out") or ""
        by = outcome.get("by", {})
        event = info.get("event") or {}
        toss = info.get("toss", {})
        self.matches.append(dict(
            mid=mid, date=date, year=year, stage=event.get("stage") or "", no=event.get("match_number") or 0,
            t1=keys[0], t2=keys[1], winner=team_index.get(winner_name, ""), result=outcome.get("result", ""),
            method=outcome.get("method", ""), by_runs=by.get("runs", 0), by_wkts=by.get("wickets", 0),
            by_inn=by.get("innings", 0), toss_winner=team_index.get(toss.get("winner"), ""),
            toss_decision=toss.get("decision", ""), overs=info.get("overs") or 0, venue=info.get("venue", ""),
            city=info.get("city", "")))
        for name in info.get("player_of_match", []):
            self.pom.append((mid, self.pid(registry, name)))
        for team, players in info["players"].items():
            for name in players:
                self.lineup.append((mid, self.pid(registry, name), team_index[team]))
        cols = self.cols
        inning_number = 0
        for inning in data["innings"]:
            if inning.get("super_over"):
                continue
            inning_number += 1
            team = team_index[inning["team"]]
            team_code = keys.index(team)
            seen: dict[int, int] = {}
            runs = wickets = legal = 0
            for over in inning["overs"]:
                number = over["over"]
                for ball in over["deliveries"]:
                    batter = self.pid(registry, ball["batter"])
                    non_striker = self.pid(registry, ball["non_striker"])
                    bowler = self.pid(registry, ball["bowler"])
                    for player in (batter, non_striker):
                        if player not in seen:
                            seen[player] = len(seen) + 1
                    extras = ball.get("extras") or {}
                    ball_runs = ball["runs"]
                    wicket_list = ball.get("wickets") or []
                    kind, out = 0, -1
                    if wicket_list:
                        first = wicket_list[0]
                        kind = KIND_CODE[first["kind"]]
                        out = self.pid(registry, first["player_out"])
                        self.skipped_multi_wicket += len(wicket_list) - 1
                        for wicket in wicket_list:
                            code = KIND_CODE[wicket["kind"]]
                            if code == 3:
                                self.fielding.append((mid, bowler, "ct"))
                            for fielder in wicket.get("fielders", []):
                                if fielder.get("substitute"):
                                    continue
                                slot = {2: "ct", 5: "st", 7: "ro"}.get(code)
                                if slot:
                                    self.fielding.append((mid, self.pid(registry, fielder["name"]), slot))
                    for column, value in zip(BALL_COLS, (
                            mid, inning_number, team_code, number, batter, non_striker, bowler, ball_runs["batter"],
                            extras.get("wides", 0), extras.get("noballs", 0), extras.get("byes", 0),
                            extras.get("legbyes", 0), ball_runs["total"], int(bool(ball_runs.get("non_boundary"))),
                            kind, out)):
                        cols[column].append(value)
                    runs += ball_runs["total"]
                    if out >= 0 and kind not in NOT_OUT_KINDS:
                        wickets += 1
                    legal += not (extras.get("wides") or extras.get("noballs"))
            for player, position in seen.items():
                self.batpos.append((mid, inning_number, player, position, team))
            self.innings.append((mid, inning_number, team, runs, wickets, legal, int(bool(inning.get("declared")))))


def parse_competition(cid: str) -> Parsed:
    spec = COMPETITIONS[cid]
    parsed = Parsed(spec)
    for name in spec["sources"]:
        path = source_path(name)
        if path is None:
            raise FileNotFoundError(f"{name}.zip not found; run with --download")
        for mid, data in iter_matches(path):
            parsed.add_match(mid, data)
    return parsed


# ----------------------------------------------------------------------------------------------
# Tables
# ----------------------------------------------------------------------------------------------
def phase_of(over0: np.ndarray, phases: list[list[int]]) -> np.ndarray:
    uppers = [high for _, high in phases]
    return np.minimum(np.searchsorted(uppers, over0 + 1, side="left"), len(uppers) - 1)


def ball_frame(parsed: Parsed, phases) -> pd.DataFrame:
    frame = pd.DataFrame({name: np.frombuffer(column, dtype=np.int32) for name, column in parsed.cols.items()})
    year_of = pd.Series({m["mid"]: m["year"] for m in parsed.matches})
    frame["year"] = frame["mid"].map(year_of).astype(np.int32)
    frame["ph"] = phase_of(frame["over"].to_numpy(), phases)
    frame["legal"] = (frame["wd"] == 0) & (frame["nb"] == 0)
    frame["wkb"] = frame["kind"].isin(BOWLER_KINDS)  # bowler-credited dismissal
    frame["cat"] = np.where(frame["wkb"], 6, np.take(RUNS_TO_OUTCOME, np.minimum(frame["rb"], 7)))
    frame["bcat"] = np.where(frame["wkb"], 6, np.where(frame["wd"] > 0, WIDE, np.where(frame["nb"] > 0, NOBALL, frame["cat"])))
    return frame


def eligible_teams(matches: pd.DataFrame, kind: str) -> dict[int, set[str]]:
    """Teams that can field a roster in a year. National sides need MIN_TEAM_MATCHES matches that year."""
    long = pd.concat([matches[["year", "t1"]].rename(columns={"t1": "team"}), matches[["year", "t2"]].rename(columns={"t2": "team"})])
    counts = long.groupby(["year", "team"]).size()
    if kind == "national":
        counts = counts[counts >= MIN_TEAM_MATCHES]
    out: dict[int, set[str]] = defaultdict(set)
    for (year, team) in counts.index:
        out[int(year)].add(team)
    return dict(out)


def count_tensor(frame: pd.DataFrame, player: str, cat: str, width: int, cards: pd.MultiIndex, phases: int) -> np.ndarray:
    grouped = frame.groupby([player, "year", "ph", cat]).size()
    out = np.zeros((len(cards), phases, width), dtype=np.int32)
    if grouped.empty:
        return out
    index = grouped.index.to_frame(index=False)
    rows = cards.get_indexer(pd.MultiIndex.from_arrays([index[player], index["year"]]))
    assert (rows >= 0).all(), "every counted player-season must have a card"
    np.add.at(out, (rows, index["ph"].to_numpy(), index[cat].to_numpy()), grouped.to_numpy())
    return out


def batting_innings(frame: pd.DataFrame) -> pd.DataFrame:
    faced = frame[frame["wd"] == 0]
    faced = faced.assign(four=((faced["rb"] == 4) & (faced["nbd"] == 0)).astype(int), six=(faced["rb"] == 6).astype(int))
    inns = faced.groupby(["mid", "inn", "bat"], as_index=False).agg(
        runs=("rb", "sum"), balls=("rb", "size"), fours=("four", "sum"), sixes=("six", "sum"), year=("year", "first"))
    inns = inns.rename(columns={"bat": "pid"})
    # Batters who only stood at the non-striker's end still count an innings.
    crease = pd.concat([frame[["mid", "inn", "bat", "year"]].rename(columns={"bat": "pid"}),
                        frame[["mid", "inn", "non", "year"]].rename(columns={"non": "pid"})]).drop_duplicates(["mid", "inn", "pid"])
    inns = crease.merge(inns.drop(columns="year"), on=["mid", "inn", "pid"], how="left").fillna(0)
    dismissed = frame.loc[(frame["out"] >= 0) & ~frame["kind"].isin(NOT_OUT_KINDS), ["mid", "inn", "out"]].rename(columns={"out": "pid"})
    dismissed = dismissed.drop_duplicates()
    dismissed["is_out"] = 1
    inns = inns.merge(dismissed, on=["mid", "inn", "pid"], how="left")
    inns["is_out"] = inns["is_out"].fillna(0).astype(int)
    return inns


def batting_stats(inns: pd.DataFrame) -> pd.DataFrame:
    inns = inns.assign(
        not_out=1 - inns["is_out"], fifty=((inns["runs"] >= 50) & (inns["runs"] < 100)).astype(int),
        hundred=(inns["runs"] >= 100).astype(int), duck=((inns["runs"] == 0) & (inns["is_out"] == 1)).astype(int))
    ordered = inns.sort_values(["pid", "year", "runs", "not_out"], ascending=[True, True, False, False])
    best = ordered.drop_duplicates(["pid", "year"]).set_index(["pid", "year"])
    grouped = inns.groupby(["pid", "year"]).agg(
        inns=("runs", "size"), no=("not_out", "sum"), runs=("runs", "sum"), balls=("balls", "sum"),
        fours=("fours", "sum"), sixes=("sixes", "sum"), fifties=("fifty", "sum"), hundreds=("hundred", "sum"), ducks=("duck", "sum"))
    grouped["hs"] = best["runs"]
    grouped["hsno"] = best["not_out"]
    return grouped.astype(int)


def bowling_stats(frame: pd.DataFrame) -> pd.DataFrame:
    work = frame.assign(conceded=frame["rb"] + frame["wd"] + frame["nb"], wk=frame["wkb"].astype(int), lg=frame["legal"].astype(int))
    inns = work.groupby(["mid", "inn", "bowl"], as_index=False).agg(
        balls=("lg", "sum"), runs=("conceded", "sum"), wkts=("wk", "sum"), year=("year", "first"))
    overs = work.groupby(["mid", "inn", "over", "bowl"], as_index=False).agg(lg=("lg", "sum"), conceded=("conceded", "sum"), year=("year", "first"))
    overs["maiden"] = ((overs["lg"] == 6) & (overs["conceded"] == 0)).astype(int)
    maidens = overs.groupby(["bowl", "year"])["maiden"].sum()
    best = inns.sort_values(["bowl", "year", "wkts", "runs"], ascending=[True, True, False, True]).drop_duplicates(["bowl", "year"]).set_index(["bowl", "year"])
    inns = inns.assign(w3=(inns["wkts"] >= 3).astype(int), w5=(inns["wkts"] >= 5).astype(int))
    grouped = inns.groupby(["bowl", "year"]).agg(
        inns=("runs", "size"), balls=("balls", "sum"), runs=("runs", "sum"), wkts=("wkts", "sum"), w3=("w3", "sum"), w5=("w5", "sum"))
    grouped["bbw"] = best["wkts"]
    grouped["bbr"] = best["runs"]
    grouped["maidens"] = maidens
    grouped.index = grouped.index.set_names(["pid", "year"])
    return grouped.astype(int)


# ----------------------------------------------------------------------------------------------
# League rates and results
# ----------------------------------------------------------------------------------------------
def _normalise(counts: np.ndarray, prior: np.ndarray | None, strength: float) -> np.ndarray:
    """Counts [phase, outcome] -> per-phase rates, pulled towards `prior` rates by `strength` balls."""
    total = counts.sum(axis=-1, keepdims=True)
    base = counts if prior is None else counts + strength * prior
    denominator = total + (0 if prior is None else strength)
    return base / np.maximum(denominator, 1e-9)


def league_rates(years: list[int], bat_counts: np.ndarray, bowl_counts: np.ndarray, card_years: np.ndarray,
                 bat_bucket: np.ndarray, bowl_bucket: np.ndarray) -> dict:
    """Per-season base rates: everybody (L*) and per-bucket priors (P*), smoothed towards pooled rates."""
    pooled_bat = _normalise(bat_counts.sum(axis=0), None, 0)
    pooled_bowl = _normalise(bowl_counts.sum(axis=0), None, 0)
    out = {}
    for year in years:
        mask = card_years == year
        entry = {
            "lb": _normalise(bat_counts[mask].sum(axis=0), pooled_bat, 500),
            "lw": _normalise(bowl_counts[mask].sum(axis=0), pooled_bowl, 500),
        }
        entry["pb"] = np.stack([
            _normalise(bat_counts[mask & (bat_bucket == k)].sum(axis=0), entry["lb"], 300) for k in range(BAT_BUCKETS)])
        entry["pw"] = np.stack([
            _normalise(bowl_counts[mask & (bowl_bucket == k)].sum(axis=0), entry["lw"], 300) for k in range(2)])
        out[year] = entry
    return out


def state_modifiers(frame: pd.DataFrame, bat_ok: pd.Series, card_index: pd.MultiIndex, bat_bucket: np.ndarray,
                    years: list[int], rates: dict) -> list:
    """How batting outcome rates move with wickets lost (0-2, 3-5, 6-9), beyond what the batter's position group
    already explains: observed / expected counts per [phase][wickets bucket][outcome], pooled over seasons."""
    work = frame[bat_ok]
    # Wickets lost before each delivery, counted over the full innings order (frame is in delivery order).
    all_out = ((frame["kind"] > 0) & ~frame["kind"].isin(NOT_OUT_KINDS)).astype(int)
    lost = (all_out.groupby([frame["mid"], frame["inn"]]).cumsum() - all_out).loc[work.index]
    bucket_of = bat_bucket[card_index.get_indexer(pd.MultiIndex.from_arrays([work["bat"], work["year"]]))]
    year_index = pd.Index(years).get_indexer(work["year"])
    expected_table = np.stack([rates[year]["pb"] for year in years])  # [year, bucket, phase, outcome]
    expected = expected_table[year_index, bucket_of, work["ph"].to_numpy()]  # [deliveries, outcome]
    wl = np.minimum(lost.to_numpy() // 3, 2)
    ph = work["ph"].to_numpy()
    cat = work["cat"].to_numpy()
    table = np.ones((3, 3, 7))
    for p in range(3):
        for w in range(3):
            pick = (ph == p) & (wl == w)
            if pick.sum() < 200:
                continue
            observed = np.bincount(cat[pick], minlength=7)
            table[p, w] = (observed + 5) / (expected[pick].sum(axis=0) + 5)
    return np.round(table, 3).tolist()


def standings(matches: pd.DataFrame, innings: pd.DataFrame, kind: str, fmt: str) -> dict[int, list]:
    """Real tables per season: [team, P, W, L, T, N, Pts, NRR] (N = no results, or draws in Tests)."""
    tables = {}
    league = matches[matches["stage"] == ""] if kind == "club" else matches
    by_match = {mid: group for mid, group in innings.groupby("mid")}
    for year, season in league.groupby("year"):
        rows: dict[str, dict] = defaultdict(lambda: dict(p=0, w=0, l=0, t=0, n=0, rs=0.0, of=0.0, rc=0.0, ob=0.0))
        for match in season.itertuples():
            teams = (match.t1, match.t2)
            for team in teams:
                rows[team]["p"] += 1
            tied_result = match.result == "tie"
            if match.winner:
                loser = match.t2 if match.winner == match.t1 else match.t1
                rows[match.winner]["w"] += 1
                rows[loser]["l"] += 1
                if tied_result:
                    rows[match.winner]["t"] += 1
                    rows[loser]["t"] += 1
            else:
                for team in teams:
                    rows[team]["n"] += 1
                    rows[team]["t"] += int(tied_result)
            if fmt == "Test" or match.method == "D/L" or match.mid not in by_match:
                continue
            for inning in by_match[match.mid].itertuples():
                limit = match.overs or 20
                overs = limit if inning.wkts >= 10 else inning.legal / 6
                bat = rows[inning.team]
                bowl = rows[match.t2 if inning.team == match.t1 else match.t1]
                bat["rs"] += inning.runs
                bat["of"] += overs
                bowl["rc"] += inning.runs
                bowl["ob"] += overs
        table = []
        for team, r in rows.items():
            if fmt == "Test":
                points = 12 * r["w"] + 6 * r["t"] + 4 * r["n"]
                nrr = None
            else:
                points = 2 * r["w"] + r["n"]
                nrr = round(r["rs"] / r["of"] - r["rc"] / r["ob"], 3) if r["of"] and r["ob"] else 0.0
            table.append([team, r["p"], r["w"], r["l"], r["t"], r["n"], points, nrr])
        table.sort(key=lambda row: (-row[6], -(row[7] or 0), -row[2]))
        tables[int(year)] = table
    return tables


def real_stats(frame: pd.DataFrame, matches: pd.DataFrame, innings: pd.DataFrame, fmt: str) -> dict[int, dict]:
    """Reference numbers per season used for calibration and the Seasons view."""
    out = {}
    year_of = matches.set_index("mid")["year"]
    full = innings.assign(year=innings["mid"].map(year_of))
    normal = matches[matches["method"] != "D/L"].set_index("mid")
    for year, group in frame.groupby("year"):
        legal = group[group["legal"]]
        balls = len(legal)
        entry = {"balls": int(balls), "m": int(group["mid"].nunique())}
        entry["rr"] = [round(float(group.loc[group["ph"] == p, "tot"].sum() / max((legal["ph"] == p).sum(), 1) * 6), 3) for p in range(3)]
        entry["bnd"] = round(float(((legal["rb"] == 4) | (legal["rb"] == 6)).mean()), 4)
        entry["dot"] = round(float((legal["tot"] == 0).mean()), 4)
        entry["six"] = round(float((legal["rb"] == 6).mean()), 4)
        season_innings = full[full["year"] == year]
        wickets = float(season_innings["wkts"].sum())
        entry["wpi"] = round(wickets / max(len(season_innings), 1), 3)
        entry["bpw"] = round(balls / max(wickets, 1), 2)
        first = season_innings[season_innings["inn"] == 1]
        entry["avg1"] = round(float(first["runs"].mean()), 2) if len(first) else 0
        decided = matches[(matches["year"] == year) & (matches["winner"] != "") & (matches["method"] != "D/L")]
        chase = []
        draws = len(matches[(matches["year"] == year) & (matches["result"] == "draw")])
        if fmt == "Test":
            entry["draw"] = round(draws / max(len(matches[matches["year"] == year]), 1), 4)
            result = matches[(matches["year"] == year) & (matches["winner"] != "")]
            # Share of decisive results the side batting last wins by wickets: how hard fourth-innings chases are.
            entry["chase"] = round(float((result["by_wkts"] > 0).mean()), 4) if len(result) else None
        else:
            bat_first = {mid: team for mid, _, team, *_ in innings[innings["inn"] == 1].itertuples(index=False)}
            for match in decided.itertuples():
                first_team = bat_first.get(match.mid)
                if first_team is not None:
                    chase.append(first_team != match.winner)
            entry["chase"] = round(float(np.mean(chase)), 4) if chase else None
            tosses = matches[(matches["year"] == year) & (matches["toss_decision"] != "")]
            entry["tossbat"] = round(float((tosses["toss_decision"] == "bat").mean()), 4) if len(tosses) else None
        out[int(year)] = entry
    return out


# ----------------------------------------------------------------------------------------------
# Players
# ----------------------------------------------------------------------------------------------
# The name-indexed CSV can match an overseas namesake or miss an overseas player entirely.
# Use the IPL profile for the exact Cricsheet ID, including no photo when there is no match.
IPL_PROFILES = {
    "12314277": {"c": "India", "r": "BOWL", "h": "L", "bs": "Left arm Fast medium"},
    "9ca68676": {"c": "Afghanistan", "r": "BOWL", "h": "R", "bs": "Right arm Offbreak"},
    "c33d8116": {"c": "India", "r": "BOWL", "h": "L", "bs": "Left arm Medium fast",
                 "img": "https://a.espncdn.com/i/headshots/cricket/players/full/1132005.png"},
    "28c78fb3": {"c": "India", "r": "BAT", "h": "L", "bs": "Right arm Medium", "f": "Harpreet Singh Bhatia",
                 "img": "https://a.espncdn.com/i/headshots/cricket/players/full/340854.png"},
}


def role_of(career: dict, meta_role: str | None, keeper: bool, fmt: str) -> str:
    if keeper:
        return "WK"
    if meta_role:
        lowered = meta_role.lower()
        if "allrounder" in lowered:
            return "AR"
        if "bowler" in lowered:
            return "BOWL"
        return "BAT"
    matches = max(career["m"], 1)
    bowls = career["bowl_balls"] / matches
    bats = career["bat_balls"] / matches
    main = FORMATS[fmt]["main_balls"]
    if bowls >= main * 0.5 and bats >= main * 0.4 and career["pos"] <= 7:
        return "AR"
    return "BOWL" if bowls >= main * 0.5 else "BAT"


def short_style(text) -> str:
    return "" if not isinstance(text, str) else text.strip()


def build_players(parsed: Parsed, pids: set[int], career: dict[int, dict], keepers: set[int], country_of: dict[str, str],
                  meta: pd.DataFrame | None, fmt: str, team_country: dict[int, str]) -> dict:
    hex_of = {value: key for key, value in parsed.ids.items()}
    players = {}
    for pid in sorted(pids, key=lambda p: hex_of[p]):
        name = parsed.names[pid]
        hexid = hex_of[pid]
        if parsed.spec["short"] == "IPL" and hexid in IPL_PROFILES:
            players[hexid] = {"n": name, **IPL_PROFILES[hexid]}
            continue
        row = meta.loc[name] if meta is not None and name in meta.index else None
        country = team_country.get(pid) or country_of.get(hexid)
        if not country and row is not None and isinstance(row["country"], str):
            country = row["country"]
        entry = {"n": name, "c": country or parsed.spec.get("home", "")}
        keeper = pid in keepers or (row is not None and isinstance(row["role"], str) and "keeper" in row["role"].lower())
        entry["r"] = role_of(career[pid], row["role"] if row is not None and isinstance(row["role"], str) else None, keeper, fmt)
        if row is not None:
            full = row["full"] if isinstance(row["full"], str) else ""
            if full and full != name:
                entry["f"] = full
            style = row["bat_style"] if isinstance(row["bat_style"], str) else ""
            if style:
                entry["h"] = "L" if style.lower().startswith("left") else "R"
            bowl = short_style(row["bowl_style"])
            if bowl:
                entry["bs"] = bowl
            image = row["img"] if isinstance(row["img"], str) else ""
            if image:
                entry["img"] = image[len(IMG_PREFIX):] if image.startswith(IMG_PREFIX) else image
        players[hexid] = entry
    return players


def rounded(array_like, places=4):
    return np.round(np.asarray(array_like, dtype=float), places).tolist()


# ----------------------------------------------------------------------------------------------
# Assembly
# ----------------------------------------------------------------------------------------------
def build(cid: str, meta: pd.DataFrame | None = None, parsed: Parsed | None = None, countries: dict | None = None) -> dict:
    spec = COMPETITIONS[cid]
    fmt = FORMATS[spec["fmt"]]
    phases = fmt["phases"]
    parsed = parsed or parse_competition(cid)
    if countries is None:
        countries = load_countries(spec["countries"]) if spec["kind"] == "club" else {}
    matches = pd.DataFrame(parsed.matches)
    eligible = eligible_teams(matches, spec["kind"])
    frame = ball_frame(parsed, phases)
    innings = pd.DataFrame(parsed.innings, columns=["mid", "inn", "team", "runs", "wkts", "legal", "declared"])
    year_of = matches.set_index("mid")["year"]
    bat_ok = frame["legal"] | frame["wkb"]
    inns = batting_innings(frame)
    inns["year"] = inns["mid"].map(year_of)
    bat_stats = batting_stats(inns)
    bowl_stats = bowling_stats(frame)

    lineup = pd.DataFrame(parsed.lineup, columns=["mid", "pid", "team"]).drop_duplicates(["mid", "pid"])
    fielding = pd.DataFrame(parsed.fielding, columns=["mid", "pid", "slot"])
    fielding["year"] = fielding["mid"].map(year_of)
    fielding_stats = fielding.groupby(["pid", "year", "slot"]).size().unstack("slot", fill_value=0).reindex(columns=["ct", "st", "ro"], fill_value=0)
    involved = pd.concat([
        frame[["mid", "bat"]].rename(columns={"bat": "pid"}), frame[["mid", "non"]].rename(columns={"non": "pid"}),
        frame[["mid", "bowl"]].rename(columns={"bowl": "pid"}), fielding[["mid", "pid"]]]).drop_duplicates()
    appearances = involved.merge(lineup, on=["mid", "pid"], how="left")
    appearances["year"] = appearances["mid"].map(year_of)
    appearances = appearances[appearances["team"].notna()]
    matches_played = appearances.groupby(["pid", "year"]).size().rename("m")
    pom = pd.DataFrame(parsed.pom, columns=["mid", "pid"])
    pom["year"] = pom["mid"].map(year_of)
    pom_count = pom.groupby(["pid", "year"]).size().rename("pm")
    batpos = pd.DataFrame(parsed.batpos, columns=["mid", "inn", "pid", "pos", "team"])
    batpos["year"] = batpos["mid"].map(year_of)
    avg_pos = batpos.groupby(["pid", "year"])["pos"].mean().rename("o")

    # Card table: every (player, year) with any action.
    card_index = (bat_stats.index.union(bowl_stats.index).union(fielding_stats.index).union(matches_played.index).union(pom_count.index))
    card_index.names = ["pid", "year"]
    cards = pd.DataFrame(index=card_index)
    for part in (bat_stats.add_prefix("s_"), bowl_stats.add_prefix("x_"), fielding_stats.add_prefix("f_"), matches_played, pom_count, avg_pos):
        cards = cards.join(part, how="left")
    cards = cards.fillna(0)
    bat_counts = count_tensor(frame[bat_ok], "bat", "cat", 7, card_index, 3)
    bowl_counts = count_tensor(frame, "bowl", "bcat", 9, card_index, 3)

    # Bucket codes: batting position group (1-3, 4-6, 7-9, 10-11) and bowling workload group (main, part-time).
    pos = cards["o"].to_numpy()
    has_bat = bat_counts.sum(axis=(1, 2)) > 0
    bat_bucket = np.where(~has_bat | (pos == 0), 3, np.select([pos <= 3, pos <= 6, pos <= 9], [0, 1, 2], 3))
    workload = cards["x_balls"].to_numpy() / np.maximum(cards["m"].to_numpy(), 1)
    bowl_bucket = np.where(workload >= fmt["main_balls"], 0, 1)

    card_years = card_index.get_level_values("year").to_numpy()
    season_years = sorted(set(matches["year"]))
    rates = league_rates(season_years, bat_counts, bowl_counts, card_years, bat_bucket, bowl_bucket)
    wickets_in_hand = state_modifiers(frame, bat_ok, card_index, bat_bucket, season_years, rates)

    # Keep players with enough balls overall, plus roster regulars.
    pid_level = card_index.get_level_values("pid").to_numpy()
    total_balls = pd.Series(bat_counts.sum(axis=(1, 2)) + bowl_counts.sum(axis=(1, 2)), index=card_index).groupby(level="pid").sum()
    roster_rows = appearances.groupby(["team", "year", "pid"]).size().rename("apps").reset_index()
    roster_rows = roster_rows[[team in eligible.get(int(year), ()) for team, year in zip(roster_rows["team"], roster_rows["year"])]]
    roster_rows = roster_rows.sort_values(["team", "year", "apps"], ascending=[True, True, False])
    roster_rows["rank"] = roster_rows.groupby(["team", "year"]).cumcount()
    roster_rows = roster_rows[roster_rows["rank"] < ROSTER_SIZE]
    regulars = set(roster_rows["pid"])
    keep_pids = {pid for pid, balls in total_balls.items() if balls >= MIN_CAREER_BALLS} | regulars
    keep_mask = np.isin(pid_level, list(keep_pids))

    # Career aggregates for roles.
    bat_total = pd.Series(bat_counts.sum(axis=(1, 2)), index=card_index).groupby(level="pid").sum()
    bowl_total = pd.Series(bowl_counts.sum(axis=(1, 2)), index=card_index).groupby(level="pid").sum()
    matches_total = cards["m"].groupby(level="pid").sum()
    pos_total = (cards["o"] * cards["m"]).groupby(level="pid").sum() / matches_total.clip(lower=1)
    career = {int(pid): dict(m=int(matches_total[pid]), bat_balls=int(bat_total[pid]), bowl_balls=int(bowl_total[pid]), pos=float(pos_total[pid]))
              for pid in matches_total.index}
    keepers = set(fielding.loc[fielding["slot"] == "st", "pid"])
    team_country: dict[int, str] = {}
    if spec["kind"] == "national":
        home = appearances.groupby("pid")["team"].agg(lambda s: s.value_counts().index[0])
        names = {slug(name): name for name in FULL_MEMBERS}
        team_country = {int(pid): names[team] for pid, team in home.items()}
    players = build_players(parsed, keep_pids, career, keepers, countries, meta, spec["fmt"], team_country)

    hex_of = {value: key for key, value in parsed.ids.items()}
    cards_out = {}
    s_cols = ["s_inns", "s_no", "s_runs", "s_balls", "s_hs", "s_hsno", "s_fours", "s_sixes", "s_fifties", "s_hundreds", "s_ducks"]
    x_cols = ["x_inns", "x_balls", "x_runs", "x_wkts", "x_bbw", "x_bbr", "x_w3", "x_w5", "x_maidens"]
    f_cols = ["f_ct", "f_st", "f_ro"]
    values = {col: cards[col].to_numpy().astype(int) for col in s_cols + x_cols + f_cols + ["m", "pm"]}
    for i, (pid, year) in enumerate(card_index):
        if not keep_mask[i]:
            continue
        card: dict = {"m": int(values["m"][i])}
        if values["pm"][i]:
            card["pm"] = int(values["pm"][i])
        if has_bat[i]:
            card["o"] = round(float(pos[i]), 1)
            card["b"] = bat_counts[i].ravel().tolist()
        if values["s_inns"][i]:
            card["s"] = [int(values[col][i]) for col in s_cols]
        if bowl_counts[i].sum():
            card["w"] = bowl_counts[i].ravel().tolist()
        if values["x_inns"][i]:
            card["x"] = [int(values[col][i]) for col in x_cols]
        if any(values[col][i] for col in f_cols):
            card["f"] = [int(values[col][i]) for col in f_cols]
        card["k"] = int(bowl_bucket[i] * BAT_BUCKETS + bat_bucket[i])
        cards_out[f"{hex_of[pid]}:{year}"] = card

    rosters = {}
    for (team, year), group in roster_rows.groupby(["team", "year"]):
        entries = []
        for row in group.itertuples():
            position = avg_pos.get((row.pid, year))
            entries.append([hex_of[row.pid], int(row.apps), int(round(float(position) * 10)) if position is not None and not np.isnan(position) else 0])
        rosters[f"{team}:{year}"] = entries

    captains = {}
    if cid not in ("bbl", "sa20"):
        captains, _ = dream_captains.captain_counts(cid, players, cards_out, rosters)
    tables = standings(matches, innings, spec["kind"], spec["fmt"])
    reals = real_stats(frame, matches, innings, spec["fmt"])
    finals = matches[matches["stage"] == "Final"].set_index("year")
    last_year = max(season_years)
    seasons = {}
    for year in season_years:
        group = matches[matches["year"] == year]
        teams = sorted(eligible.get(year, ()))
        entry = {"m": int(len(group)), "teams": teams, "ok": spec["kind"] == "club" or len(teams) >= MIN_TEAMS,
                 "table": tables.get(year, []), "real": reals.get(year, {})}
        if spec["kind"] == "club":
            final = finals.loc[year] if year in finals.index else None
            entry["partial"] = final is None
            if spec.get("cross_year") and final is None:
                entry["ok"] = False
            if final is not None and final["winner"]:
                entry["champ"] = final["winner"]
                entry["runner"] = final["t2"] if final["winner"] == final["t1"] else final["t1"]
        entry["base"] = {
            "lb": rounded(rates[year]["lb"]), "lw": rounded(rates[year]["lw"]),
            "pb": rounded(rates[year]["pb"]), "pw": rounded(rates[year]["pw"]),
        }
        seasons[str(year)] = entry

    teams_out = {}
    for key, by_year in parsed.team_names.items():
        in_data = sorted(year for year in by_year if year in set(season_years))
        if not in_data:
            continue
        names = {}
        previous = None
        for year in in_data:
            if by_year[year] != previous:
                names[str(year)] = by_year[year]
                previous = by_year[year]
        code = spec["teams"][key][0] if spec["kind"] == "club" else FULL_MEMBERS[by_year[in_data[-1]]]
        teams_out[key] = {"n": by_year[in_data[-1]], "c": code, "names": names, "first": in_data[0], "last": in_data[-1]}

    pooled = frame[frame["wkb"]]["kind"].value_counts(normalize=True)
    dismissals = [round(float(pooled.get(code, 0)), 4) for code in (1, 2, 4, 3, 5, 6)]
    legal = frame[frame["legal"]]
    run_out = [round(float(((g["kind"].isin(RUN_OUT_KINDS))).mean()), 5) for _, g in legal.groupby("ph")]
    bye_events = legal[((legal["by"] + legal["lb"]) > 0) & (legal["rb"] == 0)]
    dots = legal[(legal["rb"] == 0) & ~legal["wkb"]]
    leg_bye = [round(float(len(bye_events[bye_events["ph"] == p]) / max(len(dots[dots["ph"] == p]), 1)), 4) for p in range(3)]
    bye_runs = bye_events["by"] + bye_events["lb"]
    bye_dist = [round(float((bye_runs == 1).mean()), 3), round(float((bye_runs == 2).mean()), 3), round(float((bye_runs >= 3).mean()), 3)] if len(bye_events) else [1, 0, 0]
    toss = matches[matches["toss_decision"] != ""]

    return {
        "version": VERSION, "id": cid, "label": spec["label"], "short": spec["short"], "kind": spec["kind"],
        "format": spec["fmt"], "gender": spec["gender"], "overs": fmt["overs"], "phases": phases,
        "mainBalls": fmt["main_balls"],
        "source": {"provider": "Cricsheet (ODC-BY)", "matches": int(len(matches)), "from": str(matches["date"].min()),
                   "to": str(matches["date"].max()), "lastYear": int(last_year)},
        "fields": {"s": [c[2:] for c in s_cols], "x": [c[2:] for c in x_cols], "f": [c[2:] for c in f_cols]},
        "league": {"dismissals": dismissals, "runOut": run_out, "legBye": leg_bye, "byeRuns": bye_dist, "wicketsInHand": wickets_in_hand,
                   "tossBat": round(float((toss["toss_decision"] == "bat").mean()), 3) if len(toss) else 0.5},
        "teams": teams_out, "seasons": seasons, "players": players, "cards": cards_out, "rosters": rosters,
        "captains": dict(sorted(captains.items(), key=lambda item: -item[1])),
    }


def ipl_game_stats(parsed: Parsed, data: dict) -> dict:
    """Keep the quick games independent of the ratings engine and the draft's 16-player cutoff."""
    years = {match["mid"]: match["year"] for match in parsed.matches}
    lineups = defaultdict(dict)
    for mid, pid, team in parsed.lineup:
        lineups[pid][mid] = team

    totals = defaultdict(Counter)
    fields = data["fields"]
    for key, card in data["cards"].items():
        stats = totals[key.partition(":")[0]]
        bat = dict(zip(fields["s"], card.get("s", [])))
        for stat in ("runs", "sixes", "fours", "fifties"):
            stats[stat] += bat.get(stat, 0)
        stats["highest"] = max(stats["highest"], bat.get("hs", 0))
        stats["wickets"] += dict(zip(fields["x"], card.get("x", []))).get("wkts", 0)
        stats["catches"] += dict(zip(fields["f"], card.get("f", []))).get("ct", 0)

    players = []
    for pid, player in data["players"].items():
        matches = lineups[parsed.ids[pid]]
        seasons = [years[mid] for mid in matches]
        name = re.sub(r" \(\d+\)$", "", player["n"])
        players.append({
            "id": pid, "name": name, "full": player.get("f", name), "country": player["c"], "role": player["r"],
            "img": player.get("img"), "clubs": sorted(set(matches.values())), "matches": len(matches),
            "first": min(seasons), "last": max(seasons), **totals[pid],
        })
    clubs = [{"id": key, "label": team["c"], "name": team["n"]} for key, team in data["teams"].items()]
    return {"through": data["source"]["to"], "clubs": clubs, "milestones": MILESTONES, "players": players}


def write(cid: str, data: dict) -> Path:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    target = OUT_DIR / f"{cid}.json"
    target.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    return target


def write_stats(stats: dict) -> None:
    STATS_PATH.write_text(json.dumps(stats, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")


def add_player_profiles(players: dict) -> None:
    """Join on Cricsheet IDs, not initials: namesakes can bat with different hands."""
    register = build_guess_players.load_register()
    ids = {pid: register[pid] for pid in players if pid in register}
    profiles = build_guess_players.espn_players(sorted(set(ids.values())))
    roles = {"Wicketkeeper": "WK", "Batter": "BAT", "Bowler": "BOWL", "All-rounder": "AR"}
    for pid, athlete in ids.items():
        profile = profiles.get(athlete)
        if not profile:
            continue
        player = players[pid]
        hand = build_guess_players.batting_hand(profile.get("bat"))
        if hand:
            player["h"] = hand[0]
        role = build_guess_players.position_role(profile.get("position"))
        if role and player["r"] != "WK":
            player["r"] = roles[role]
        if profile.get("photo") and not player.get("img"):
            player["img"] = profile["photo"]
    print(f"  matched {len(profiles)} public profiles for {len(players)} players")


def add_common_names(players: dict) -> None:
    """Show players as fans know them ("Tim David", not Cricsheet's "TH David"), via their Cricinfo id.

    Names come from data/player_bios.json, then ESPNcricinfo (cached). A name two players would share keeps
    Cricsheet's form, so namesakes stay apart.
    """
    register = build_guess_players.load_register()
    try:
        bios = json.loads(BIOS_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        bios = {}
    known = {bio["cricinfo"]: bio["name"] for bio in bios.values() if bio.get("cricinfo") and bio.get("name")}
    missing = sorted({register[pid] for pid in players if pid in register and register[pid] not in known})
    if missing:
        known |= {cid: p["name"] for cid, p in build_guess_players.espn_players(missing).items() if p and p.get("name")}
    names = {pid: known.get(register.get(pid)) or player["n"] for pid, player in players.items()}
    taken = Counter(names.values())
    renamed = 0
    for pid, name in names.items():
        if taken[name] == 1 and players[pid]["n"] != name:
            players[pid]["n"] = name
            renamed += 1
    print(f"  common names: renamed {renamed} of {len(players)} players")


def rename_existing(cid: str) -> None:
    """Apply common names to an already built dataset, without re-reading Cricsheet."""
    path = OUT_DIR / f"{cid}.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    add_common_names(data["players"])
    write(cid, data)
    if cid == "ipl" and STATS_PATH.exists():
        stats = json.loads(STATS_PATH.read_text(encoding="utf-8"))
        for player in stats["players"]:
            player["name"] = re.sub(r" \(\d+\)$", "", data["players"][player["id"]]["n"])
        write_stats(stats)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("competitions", nargs="*", choices=list(COMPETITIONS), help="default: all with sources present")
    parser.add_argument("--download", action="store_true", help="fetch missing Cricsheet zips first")
    parser.add_argument("--no-meta", action="store_true", help="skip the optional CSV player metadata")
    parser.add_argument("--names-only", action="store_true", help="only refresh player names in the built files")
    args = parser.parse_args(argv)
    wanted = args.competitions or list(COMPETITIONS)
    if args.names_only:
        for cid in wanted:
            if (OUT_DIR / f"{cid}.json").exists():
                print(f"renaming {cid} ...", flush=True)
                rename_existing(cid)
        return 0
    needs_captains = bool(set(wanted) - {"wpl", "bbl", "sa20"})
    needed = {name for cid in wanted for name in COMPETITIONS[cid]["sources"]}
    for cid in wanted:
        if COMPETITIONS[cid]["kind"] == "club":
            needed |= set(COUNTRY_SOURCES[COMPETITIONS[cid]["countries"]])
    if args.download:
        for name in sorted(needed):
            if source_path(name) is None:
                download(name)
        if needs_captains and not dream_captains.load():
            print("fetching captain lists from Wikipedia ...", flush=True)
            dream_captains.fetch()
    if needs_captains and not dream_captains.load():
        print("note: no captain lists (matches captained will be empty); run `python -m src.dream_captains` or add --download")
    meta = None if args.no_meta else load_meta()
    for cid in wanted:
        if any(source_path(name) is None for name in COMPETITIONS[cid]["sources"]):
            print(f"skip {cid}: sources missing (use --download)")
            continue
        print(f"building {cid} ...", flush=True)
        parsed = parse_competition(cid) if cid == "ipl" else None
        data = build(cid, meta, parsed)
        add_common_names(data["players"])
        if parsed is not None:
            write_stats(ipl_game_stats(parsed, data))
        if args.download and cid in ("bbl", "sa20"):
            add_player_profiles(data["players"])
        target = write(cid, data)
        print(f"  {target.relative_to(ROOT)}  {target.stat().st_size / 1e6:.2f} MB  "
              f"{len(data['players'])} players, {len(data['cards'])} cards, {len(data['seasons'])} seasons")
    return 0


if __name__ == "__main__":
    sys.exit(main())
