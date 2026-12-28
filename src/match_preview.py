"""Pre-match preview for a live-feed T20: projected totals, win chances, a safe-total table and each side's case.

Ratings come from data/match_preview.json (built by src.build_match_preview from Cricsheet). A rating is runs above
an average player in the same phase, counting a wicket as a fixed number of runs, and shrunk towards average for
players with few balls.
"""
import json
import math
import re
from functools import lru_cache
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / 'data' / 'match_preview.json'
PHASES = (('Powerplay', 'Overs 1-6', 6), ('Middle', 'Overs 7-15', 9), ('Death', 'Overs 16-20', 5))
_COMPS = (('big bash', 'BBL'), ('indian premier league', 'IPL'), ('sa20', 'SA20'), ("women's premier league", 'WPL'))
# Expected balls per innings in each phase (batting) and per match (bowling) for players with no Cricsheet record.
_ROLE_WEIGHTS = {'batter': ([4, 6, 2], [0, 0, 0]), 'allrounder': ([1, 4, 3], [4, 8, 4]), 'bowler': ([0, 0.3, 1], [8, 10, 6])}


def venue_key(name: str | None) -> str:
    return re.sub(r'[^a-z0-9]', '', (name or '').split(',')[0].casefold())


def team_key(name: str | None) -> str:
    return re.sub(r'\s+women$', '', (name or '').strip(), flags=re.I).casefold()


def side(players: list[dict]) -> tuple[list[float], list[float]]:
    """Runs a ball above average for an XI in each phase: (batting, bowling). Positive bowling means runs saved."""
    bat, bowl = [], []
    for phase in range(3):
        for weights, ratings, out in (('bpi', 'bat', bat), ('bpm', 'bowl', bowl)):
            total = sum(player[weights][phase] for player in players)
            out.append(sum(player[weights][phase] * player[ratings][phase] for player in players) / total if total else 0.0)
    return bat, bowl


def edges(batting: list[float], bowling: list[float]) -> list[float]:
    """Runs an over above par in each phase when this batting side faces that bowling side."""
    return [6 * (batting[phase] - bowling[phase]) for phase in range(3)]


def projected(par: float, batting: list[float], bowling: list[float]) -> float:
    return par + sum(edge * overs for edge, (_, _, overs) in zip(edges(batting, bowling), PHASES))


def phi(value: float) -> float:
    return 0.5 * (1 + math.erf(value / math.sqrt(2)))


def bat_first_win(diff: float, sigma: float, bat_first: float) -> float:
    """Chance the side batting first wins when it is `diff` runs stronger on paper."""
    return phi((diff + bat_first) / sigma)


@lru_cache(maxsize=1)
def reference() -> dict:
    return json.loads(DATA.read_text(encoding='utf-8'))


