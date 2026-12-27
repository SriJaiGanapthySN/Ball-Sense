"""Build the on-demand quiz scorebook from the local Dream XI archives."""
import json
from zipfile import ZipFile

from src.build_guess_players import CACHE, ROOT, load_register
from src.fours_game import game_players


def scorebook():
    register = load_register()
    players = {player['id']: {} for player in game_players()}
    for competition in ('Test', 'ODI', 'T20I', 'IPL', 'BBL', 'SA20'):
        path = ROOT / 'frontend/src/lib/dream' / f'{competition.lower()}.json'
        data = json.loads(path.read_text(encoding='utf8'))
        runs = data['fields']['s'].index('runs')
        wickets = data['fields']['x'].index('wkts')
        for key, card in data['cards'].items():
            player = register.get(key.split(':')[0])
            if player not in players:
                continue
            row = players[player].setdefault(competition, {'matches': 0, 'runs': 0, 'wickets': 0})
            row['matches'] += card['m']
            if card.get('s'):
                row['runs'] += card['s'][runs]
            if card.get('x'):
                row['wickets'] += card['x'][wickets]
    return players


def finals():
    register = load_register()
    eligible = {player['id'] for player in game_players()}
    groups = {}

    def add(title, info, team):
        assert info['event']['stage'] == 'Final'
        ids = {register.get(info['registry']['people'][name]) for name in info['players'][team]}
        groups.setdefault(title, set()).update(ids & eligible)

    for archive, matches in {
        'odis_male': {
            433606: ('India', 'Won a home ODI World Cup final'),
            656495: ('Australia', 'Won a home ODI World Cup final'),
            1144530: ('England', 'Won a home ODI World Cup final'),
            1384439: ('India', '2023 ODI World Cup runners-up'),
            1466428: ('New Zealand', '2025 Champions Trophy runners-up'),
        },
        'tests_male': {
            1249875: ('New Zealand', '2021 World Test Championship winners'),
            1358412: ('India', '2023 World Test Championship runners-up'),
            1449769: ('South Africa', '2025 World Test Championship winners'),
        },
        't20s_male': {
            1298179: ('Pakistan', '2022 T20 World Cup runners-up'),
            1415755: ('South Africa', '2024 T20 World Cup runners-up'),
            1512773: ('India', '2026 T20 World Cup winners at home'),
        },
        'bbl': {1443100: ('Hobart Hurricanes', '2024/25 BBL winners')},
        'sat': {1449667: ('MI Cape Town', '2025 SA20 winners')},
    }.items():
        with ZipFile(CACHE / f'{archive}_json.zip') as source:
            for match, (team, title) in matches.items():
                add(title, json.loads(source.read(f'{match}.json'))['info'], team)
    for match in (336040, 548381, 598073, 829823, 1181768):
        info = json.loads((ROOT / f'ipl_json/{match}.json').read_text(encoding='utf8'))['info']
        add('IPL runners-up with CSK', info, 'Chennai Super Kings')
    return {title: sorted(ids) for title, ids in groups.items()}


if __name__ == '__main__':
    (ROOT / 'data/fours_finals.json').write_text(json.dumps(finals(), indent=2) + '\n', encoding='utf8')
    stats = scorebook()
    assert stats['253802']['IPL']['runs'] > 8000 and stats['625383']['IPL']['wickets'] > 150
    (ROOT / 'data/akinatorStats.json').write_text(json.dumps(stats, separators=(',', ':')), encoding='utf8')