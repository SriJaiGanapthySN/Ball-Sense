"""Build IPL opening squads from annual personnel changes (Wikipedia, CC BY-SA)."""
import json
import re
from html.parser import HTMLParser

import requests

from src.build_guess_players import CACHE, ROOT, USER_AGENT

IPL = json.loads((ROOT / 'data/ipl_game.json').read_text(encoding='utf8'))


class Tables(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tables = []
        self.cell = None

    def handle_starttag(self, tag, attrs):
        if tag == 'table':
            self.tables.append([])
        elif tag == 'tr' and self.tables:
            self.tables[-1].append([])
        elif tag in ('th', 'td'):
            self.cell = []
            self.flag = ''
        elif tag == 'a' and self.cell is not None:
            title = dict(attrs).get('title', '')
            if title.endswith(' national cricket team') and not ''.join(self.cell).strip():
                self.flag = title.removesuffix(' national cricket team')

    def handle_data(self, data):
        if self.cell is not None:
            self.cell.append(data)

    def handle_endtag(self, tag):
        if tag in ('th', 'td') and self.cell is not None and self.tables and self.tables[-1]:
            self.tables[-1][-1].append(' '.join(''.join(self.cell).split()) or self.flag)
            self.cell = None


def tables(year):
    title = f'List_of_{year}_Indian_Premier_League_personnel_changes'
    path = CACHE / f'{title}.html'
    if not path.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        response = requests.get('https://en.wikipedia.org/wiki/' + title, headers={'User-Agent': USER_AGENT}, timeout=25)
        response.raise_for_status()
        path.write_bytes(response.content)
    parser = Tables()
    parser.feed(path.read_text(encoding='utf8'))
    return parser.tables


TEAMS = 'csk dc gt kkr lsg mi pbks rr rcb srh'.split()
CLUBS = {team['name']: key for key, team in IPL['teams'].items()}
CLUBS['Royal Challengers Bangalore'] = 'rcb'


def retained_players(year, source):
    retained = {2021: [6, 7], 2022: [3], 2023: [4], 2024: range(13, 23),
                2025: [4, 5, 7, 8, 10, 11, 13, 14, 16, 17],
                2026: [5, 6, 8, 9, 11, 12, 14, 15, 17, 18], 2027: [5, 6, 8, 9, 11, 12, 14, 15, 17, 18]}
    for index, section in enumerate(retained[year]):
        team = TEAMS[index] if year >= 2024 else None
        for row in source[section][1:]:
            if len(row) == 1:
                team = CLUBS[row[0]]
            elif row:
                name, country, salary = row[int(year >= 2025):][:3]
                price = float(re.search(r'[\d.]+', salary)[0]) / (100 if 'lakh' in salary.lower() else 1)
                if year == 2021 and team == 'dc' and name == 'Mark Wood':
                    name, country = 'Ishant Sharma', 'India'
                if year == 2024 and team == 'lsg' and name == 'Devdutt Padikkal':
                    price = 7.75
                if year in (2026, 2027) and name == 'Vipraj Nigam':
                    price = 0.5
                if year == 2027 and name == 'Kuldeep Yadav':
                    price = 13.25
                yield 'csk' if year == 2021 and name == 'Robin Uthappa' else team, name, country, price, ''


def opening(year):
    source = tables(year)
    yield from retained_players(year, source)
    if year == 2021:
        yield 'rcb', 'Daniel Sams', 'Australia', 0.3, 'All-rounder'
        yield 'rcb', 'Harshal Patel', 'India', 0.2, 'Bowler'
    if year == 2025:
        yield 'mi', 'Satyanarayana Raju', 'India', 0.3, 'Bowler'
        yield 'kkr', 'Moeen Ali', 'England', 2, 'All-rounder'
    for table in source:
        if not table or 'Name' not in table[0] or 'Country' not in table[0]:
            continue
        header = table[0]
        columns = [index for index, label in enumerate(header) if 'auctioned price' in label.lower()]
        if not columns:
            continue
        for row in table[1:]:
            if len(row) < 6:
                continue
            price = next(index + 1 for index, cell in enumerate(row) if cell.split('[')[0].strip() in CLUBS)
            start = header.index('Name') + price - columns[0]
            name, country, role = row[start:start + 3]
            yield CLUBS[row[price - 1].split('[')[0].strip()], name, country, float(row[price].split('[')[0].replace(',', '')) / 100, role if 'Role' in header[header.index('Name') + 2] else ''


ALIASES = {
    'Abhinav Manohar Sadarangani': 'Abhinav Manohar', 'Abhishek Porel': 'Abishek Porel',
    'Allah Ghazanfar': 'AM Ghazanfar', 'Aman Khan': 'Aman Hakim Khan', 'Digvesh Singh': 'Digvesh Rathi',
    'B. Sai Sudharshan': 'Sai Sudharsan', 'Sai Sudarshan': 'Sai Sudharsan', 'Sai Sudharshan': 'Sai Sudharsan',
    'Donavon Ferreira': 'Donovan Ferreira', 'Harpreet Singh Bhatia': 'Harpreet Singh',
    'Jagadeesan Narayan': 'Narayan Jagadeesan', 'N Jagadeesan': 'Narayan Jagadeesan',
    'K. S. Bharat': 'Kona Bharat', 'Kona Srikar Bharat': 'Kona Bharat', 'Kumar Kartikeya Singh': 'Kumar Kartikeya',
    'Lungisani Ngidi': 'Lungi Ngidi', 'M. Shahrukh Khan': 'Shahrukh Khan', 'Mohammed Arshad Khan': 'Arshad Khan',
    'Mohd Arshad Khan': 'Arshad Khan', 'R Sai Kishore': 'Sai Kishore', 'Ravisrinivasan Sai Kishore': 'Sai Kishore',
    'Raj Angad Bawa': 'Raj Bawa', 'Rasikh Dar': 'Rasikh Salam', 'Rasikh Salam Dar': 'Rasikh Salam',
    'Sahil Parekh': 'Sahil Parakh', 'Siddharth Kaul': 'Siddarth Kaul', 'Smaran Ravichandran': 'Ravichandran Smaran',
    'T. Natarajan': 'T Natarajan', 'Thangarasu Natarajan': 'T Natarajan', 'Tejasvi Singh': 'Tejasvi Dahiya',
    'Umesh Yadav': 'Umeshkumar Yadav', 'Varun Chakaravarthy': 'Varun Chakravarthy',
    'Yudhvir Charak': 'Yudhvir Singh Charak', 'Yudhvir Singh': 'Yudhvir Singh Charak',
    'Kunal Singh Rathore': 'Kunal Rathore', 'Praveen Dubey': 'Pravin Dubey', 'Swastik Chhikara': 'Swastik Chikara',
}


def contract_name(raw):
    name = re.split(r'\s*(?:\(|\[|\u2020| REP$)', raw)[0].strip()
    return ALIASES.get(name, name)


def build():
    names = {card['name'].casefold(): pid for auction in IPL['auctions'].values() for pid, card in auction['pool'].items()}
    names.update({card['name'].casefold(): pid for pid, card in IPL['players'].items()})
    metadata = json.loads((ROOT / 'frontend/src/lib/dream/ipl.json').read_text(encoding='utf8'))['players']
    for pid, player in metadata.items():
        for key in ('n', 'f'):
            if player.get(key):
                names.setdefault(player[key].casefold(), pid)
    roles = {}
    listed = {player['name']: player['role'] for player in json.loads((ROOT / 'data/akinator_league_players.json').read_text(encoding='utf8'))}
    overrides = {'Sandeep Warrier': 'BOWL', 'Chris Lynn': 'BAT', 'Aditya Tare': 'WK', 'Chris Jordan': 'BOWL',
                 'Chris Gayle': 'BAT', 'Kane Richardson': 'BOWL', 'Josh Philippe': 'WK', 'Pavan Deshpande': 'AR',
                 'Mitchell Owen': 'AR', 'Harnoor Pannu': 'BAT', 'Lhuan-dre Pretorius': 'WK', 'Ben Duckett': 'BAT',
                 'Naman Tiwari': 'BOWL', 'Aryan Juyal': 'WK', 'Luvnith Sisodia': 'WK', 'Baltej Dhanda': 'BOWL',
                 'Shreyas Gopal': 'BOWL', 'Vansh Bedi': 'WK', 'Srikar Bharat': 'WK'}
    seasons = {}
    for year in range(2021, 2027):
        season = {}
        for team, raw, country, salary, role in opening(year):
            name = contract_name(raw)
            pid = names.get(name.casefold(), 'ipl-' + re.sub('[^a-z0-9]', '', name.lower()))
            if country in ('Barbados', 'Trinidad and Tobago', 'Guyana', 'Jamaica'):
                country = 'West Indies'
            country = country or {'Harry Brook': 'England', 'Rovman Powell': 'West Indies'}[name]
            if role:
                roles[pid] = 'WK' if 'keep' in role.lower() else 'BOWL' if 'bowl' in role.lower() else 'AR' if 'round' in role.lower() else 'BAT'
            assert pid not in season and salary >= 0.2, (year, name, salary)
            season[pid] = dict(name=name, country=country, team=team, salary=salary)
        seasons[year] = season
    for year, season in seasons.items():
        for pid, player in season.items():
            profile = {'Wicketkeeper': 'WK', 'All-rounder': 'AR', 'Batter': 'BAT', 'Bowler': 'BOWL'}.get(listed.get(player['name']))
            player['role'] = overrides.get(player['name']) or profile or metadata.get(pid, {}).get('r') or roles.get(pid)
        counts = [sum(player['team'] == team for player in season.values()) for team in TEAMS]
        expected = {2021: [25,25,0,25,0,25,25,24,22,25], 2022: [25,24,23,25,21,25,25,24,22,23],
                    2023: [25,25,25,22,25,24,22,25,25,25], 2024: [25,25,25,23,25,25,25,22,25,25],
                    2025: [25,23,25,21,24,23,25,20,22,20], 2026: [25] * 10}
        assert counts == expected[year], (year, counts)
        assert all(sum(p['team'] == team and p['country'] != 'India' for p in season.values()) <= 8 for team in TEAMS)
        missing = [player['name'] for player in season.values() if not player['role']]
        assert not missing, (year, missing)
        print(year, counts)
    return seasons


if __name__ == '__main__':
    seasons = build()
    (ROOT / 'data/retention_squads.json').write_text(json.dumps(seasons, separators=(',', ':')), encoding='utf8')