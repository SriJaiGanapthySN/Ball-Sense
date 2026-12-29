"""Fours: unlimited 4x4 cricket connections puzzles over Test-playing nation players.

Make four groups of four from 16 players (common names only, 12 Test nations). Four misses spell BUST.
Every puzzle is checked so no player in one group accidentally satisfies another group's rule.
"""
import json
from functools import lru_cache
import random
from typing import Literal

from . import daily_game

MAX_MISSES = 4
Difficulty = Literal['easy', 'classic', 'hard', 'expert']
TEST_NATIONS = {"India", "Australia", "England", "New Zealand", "South Africa", "Pakistan",
                "Sri Lanka", "West Indies", "Bangladesh", "Zimbabwe", "Afghanistan", "Ireland"}
FINAL_2024 = {"Rohit Sharma", "Virat Kohli", "Rishabh Pant", "Suryakumar Yadav", "Axar Patel", "Shivam Dube",
              "Hardik Pandya", "Ravindra Jadeja", "Arshdeep Singh", "Kuldeep Yadav", "Jasprit Bumrah"}


@lru_cache(maxsize=1)
def game_players():
    clubs = set()
    for filename in ("ipl_game.json", "league_rosters.json"):
        teams = json.loads(daily_game.DATA.with_name(filename).read_text(encoding="utf8"))["teams"]
        clubs.update(team["name"] for team in teams.values() if team.get("league", "ipl") in {"ipl", "bbl", "sa20"})
    return [{**player, "clubs": [club for club in player.get("clubs") or [] if club in clubs]}
            for player in daily_game._players().values() if player["country"] in TEST_NATIONS]


class FoursError(ValueError):
    """A Fours guess that cannot be scored."""