def _overs(balls: int) -> str:
    return f'{balls // 6}.{balls % 6}' if balls % 6 else str(balls // 6)


def _role(text: str | None) -> str:
    text = (text or '').casefold()
    return 'allrounder' if 'allrounder' in text else 'bowler' if 'bowler' in text else 'batter'


def _player(entry: dict, data: dict) -> dict:
    rated = data['players'].get(str(entry.get('id')))
    bpi, bpm = _ROLE_WEIGHTS[_role(entry.get('role'))]
    base = {'bat': [0, 0, 0], 'bowl': [0, 0, 0], 'bpi': bpi, 'bpm': bpm, 'pos': {'batter': 4, 'allrounder': 6, 'bowler': 9}[_role(entry.get('role'))],
            'bat_game': 0, 'bowl_four': 0, 'tot': [0, 0, 0, 0, 0, 0], 'form': None, 'n': 0, 'teams': {}}
    return {**base, **(rated or {}), 'id': entry.get('id'), 'name': entry['name'], 'role': entry.get('role'), 'headshot': entry.get('headshot'),
            'captain': bool(entry.get('captain')), 'keeper': bool(entry.get('keeper')), 'known': bool(rated)}


def _xi(squad: list[dict], team: str, data: dict) -> tuple[list[dict], bool]:
    players = [_player(entry, data) for entry in squad]
    starters = [player for player, entry in zip(players, squad) if entry.get('starter')]
    # BBL and IPL name a 12th player (X-factor / impact sub), so an announced XI can have more than 11 starters.
    if len(starters) >= 11:
        return starters, True
    # Before the toss: the 11 squad players with the most T20s in the last year (new signings count), then most games for this side.
    key = team_key(team)
    players.sort(key=lambda player: (-player.get('recent', 0), -player['teams'].get(key, 0)))
    return players[:11], False


def _form_line(player: dict, kind: str) -> str:
    runs, balls, sixes, outs, wickets, bowl_balls, bowl_runs, matches = player['form']
    if kind == 'bat':
        return f"{runs} runs, SR {runs / max(balls, 1) * 100:.0f}, {sixes} sixes in the last {matches}. Rated {player['bat_game']:+.1f} runs a game with the bat."
    return f"{wickets} wkts, econ {bowl_runs / max(bowl_balls, 1) * 6:.2f} in the last {matches}. Rated {player['bowl_four']:+.1f} runs a game with the ball."


def _form_detail(player: dict, kind: str) -> str:
    runs, balls, sixes, outs, wickets, bowl_balls, bowl_runs, matches = player['form']
    rating = player['bat_game'] if kind == 'bat' else player['bowl_four']
    quality = f"{abs(rating):.1f} runs {'better' if rating >= 0 else 'worse'} than an average {'batter' if kind == 'bat' else 'bowler over four overs'}"
    if kind == 'bat':
        return f"{player['name']} is rated {quality} and made {runs} runs at a strike rate of {runs / max(balls, 1) * 100:.1f} with {sixes} sixes in his last {matches} T20 matches."
    return f"{player['name']} is rated {quality} and took {wickets} wickets at an economy of {bowl_runs / max(bowl_balls, 1) * 6:.2f} in his last {matches} T20 matches."


def _standouts(xi: list[dict], photo) -> list[dict]:
    batters = [player for player in sorted(xi, key=lambda player: player['pos'])[:7] if player['tot'][1] >= 60 and player['form']]
    bowlers = [player for player in xi if player['tot'][4] >= 120 and sum(player['bpm']) >= 12 and player['form']]
    picks = []
    if batters:
        picks.append(('Batting standout', 'bat', max(batters, key=lambda player: player['bat_game'])))
    if bowlers:
        picks.append(('Bowling standout', 'bowl', max(bowlers, key=lambda player: player['bowl_four'])))
    weak = [(player['bat_game'], 'Batting weakness', 'bat', player) for player in batters]
    weak += [(player['bowl_four'], 'Bowling weakness', 'bowl', player) for player in bowlers]
    if weak and (worst := min(weak, key=lambda row: row[0]))[0] <= -1:
        picks.append(worst[1:])
    return [{'label': label, 'kind': kind, 'name': player['name'], 'photo': photo(player),
             'line': _form_line(player, kind), 'detail': _form_detail(player, kind)} for label, kind, player in picks]


def _comp(series: str | None, international: bool, women: bool, data: dict) -> str:
    gender = 'Women' if women else 'Men'
    label = next((label for text, label in _COMPS if text in (series or '').casefold()), None)
    label = label or (f'{gender} T20I' if international else None)
    return label if label in data['comps'] and data['comps'][label]['n'] >= 40 else f'{gender} T20'


def build_preview(match: dict, squads: dict[str, list[dict]], photo=lambda player: None) -> dict:
    """Preview for a normalized live-feed match and its ESPN squads ({team: [{id, name, role, starter, ...}]})."""
    data = reference()
    names = match['teams']
    if len(names) != 2 or not all(squads.get(name) for name in names):
        raise ValueError('Squads are not published yet.')
    xis, confirmed = zip(*(_xi(squads[name], name, data) for name in names))
    women = any(re.search(r'\bwomen\b', name, re.I) for name in names) or sum(player.get('g') == 'f' for xi in xis for player in xi) > 11
    comp = _comp(match.get('series'), bool(match.get('international')), women, data)
    venue = data['venues'].get(f"{'f' if women else 'm'}:{venue_key(match.get('venue'))}")
    par = venue[0] if venue and venue[1] >= 8 else data['comps'][comp]['par']
    sigma, bat_first = data['sigma'], data['bat_first']
    ratings = [side(xi) for xi in xis]
    totals = [projected(par, ratings[i][0], ratings[1 - i][1]) for i in range(2)]
    diff = totals[0] - totals[1]

    teams = []
    for i, (name, xi) in enumerate(zip(names, xis)):
        bat, bowl = ratings[i]
        top = sorted(xi, key=lambda player: player['pos'])[:7]
        runs, balls, outs = (sum(player['tot'][k] for player in top) for k in range(3))
        phase_edges = edges(bat, ratings[1 - i][1])
        teams.append({
            'name': name, 'xi_confirmed': confirmed[i], 't20s': sum(player['n'] for player in xi),
            'top7_average': round(runs / outs, 1) if outs else None, 'top7_strike_rate': round(runs / balls * 100, 1) if balls else None,
            'batting_runs': round(sum(6 * overs * bat[k] for k, (_, _, overs) in enumerate(PHASES)), 1),
            'bowling_runs': round(sum(6 * overs * bowl[k] for k, (_, _, overs) in enumerate(PHASES)), 1),
            'per_over': round(sum(edge * overs for edge, (_, _, overs) in zip(phase_edges, PHASES)) / 20, 2),
            'phases': [{'name': label, 'overs': overs_text, 'edge': round(edge, 2)} for edge, (label, overs_text, _) in zip(phase_edges, PHASES)],
            'xi': [{key: player[key] for key in ('id', 'name', 'role', 'captain', 'keeper', 'known')} for player in sorted(xi, key=lambda player: player['pos'])],
            'unrated': sum(not player['known'] for player in xi),
        })
    for team in teams:
        team['strength'] = round(team['batting_runs'] + team['bowling_runs'], 1)

    scenarios = []
    typical = data['comps'][comp]
    for first in range(2):
        p_first = bat_first_win(diff if first == 0 else -diff, sigma, bat_first)
        favourite = first if p_first >= 0.5 else 1 - first
        margin = f"by {typical['margin_runs']} runs" if favourite == first else f"in {_overs(120 - typical['balls_left'])} overs"
        scenarios.append({'bat_first': names[first], 'first_innings': round(totals[first]), 'favourite': names[favourite], 'margin': margin,
                          'win': {names[first]: round(p_first, 3), names[1 - first]: round(1 - p_first, 3)}})
    win = [round((scenarios[0]['win'][name] + scenarios[1]['win'][name]) / 2, 3) for name in names]

    fav, dog = (0, 1) if win[0] >= win[1] else (1, 0)
    bat_gap = teams[fav]['batting_runs'] - teams[dog]['batting_runs']
    bowl_gap = teams[fav]['bowling_runs'] - teams[dog]['bowling_runs']
    gap = abs(diff)
    lead = 'bowling' if bowl_gap >= bat_gap else 'batting'
    summary = [f"{names[fav]} are favoured, with a {win[fav]:.0%} win chance against {names[dog]}' {win[dog]:.0%}, and are about {gap:.0f} runs stronger on paper."]
    if (bat_gap > 0) != (bowl_gap > 0):
        summary.append(f"Their {max(bat_gap, bowl_gap):.1f}-run {lead} edge outweighs {names[dog]}' {abs(min(bat_gap, bowl_gap)):.1f}-run {'batting' if lead == 'bowling' else 'bowling'} edge.")
    summary.append(f"They project {totals[fav]:.0f} batting first to {names[dog]}' {totals[dog]:.0f}, with par at {par:.0f}.")
    if venue:
        summary.append(f"The recent average at {match.get('venue') or 'this ground'} is {venue[0]:.0f} from {venue[1]} innings since {data['since'][:4]}.")

    def case(i):
        team, other = teams[i], teams[1 - i]
        bullets = []
        if team['batting_runs'] > other['batting_runs']:
            bullets.append(f"{team['name']} hold a {team['batting_runs'] - other['batting_runs']:.1f}-run batting edge on paper"
                           + (f", with a top seven averaging {team['top7_average']} at a strike rate of {team['top7_strike_rate']}." if team['top7_average'] else '.'))
        if team['bowling_runs'] > other['bowling_runs']:
            bullets.append(f"{team['name']}' bowling is {team['bowling_runs'] - other['bowling_runs']:.1f} runs stronger than {other['name']}'.")
        bullets.append(f"Team strength is {team['strength']:+.1f} runs against an average side, to {other['name']}' {other['strength']:+.1f}.")
        standouts = _standouts(xis[i], photo)
        bullets += [pick['detail'] for pick in standouts if 'standout' in pick['label']]
        return {'team': team['name'], 'bullets': bullets, 'standouts': standouts}

    safe = data['comps'][comp]
    return {
        'teams': teams, 'scenarios': scenarios, 'win': dict(zip(names, win)), 'favourite': names[fav],
        'headline': f"{names[fav]} favoured by about {gap:.0f} run{'s' if round(gap) != 1 else ''} on {lead} edge" if round(gap) else 'Too close to call',
        'summary': ' '.join(summary), 'par': round(par), 'venue': {'name': match.get('venue'), 'average': venue and round(venue[0]), 'innings': venue and venue[1]},
        'safe': {'competition': comp, 'rows': [{'range': label, 'defended': won, 'total': total} for label, won, total in safe['buckets']]},
        'cases': [case(0), case(1)],
        'model': {'since': data['since'], 'updated': data['updated'], 'sigma': sigma, 'bat_first': bat_first, 'validation': data['validation']},
    }


def live_preview(league_id: str, event_id: str) -> dict:
    """Preview for a live-feed match: squads (or announced XIs) from ESPN, ratings from Cricsheet."""
    from src import live_scores, player_stats

    if not all(re.fullmatch(r'\d{1,12}', value) for value in (league_id, event_id)):
        raise live_scores.LiveScoresError('Unknown match.', 404)

    def fetch():
        payload = live_scores._summary(league_id, event_id)
        header = payload.get('header') or {}
        if not header.get('competitions'):
            raise live_scores.LiveScoresError('Match not found.', 404)
        league = header.get('league') or {}
        match = live_scores.normalize_match({**header, 'id': event_id}, {'id': league_id, 'name': league.get('name')})
        match['venue'] = match.get('venue') or ((payload.get('gameInfo') or {}).get('venue') or {}).get('fullName')
        if match.get('match_type') != 't20':
            raise live_scores.LiveScoresError('Previews cover T20 matches only.', 404)
        squads = {}
        for section in ('rosters', 'squads'):
            for team in payload.get(section) or []:
                name = (team.get('team') or {}).get('displayName')
                rows = team.get('roster') or team.get('athletes') or []
                if name and rows and name not in squads:
                    squads[name] = [{'id': (row.get('athlete') or row).get('id'), 'name': (row.get('athlete') or row).get('displayName'),
                                     'role': ((row.get('athlete') or row).get('position') or {}).get('name'),
                                     'headshot': live_scores._headshot(row.get('athlete') or row),
                                     **{flag: bool(row.get(flag)) for flag in ('starter', 'captain', 'keeper')}}
                                    for row in rows if (row.get('athlete') or row).get('displayName')]
        try:
            # ESPN headshots often 404, so the dataset photo comes first; the page falls back to initials.
            preview = build_preview(match, squads, lambda player: player_stats.find_player_image([player['name']]) or player['headshot'])
        except ValueError as exc:
            raise live_scores.LiveScoresError(str(exc), 404) from exc
        return {**preview, 'match': {key: match.get(key) for key in ('id', 'name', 'series', 'venue', 'start_time', 'state', 'teams')}}

    return live_scores._cached(('preview', league_id, event_id), 300, fetch)
