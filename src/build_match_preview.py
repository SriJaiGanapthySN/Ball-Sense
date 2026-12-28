"""Build data/match_preview.json from local Cricsheet archives: T20 player ratings, venue pars and defended totals.

Run: python -m src.build_match_preview   (needs dataset/cricsheet/*.zip and people.csv; see src.build_dream_data --download)
"""
import csv
import json
import math
from collections import defaultdict
from datetime import date
from pathlib import Path
from zipfile import ZipFile

from src.match_preview import bat_first_win, projected, side, team_key, venue_key

ROOT = Path(__file__).resolve().parents[1]
ARCHIVES = ROOT / 'dataset' / 'cricsheet'
SINCE = '2023-01-01'
CALIBRATE_FROM = '2026-01-01'
# shortcut: runs a wicket is worth in the powerplay, middle and death overs; rough T20 values, not fitted.
WICKET_RUNS = (7, 6, 3)
SHRINK_BAT, SHRINK_BOWL = 100, 120
BOWLER_KINDS = {'bowled', 'caught', 'lbw', 'stumped', 'caught and bowled', 'hit wicket'}
NOT_OUT = {'retired hurt', 'retired not out'}
EVENTS = {'Big Bash League': 'BBL', 'Indian Premier League': 'IPL', 'SA20': 'SA20', "Women's Premier League": 'WPL'}
BUCKETS = {'m': (150, 170, 190, 210), 'f': (110, 130, 150, 170)}


def phase(over: int) -> int:
    return 0 if over < 6 else 1 if over < 15 else 2


def parse(match: dict) -> dict | None:
    info = match['info']
    if info.get('match_type') not in ('T20', 'IT20') or info.get('overs') != 20 or info.get('balls_per_over', 6) != 6:
        return None
    innings = [inning for inning in match.get('innings', []) if not inning.get('super_over')][:2]
    if not innings:
        return None
    registry = info.get('registry', {}).get('people', {})
    pid = lambda name: registry.get(name, name)  # noqa: E731
    gender = 'f' if info.get('gender') == 'female' else 'm'
    players = {}
    for team, names in info.get('players', {}).items():
        for name in names:
            players[pid(name)] = {'team': team, 'bat': [[0, 0, 0] for _ in range(3)], 'bowl': [[0, 0, 0] for _ in range(3)],
                                  'pos': None, 'sixes': 0}
    blank = lambda: {'team': None, 'bat': [[0, 0, 0] for _ in range(3)], 'bowl': [[0, 0, 0] for _ in range(3)], 'pos': None, 'sixes': 0}  # noqa: E731
    totals, legal = [], []
    for inning in innings:
        order, total, balls = [], 0, 0
        for over in inning['overs']:
            p = phase(over['over'])
            for ball in over['deliveries']:
                for name in (ball['batter'], ball['non_striker']):
                    if name not in order:
                        order.append(name)
                extras = ball.get('extras', {})
                runs = ball['runs']
                total += runs['total']
                batter = players.setdefault(pid(ball['batter']), blank())
                bowler = players.setdefault(pid(ball['bowler']), blank())
                if 'wides' not in extras:
                    batter['bat'][p][0] += 1
                    batter['bat'][p][1] += runs['batter']
                    batter['sixes'] += runs['batter'] == 6 and not runs.get('non_boundary')
                if 'wides' not in extras and 'noballs' not in extras:
                    bowler['bowl'][p][0] += 1
                    balls += 1
                bowler['bowl'][p][1] += runs['total'] - extras.get('byes', 0) - extras.get('legbyes', 0)
                for wicket in ball.get('wickets', []):
                    if wicket['kind'] not in NOT_OUT:
                        players.setdefault(pid(wicket['player_out']), blank())['bat'][p][2] += 1
                    if wicket['kind'] in BOWLER_KINDS:
                        bowler['bowl'][p][2] += 1
        for position, name in enumerate(order, 1):
            players.setdefault(pid(name), blank())['pos'] = position
        totals.append(total)
        legal.append(balls)
    outcome = info.get('outcome', {})
    teams = info.get('teams', [])
    return {
        'date': info['dates'][0], 'gender': gender, 'venue': venue_key(info.get('venue')),
        'comp': EVENTS.get(info.get('event', {}).get('name')) or ((('Women' if gender == 'f' else 'Men') + ' T20I') if info.get('team_type') == 'international' else None),
        'teams': teams, 'first': innings[0]['team'], 'totals': totals, 'legal': legal, 'winner': outcome.get('winner'),
        'decided': len(innings) == 2 and bool(outcome.get('winner')) and not outcome.get('method') and 'result' not in outcome,
        'players': players,
    }


def load() -> list[dict]:
    matches = {}
    for archive in sorted(ARCHIVES.glob('*_json.zip')):
        if any(skip in archive.name for skip in ('odis', 'tests')):
            continue
        with ZipFile(archive) as zipped:
            for filename in zipped.namelist():
                if filename.endswith('.json') and filename not in matches:
                    parsed = parse(json.loads(zipped.read(filename)))
                    if parsed:
                        matches[filename] = parsed
    return sorted(matches.values(), key=lambda match: match['date'])