def _categories() -> list[dict]:
    """Candidate categories with predicates over guess_players.json entries."""
    players = game_players()
    # Prefer recognizable regulars first, then all Test-nation players.
    cats = [{"key": "achievement:2024", "title": "India's 2024 T20 World Cup final XI", "tier": 2,
             "match": lambda player: player["country"] == "India" and player["name"] in FINAL_2024}]

    stats = json.loads(daily_game.DATA.with_name('akinatorStats.json').read_text(encoding='utf8'))
    for competition, thresholds in {
        'Test': (5000, 200, 100), 'ODI': (5000, 150, 150), 'T20I': (1500, 60, 75),
        'IPL': (3000, 100, 100), 'BBL': (1500, 50, 75), 'SA20': (500, 25, 25),
    }.items():
        for metric, minimum in zip(('runs', 'wickets', 'matches'), thresholds):
            values = {pid: lines[competition][metric] for pid, lines in stats.items()
                      if competition in lines and lines[competition][metric] >= minimum}
            cats.append({'key': f'stat:{competition}:{metric}', 'tier': 2,
                         'title': f'{minimum:,}+ {competition} {metric} (Cricsheet)', 'values': values,
                         'match': lambda player, totals=values: player['id'] in totals})

    # 1. Clubs / Franchises with >= 6 players in the dataset
    club_counts: dict[str, int] = {}
    for p in players:
        for c in p.get("clubs") or []:
            club_counts[c] = club_counts.get(c, 0) + 1
    for club, count in sorted(club_counts.items()):
        if count >= 6:
            cats.append({
                "key": f"club:{club}",
                "title": f"Played for {club}",
                "tier": 1,
                "match": lambda p, c=club: c in (p.get("clubs") or []),
            })

    # 2. Country + Role / Batting / Bowling
    for country in sorted({p["country"] for p in players}):
        cats.append({
            "key": f"country-wk:{country}",
            "title": f"{country} wicketkeepers",
            "tier": 0,
            "match": lambda p, c=country: p["country"] == c and p["role"] == "Wicketkeeper",
        })
        cats.append({
            "key": f"country-ar:{country}",
            "title": f"{country} all-rounders",
            "tier": 0,
            "match": lambda p, c=country: p["country"] == c and p["role"] == "All-rounder",
        })
        cats.append({
            "key": f"country-lhb:{country}",
            "title": f"{country} left-handed batters",
            "tier": 2,
            "match": lambda p, c=country: p["country"] == c and p["bats"] == "Left" and p["role"] == "Batter",
        })
        cats.append({
            "key": f"country-pace:{country}",
            "title": f"{country} pace bowlers",
            "tier": 1,
            "match": lambda p, c=country: p["country"] == c and p.get("kind") == "pace" and p["role"] == "Bowler",
        })
        cats.append({
            "key": f"country-spin:{country}",
            "title": f"{country} spin bowlers",
            "tier": 1,
            "match": lambda p, c=country: p["country"] == c and p.get("kind") == "spin" and p["role"] == "Bowler",
        })

    # 3. Specific bowling styles
    for style in (
        "Left-arm orthodox spin",
        "Right-arm leg-spin",
        "Right-arm off-spin",
        "Left-arm wrist-spin",
        "Left-arm fast",
        "Right-arm fast",
    ):
        cats.append({
            "key": f"bowl:{style}",
            "title": f"{style} bowlers",
            "tier": 2,
            "match": lambda p, s=style: p.get("bowls") == s,
        })

    # 4. Trickier cross-cutting traits (tier 3)
    cats.append({
        "key": "lhb-offspin",
        "title": "Left-hand bat, right-arm off-spin",
        "tier": 3,
        "match": lambda p: p["bats"] == "Left" and p.get("bowls") == "Right-arm off-spin",
    })
    cats.append({
        "key": "rhb-leftarm-pace",
        "title": "Right-hand bat, left-arm pace",
        "tier": 3,
        "match": lambda p: p["bats"] == "Right" and p.get("kind") == "pace" and str(p.get("bowls") or "").startswith("Left-arm"),
    })
    cats.append({
        "key": "born-1980s-active",
        "title": "Born in the 1980s",
        "tier": 3,
        "match": lambda p: p.get("born", "")[:3] == "198",
    })
    cats.append({
        "key": "born-2002-plus",
        "title": "Born in 2002 or later",
        "tier": 3,
        "match": lambda p: p.get("born", "")[:4] >= "2002",
    })
    cats.append({
        "key": "wk-left",
        "title": "Left-handed wicketkeepers",
        "tier": 2,
        "match": lambda p: p["role"] == "Wicketkeeper" and p["bats"] == "Left",
    })

    finals = json.loads(daily_game.DATA.with_name('fours_finals.json').read_text(encoding='utf8'))
    for title, ids in finals.items():
        cats.append({'key': f'achievement:{title}', 'title': f'{title} (final XI)', 'tier': 3,
                     'match': lambda player, members=set(ids): player['id'] in members})

    # Keep only categories with at least 4 matching players (preferring pool players)
    valid = []
    for cat in cats:
        matched = [p for p in players if cat["match"](p)]
        if len(matched) >= 4:
            valid.append({**cat, "candidates": matched})
    return valid


@lru_cache(maxsize=1)
def _all_categories() -> list[dict]:
    return _categories()


