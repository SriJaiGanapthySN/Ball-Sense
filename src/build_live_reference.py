"""Build the live match reference from local Cricsheet archives."""
import json
from collections import Counter, defaultdict
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
ARCHIVES = ROOT / 'dataset' / 'cricsheet'


def build():
    records = {}
    chances = defaultdict(lambda: [0, 0])
    sources = {'bbl': 'BBL', 'sat': 'SA20', 't20s_male': 'Men T20I', 't20s_female': 'Women T20I',
               'odis_male': 'Men ODI', 'wpl': 'WPL', 'tests_male': 'Men Test'}
    sources.update({f'{year}_male': 'IPL' for year in range(2018, 2027)})
    for source, competition in sources.items():
        with ZipFile(ARCHIVES / f'{source}_json.zip') as archive:
            for filename in archive.namelist():
                if not filename.endswith('.json'):
                    continue
                match = json.loads(archive.read(filename))
                info = match['info']
                if competition == 'IPL' and info.get('event', {}).get('name') != 'Indian Premier League':
                    continue
                innings = match.get('innings', [])
                outcome = info['outcome']
                overs = info.get('overs')
                if not innings or info.get('balls_per_over') != 6:
                    continue
                date = info['dates'][0]
                record = records.setdefault(competition, dict(first=date, last=date, matches=0, total=0, over=0, batter=0))
                record['first'] = min(record['first'], date)
                record['last'] = max(record['last'], date)
                record['matches'] += 1
                standard = (len(innings) == 2 and overs in (20, 50) and outcome.get('winner') and not outcome.get('method')
                            and innings[1].get('target', {}).get('overs') == overs)
                for index, inning in enumerate(innings):
                    if inning.get('super_over'):
                        continue
                    total = wickets = 0
                    batting = Counter()
                    won = outcome.get('winner') == inning['team']
                    for over in inning['overs']:
                        runs = 0
                        for ball in over['deliveries']:
                            runs += ball['runs']['total']
                            batting[ball['batter']] += ball['runs']['batter']
                            wickets += sum(row['kind'] != 'retired hurt' for row in ball.get('wickets', []))
                        record['over'] = max(record['over'], runs)
                        total += runs
                        left = (overs or 0) - over['over'] - 1
                        if standard and index == 1 and left > 0 and wickets < 10:
                            need = inning['target']['runs'] - total
                            if need > 0:
                                rate = min(20, int(need / left + 0.5))
                                bucket = chances[f'{overs}:{left}:{wickets // 2}:{rate}']
                                bucket[0] += int(won)
                                bucket[1] += 1
                    if standard and index == 0:
                        bucket = chances[f'{overs}:defend:{total // 10}']
                        bucket[0] += int(won)
                        bucket[1] += 1
                    record['total'] = max(record['total'], total)
                    record['batter'] = max(record['batter'], max(batting.values(), default=0))
    return {'records': records, 'chances': chances}


if __name__ == '__main__':
    reference = build()
    assert len(reference['records']) == 8 and reference['records']['IPL']['total'] >= 287
    assert all(0 <= wins <= cases for wins, cases in reference['chances'].values())
    (ROOT / 'data' / 'live_reference.json').write_text(json.dumps(reference, separators=(',', ':')), encoding='utf-8')