def ratings(matches: list[dict], since: str, until: str) -> dict:
    """Per-player phase ratings from matches in [since, until): runs a ball above the average of that match's
    competition (so a BBL batter is measured against BBL bowling), shrunk towards zero for small samples."""
    window = [match for match in matches if since <= match['date'] < until]
    context = lambda match: match['comp'] or f"{match['gender']}:other"  # noqa: E731
    base = defaultdict(lambda: [[0, 0, 0] for _ in range(6)])
    for match in window:
        for line in match['players'].values():
            for p in range(3):
                for k in range(3):
                    base[context(match)][p][k] += line['bat'][p][k]
                    base[context(match)][p + 3][k] += line['bowl'][p][k]
    rates = {key: [(row[1] / max(row[0], 1), row[2] / max(row[0], 1)) for row in rows] for key, rows in base.items()}
    raw = defaultdict(lambda: {'bat': [[0, 0, 0] for _ in range(3)], 'bowl': [[0, 0, 0] for _ in range(3)], 'bat_value': [0.0] * 3,
                               'bowl_value': [0.0] * 3, 'inns': 0, 'pos': 0, 'apps': 0, 'g': 'm', 'teams': defaultdict(int)})
    for match in window:
        rate = rates[context(match)]
        for player_id, line in match['players'].items():
            row = raw[player_id]
            row['g'] = match['gender']
            row['apps'] += 1
            if line['team']:
                row['teams'][team_key(line['team'])] += 1
            if line['pos']:
                row['inns'] += 1
                row['pos'] += line['pos']
            for p in range(3):
                balls, runs, outs = line['bat'][p]
                row['bat_value'][p] += (runs - rate[p][0] * balls) - WICKET_RUNS[p] * (outs - rate[p][1] * balls)
                balls, runs, wickets = line['bowl'][p]
                row['bowl_value'][p] += (rate[p + 3][0] * balls - runs) + WICKET_RUNS[p] * (wickets - rate[p + 3][1] * balls)
                for k in range(3):
                    row['bat'][p][k] += line['bat'][p][k]
                    row['bowl'][p][k] += line['bowl'][p][k]
    rated = {}
    for player_id, row in raw.items():
        bat = [row['bat_value'][p] / (row['bat'][p][0] + SHRINK_BAT) for p in range(3)]
        bowl = [row['bowl_value'][p] / (row['bowl'][p][0] + SHRINK_BOWL) for p in range(3)]
        bpi = [row['bat'][p][0] / row['inns'] if row['inns'] else 0 for p in range(3)]
        bpm = [row['bowl'][p][0] / row['apps'] for p in range(3)]
        bowl_balls = sum(row['bowl'][p][0] for p in range(3))
        rated[player_id] = {
            'g': row['g'], 'bat': bat, 'bowl': bowl, 'bpi': bpi, 'bpm': bpm,
            'pos': row['pos'] / row['inns'] if row['inns'] else 9,
            'bat_game': sum(bat[p] * bpi[p] for p in range(3)),
            'bowl_four': sum(bowl[p] * row['bowl'][p][0] for p in range(3)) / bowl_balls * 24 if bowl_balls else 0,
            'tot': [sum(row['bat'][p][1] for p in range(3)), sum(row['bat'][p][0] for p in range(3)), sum(row['bat'][p][2] for p in range(3)),
                    sum(row['bowl'][p][1] for p in range(3)), bowl_balls, sum(row['bowl'][p][2] for p in range(3))],
            'teams': dict(sorted(row['teams'].items(), key=lambda item: -item[1])[:3]),
        }
    return rated


def calibrate(matches: list[dict]) -> tuple[float, float, dict]:
    """Fit the spread (sigma) and batting-first advantage on matches the ratings never saw."""
    prior = ratings(matches, SINCE, CALIBRATE_FROM)
    empty = {'bat': [0] * 3, 'bowl': [0] * 3, 'bpi': [0] * 3, 'bpm': [0] * 3}
    cases = []
    for match in matches:
        if match['date'] < CALIBRATE_FROM or not match['decided'] or len(match['teams']) != 2:
            continue
        first = match['first']
        second = next(team for team in match['teams'] if team != first)
        xi = {team: [prior.get(player_id, empty) for player_id, line in match['players'].items() if line['team'] == team] for team in (first, second)}
        if min(len(players) for players in xi.values()) < 11:
            continue
        (bat_a, bowl_a), (bat_b, bowl_b) = side(xi[first]), side(xi[second])
        cases.append((projected(0, bat_a, bowl_b) - projected(0, bat_b, bowl_a), match['winner'] == first))
    best = None
    for sigma in range(10, 61):
        for half in range(-20, 21):
            loss = -sum(math.log(max(1e-9, p if won else 1 - p)) for diff, won in cases for p in [bat_first_win(diff, sigma, half / 2)])
            if best is None or loss < best[0]:
                best = (loss, sigma, half / 2)
    loss, sigma, bat_first = best
    base_rate = sum(won for _, won in cases) / len(cases)
    coin = -sum(math.log(base_rate if won else 1 - base_rate) for _, won in cases)
    correct = sum((bat_first_win(diff, sigma, bat_first) >= 0.5) == won for diff, won in cases)
    return sigma, bat_first, {'matches': len(cases), 'accuracy': round(correct / len(cases), 3),
                              'log_loss': round(loss / len(cases), 4), 'baseline_log_loss': round(coin / len(cases), 4), 'from': CALIBRATE_FROM}