@lru_cache(maxsize=32)
def puzzle_for(number: int, difficulty: Difficulty = 'classic') -> dict:
    """Rebuild the same board for every guess in a numbered round."""
    seed = f'ballsense-fours-{number}'
    rng = random.Random(seed if difficulty == 'classic' else f'{seed}-{difficulty}')
    cats = list(_all_categories())
    if difficulty == 'classic':
        cats = [cat for cat in cats if not cat['key'].startswith('achievement:') or cat['key'] == 'achievement:2024']
    elif difficulty == 'easy':
        cats = [cat for cat in cats if cat['tier'] <= 1 or cat['key'].startswith('stat:')]
    elif difficulty == 'expert':
        cats = [cat for cat in cats if cat['tier'] >= 2 and not cat['key'].startswith('country-')]
    priority = {'stat': 0}
    if difficulty in ('hard', 'expert'):
        priority['achievement'] = 1

    # Try shuffled category combinations until we find 4 mutually exclusive groups of 4.
    for _ in range(400):
        rng.shuffle(cats)
        cats.sort(key=lambda cat: priority.get(cat['key'].split(':')[0], 2))
        # Try to pick 4 with varied tiers if possible
        chosen: list[dict] = []
        used_ids: set[str] = set()
        for cat in cats:
            if len(chosen) == 4:
                break
            # Avoid picking two categories of the exact same prefix type when we already have one of that kind
            prefix = cat["key"].split(":")[0]
            if any(group['key'].split(':')[0] == prefix for group in chosen):
                continue
            # Candidates not already used AND not matching any already-chosen category
            avail = [
                p for p in cat["candidates"]
                if p["id"] not in used_ids and not any(prev["match"](p) for prev in chosen)
            ]
            # Also ensure none of the already-picked players in `chosen` match this new `cat`
            if any(cat["match"](p) for prev in chosen for p in prev["_picked"]):
                continue
            if len(avail) < 4:
                continue
            # Prefer recognizable pool players first, with a deterministic shuffle
            pool_avail = [p for p in avail if p.get("pool")]
            other_avail = [p for p in avail if not p.get("pool")]
            rng.shuffle(pool_avail)
            rng.shuffle(other_avail)
            # Filter after shuffling so numbered boards that didn't draw Zimbabwe stay the same.
            candidates = pool_avail + other_avail
            if difficulty != 'expert':
                candidates = [p for p in candidates if p["country"] != "Zimbabwe"]
                if len(candidates) < 4:
                    continue
            picked = candidates[:4]
            used_ids.update(p["id"] for p in picked)
            chosen.append({**cat, "_picked": picked})

        if len(chosen) == 4 and priority.keys() <= {cat['key'].split(':')[0] for cat in chosen}:
            chosen.sort(key=lambda c: c["tier"])
            groups = [
                {
                    "id": cat["key"],
                    "title": cat["title"],
                    "tier": idx,
                          **({'values': {player['id']: cat['values'][player['id']] for player in cat['_picked']}}
                              if 'values' in cat else {}),
                    "players": [
                        {"id": p["id"], "name": p["name"], "country": p["country"]}
                        for p in sorted(cat["_picked"], key=lambda x: x["name"])
                    ],
                }
                for idx, cat in enumerate(chosen)
            ]
            board = [pl for g in groups for pl in g["players"]]
            rng.shuffle(board)
            return {"number": number, "difficulty": difficulty, "groups": groups, "board": board}

    raise RuntimeError(f"Could not construct Fours puzzle {number}")


def public_puzzle(number: int, difficulty: Difficulty = 'classic') -> dict:
    p = puzzle_for(number, difficulty)
    return {
        "number": p["number"],
        "difficulty": difficulty,
        "max_misses": MAX_MISSES,
        "players": p["board"],
    }


def check_guess(number: int, guess_ids: list[str], solved_ids: list[str], misses: int,
                difficulty: Difficulty = 'classic') -> dict:
    """Validate one 4-player submission for a numbered round.

    `solved_ids` is the flat list of player IDs from groups the user has already solved;
    `misses` is the number of wrong guesses already made (0..MAX_MISSES-1).
    """
    p = puzzle_for(number, difficulty)
    board_ids = {pl["id"] for pl in p["board"]}
    if len(guess_ids) != 4 or len(set(guess_ids)) != 4:
        raise FoursError("Pick four different players.")
    if not set(guess_ids) <= board_ids:
        raise FoursError("Unknown player in guess.")
    solved_set = set(solved_ids)
    if set(guess_ids) & solved_set:
        raise FoursError("One of those players is already solved.")
    if not 0 <= misses < MAX_MISSES:
        raise FoursError("This game is already over.")

    guess_set = set(guess_ids)
    remaining_groups = [g for g in p["groups"] if not ({pl["id"] for pl in g["players"]} <= solved_set)]
    matched = next((g for g in remaining_groups if {pl["id"] for pl in g["players"]} == guess_set), None)

    if matched:
        finished = len(remaining_groups) == 1
        res = {"correct": True, "one_away": False, "group": matched, "finished": finished}
        if finished:
            res["groups"] = p["groups"]
        return res

    one_away = any(len({pl["id"] for pl in g["players"]} & guess_set) == 3 for g in remaining_groups)
    next_misses = misses + 1
    finished = next_misses >= MAX_MISSES
    res = {"correct": False, "one_away": one_away, "misses": next_misses, "finished": finished}
    if finished:
        res["groups"] = p["groups"]
    return res
