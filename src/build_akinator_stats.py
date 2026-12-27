"""Build the on-demand quiz scorebook from the local Dream XI archives."""
import json

from src.build_guess_players import ROOT, load_register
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


if __name__ == '__main__':
    stats = scorebook()
    assert stats['253802']['IPL']['runs'] > 8000 and stats['625383']['IPL']['wickets'] > 150
    (ROOT / 'frontend/src/lib/akinatorStats.json').write_text(json.dumps(stats, separators=(',', ':')), encoding='utf8')