def build() -> dict:
    matches = load()
    sigma, bat_first, validation = calibrate(matches)
    rated = ratings(matches, SINCE, '9999')
    latest = matches[-1]['date']
    year_ago = f'{int(latest[:4]) - 1}{latest[4:]}'
    form, count, recent = defaultdict(list), defaultdict(int), defaultdict(int)
    for match in matches:
        for player_id, line in match['players'].items():
            count[player_id] += 1
            recent[player_id] += match['date'] >= year_ago
            form[player_id].append(line)
    cricinfo = {}
    with open(ARCHIVES / 'people.csv', encoding='utf-8') as handle:
        for row in csv.DictReader(handle):
            for key in ('key_cricinfo', 'key_cricinfo_2', 'key_cricinfo_3'):
                if row[key]:
                    cricinfo[row[key]] = row['identifier']
    players = {}
    for espn_id, player_id in cricinfo.items():
        if player_id not in rated:
            continue
        last = form[player_id][-10:]
        sums = [sum(sum(line['bat'][p][k] for p in range(3)) for line in last) for k in (1, 0)]
        bowling = [sum(sum(line['bowl'][p][k] for p in range(3)) for line in last) for k in (2, 0, 1)]
        outs = sum(sum(line['bat'][p][2] for p in range(3)) for line in last)
        row = rated[player_id]
        players[espn_id] = {
            **{key: [round(value, 3) for value in row[key]] for key in ('bat', 'bowl', 'bpi', 'bpm')},
            'g': row['g'], 'pos': round(row['pos'], 1), 'bat_game': round(row['bat_game'], 1), 'bowl_four': round(row['bowl_four'], 1),
            'tot': row['tot'], 'teams': row['teams'], 'n': count[player_id], 'recent': recent[player_id],
            'form': [sums[0], sums[1], sum(line['sixes'] for line in last), outs, *bowling, len(last)],
        }

    recent = [match for match in matches if match['date'] >= SINCE and len(match['totals']) == 2]
    venues = defaultdict(list)
    comps = defaultdict(list)
    for match in recent:
        venues[f"{match['gender']}:{match['venue']}"].append(match['totals'][0])
        defended = match['winner'] == match['first']
        for label in filter(None, (match['comp'], ('Women' if match['gender'] == 'f' else 'Men') + ' T20')):
            comps[label].append((match['gender'], match['totals'][0], defended, match['decided'],
                                 match['totals'][0] - match['totals'][1] if defended else 120 - match['legal'][1]))
    comp_rows = {}
    for label, rows in comps.items():
        edges = BUCKETS[rows[0][0]]
        names = [f'Under {edges[0]}'] + [f'{low}-{high - 1}' for low, high in zip(edges, edges[1:])] + [f'{edges[-1]}+']
        buckets = [[name, 0, 0] for name in names]
        for _, total, defended, decided, _ in rows:
            if decided:
                bucket = buckets[sum(total >= edge for edge in edges)]
                bucket[1] += defended
                bucket[2] += 1
        runs = sorted(margin for _, _, defended, decided, margin in rows if decided and defended)
        balls = sorted(margin for _, _, defended, decided, margin in rows if decided and not defended)
        comp_rows[label] = {'par': round(sum(row[1] for row in rows) / len(rows), 1), 'n': len(rows), 'buckets': buckets,
                            'margin_runs': runs[len(runs) // 2] if runs else 20, 'balls_left': balls[len(balls) // 2] if balls else 8}
    return {
        'since': SINCE, 'updated': matches[-1]['date'], 'sigma': sigma, 'bat_first': bat_first, 'validation': validation,
        'players': players, 'comps': comp_rows,
        'venues': {key: [round(sum(totals) / len(totals), 1), len(totals)] for key, totals in venues.items() if key.split(':')[1]},
    }


if __name__ == '__main__':
    reference = build()
    assert reference['validation']['log_loss'] < reference['validation']['baseline_log_loss'], reference['validation']
    assert {'Men T20', 'Women T20', 'BBL', 'IPL', 'Men T20I', 'Women T20I'} <= set(reference['comps'])
    assert reference['comps']['Men T20I']['n'] > 500, reference['comps']['Men T20I']
    (ROOT / 'data' / 'match_preview.json').write_text(json.dumps(reference, separators=(',', ':')), encoding='utf-8')
    print(len(reference['players']), 'players;', reference['validation'], 'sigma', reference['sigma'], 'bat_first', reference['bat_first'], 'built', date.today())
