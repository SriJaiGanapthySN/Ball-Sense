"""Server-authoritative quick IPL auction. Only seat actions, never balances or squads, come from clients."""
import json
import random
import secrets
import time

from src.game_room import DATA, GameRoom, IPL, MatchError, Player, RECONNECT_SECONDS


TEAMS = tuple(IPL["teams"])
ROSTERS = json.loads((DATA / 'retention_squads.json').read_text(encoding='utf8'))
KEEPERS = {pid for roster in ROSTERS.values() for pid, contract in roster.items() if contract['role'] == 'WK'}
POOL = {pid: card for pid, card in IPL["players"].items() if card["slot"]}
SLOTS = {"WK": 1, "BAT": 5, "BOWL": 5}
XI_SIZE = sum(SLOTS.values())
PURSE = 130
MAX_BASE = 2
LOT_SECONDS = 12
SALE_SECONDS = 2
RIVAL_SECONDS = 1
CAPTAIN_SECONDS = 90
SET_ROLES = {'BAT': 'BA', 'AR': 'AL', 'WK': 'WK', 'BOWL': 'BWL'}
BOWLING = {player['name'].casefold(): player['kind'] for player in
           json.loads((DATA / 'guess_players.json').read_text(encoding='utf8'))['players'] if player.get('kind')}


def rules(year):
    data = IPL['auctions'].get(str(year))
    kind = data['type'] if data else ('mega' if (year - 2025) % 3 == 0 else 'mini')
    return {'year': year, 'type': kind, 'budget': data['purse'] if data else PURSE,
            'maximum': 10 if kind == 'mini' else 4 if year == 2022 else 6}


class AuctionRoom(GameRoom):
    def __init__(self, code, name, team, solo=False, now=None):
        if team not in TEAMS:
            raise MatchError("Pick an IPL franchise.")
        super().__init__(code, team, name, now)
        self.host = team
        self.solo = solo
        self.squads = {key: {} for key in TEAMS}
        self.purse = dict.fromkeys(TEAMS, PURSE)
        self.captains = {}
        self.automatic = set()
        self.passed = set()
        self.queue = []
        self.lot_sets = {}
        self.unsold = {}
        self.history = []
        self.lot = None
        self.leader = None
        self.price = 0
        self.rtm = dict.fromkeys(TEAMS, 2)
        self.stage = "open"
        self.actor = None
        self.trail = []
        self.values = {}
        self.cpu_at = None
        self.seed = None
        self.year = IPL['year']
        self.pool = POOL
        self.mode = 'scratch'
        self.carry = {}
        self.decisions = {}

    def select_year(self, year):
        roster = ROSTERS.get(str(year - 1))
        if not roster:
            raise MatchError('Choose a supported IPL season.')
        config = rules(year)
        self.year, self.mode = year, config['type']
        cards = IPL['auctions'][str(min(year, IPL['year']))]['pool']
        self.pool = {pid: {**card, 'former': None} for pid, card in cards.items()}
        for pid in KEEPERS.intersection(self.pool):
            if self.pool[pid]['role'] != 'WK':
                self.pool[pid]['role'] = 'WK'
                self.carry[pid] = self.pool[pid]
        self.purse = dict.fromkeys(TEAMS, config['budget'])
        self.rtm = dict.fromkeys(TEAMS, 0)
        for pid, contract in roster.items():
            team = contract['team']
            self.squads[team][pid] = contract['salary']
            if pid not in self.pool:
                role = contract['role']
                self.pool[pid] = {'name': contract['name'], 'country': contract['country'], 'role': role,
                                  'slot': 'BAT' if role == 'AR' else role, 'rating': 50, 'year': None}
            card = self.pool[pid]
            card['former'] = team
            if pid not in cards or card['country'] != contract['country']:
                card['country'] = contract['country']
                self.carry[pid] = card

    def retention_rules(self):
        return rules(self.year + (self.phase == 'season'))

    def retain(self, team, prices, now):
        config = self.retention_rules()
        if team in self.decisions or not isinstance(prices, dict) or len(prices) > config['maximum']:
            raise MatchError('Check the retention limit or wait for other owners.')
        selected = {}
        for pid, price in prices.items():
            if pid not in self.squads[team] or type(price) not in (int, float) or not 0 < price <= config['budget']:
                raise MatchError('Select your own players with valid salaries.')
            if config['type'] == 'mega' and type(price) is not int:
                raise MatchError('Set mega auction salaries in whole crore.')
            if config['type'] == 'mini' and price != self.squads[team][pid]:
                raise MatchError('Mini auctions keep the existing salary.')
            if not self.fits(selected, pid):
                raise MatchError('Retain at most 1 keeper, 5 batters, 5 bowlers and 4 overseas players.')
            selected[pid] = price
        if round(sum(prices.values()), 2) + MAX_BASE * (XI_SIZE - len(prices)) > config['budget']:
            raise MatchError('Leave 2 Cr per open slot.')
        self.decisions[team] = prices.copy()
        self.finish_retentions(now)

    def finish_retentions(self, now):
        if not self.players.keys() <= self.decisions.keys():
            return
        config = self.retention_rules()
        self.year, self.mode = config['year'], config['type']
        former = {pid: team for team, squad in self.squads.items() for pid in squad}
        if self.phase == 'season':
            pool = IPL['auctions'][str(min(self.year, IPL['year']))]['pool']
            self.carry = {pid: self.pool[pid] for pid in former if pid not in pool or pool[pid]['slot'] != self.pool[pid]['slot']}
            self.pool = {pid: {**card, 'former': former.get(pid)} for pid, card in (pool | self.carry).items()}
        for team, squad in self.squads.items():
            if team not in self.decisions:
                keep = {}
                for pid in sorted(squad, key=lambda pid: -self.pool[pid]['rating']):
                    if len(keep) == config['maximum']:
                        break
                    price = squad[pid] if self.mode == 'mini' else max(1, round(squad[pid]))
                    reserve = MAX_BASE * (XI_SIZE - len(keep) - 1)
                    if self.fits(keep, pid) and round(sum(keep.values()) + price, 2) + reserve <= config['budget']:
                        keep[pid] = price
                self.decisions[team] = keep
            self.purse[team] = round(config['budget'] - sum(self.decisions[team].values()), 2)
            self.rtm[team] = 6 - len(self.decisions[team]) if self.mode == 'mega' and self.year >= 2025 else 0
        self.squads, self.decisions = self.decisions, {}
        self.captains.clear()
        self.automatic.clear()
        self.history.clear()
        self.unsold.clear()
        self.seed = None
        self.start(now)

    def base_price(self, pid):
        return MAX_BASE if self.pool[pid]['rating'] >= 65 else 1

    def join(self, name, team, now=None):
        if self.solo or self.phase != "lobby" or not self.players:
            raise MatchError("This auction is closed to new owners.")
        if team not in TEAMS or team in self.players:
            available = ", ".join(key.upper() for key in TEAMS if key not in self.players)
            raise MatchError(f"Pick an available franchise: {available}." if available else "All ten franchises have owners.")
        now = time.time() if now is None else now
        player = Player(self.clean_name(name), disconnected_at=now)
        self.players[team] = player
        self.touch(now)
        return player

    def connect(self, team, connected, now=None):
        if team not in self.players:
            return
        now = time.time() if now is None else now
        player = self.players[team]
        player.connected = connected
        player.disconnected_at = None if connected else now
        if self.solo and connected and self.phase == "lobby":
            self.start(now)
        self.touch(now)

    def start(self, now):
        if self.phase == 'lobby' and self.mode != 'scratch':
            self.phase = 'retentions'
            return
        self.phase = "bidding"
        retained = set().union(*self.squads.values())
        self.queue = sorted(self.pool.keys() - retained)
        random.shuffle(self.queue)
        self.lot_sets.clear()
        if self.mode in ('mini', 'mega'):
            groups = {code: [] for code in ('BA', 'AL', 'WK', 'FA', 'SP', 'BWL')}
            for pid in self.queue:
                card = self.pool[pid]
                role = 'WK' if card['slot'] == 'WK' else card['role']
                code = SET_ROLES[role]
                if role == 'BOWL':
                    code = {'spin': 'SP', 'pace': 'FA'}.get(BOWLING.get(card['name'].casefold()), code)
                groups[code].append(pid)
            draw = []
            for offset in range(0, max(map(len, groups.values())), 8):
                for code, group in groups.items():
                    batch = group[offset:offset + 8]
                    self.lot_sets.update(dict.fromkeys(batch, f'{code}{offset // 8 + 1}'))
                    draw.extend(batch)
            self.queue = draw[::-1]
        self.next_lot(now)
        self.advance(now)

    def fits(self, squad, pid):
        card = self.pool[pid]
        slot = card["slot"]
        if sum(self.pool[p]["slot"] == slot for p in squad) >= SLOTS[slot]:
            return False
        return card['country'] == 'India' or sum(self.pool[p]['country'] != 'India' for p in squad) < 4

    def limit(self, team, pid):
        squad = self.squads[team]
        if not self.fits(squad, pid):
            return 0
        # Reserve the highest possible base price for every slot still to fill.
        return int(self.purse[team]) - MAX_BASE * (XI_SIZE - len(squad) - 1)

    def next_price(self):
        return self.price + 1 if self.leader else self.base_price(self.lot)

    def manual(self, team):
        return team in self.players and team not in self.automatic

    def can_bid(self, team):
        return (self.stage == "open" and self.manual(team) and team not in self.passed
                and team != self.leader and self.limit(team, self.lot) >= self.next_price())

    def sell(self, pid, team, price, matched=False):
        if team:
            self.unsold.pop(pid, None)
            self.squads[team][pid] = price
            self.purse[team] = round(self.purse[team] - price, 2)
        elif pid not in self.unsold:
            self.unsold[pid] = None
            self.queue.insert(0, pid)
        self.history.append({"pid": pid, "team": team, "price": price, "matched": matched})

    def next_lot(self, now):
        while self.queue and not all(len(squad) == XI_SIZE for squad in self.squads.values()):
            pid = self.queue.pop()
            base = self.base_price(pid)
            limits = {team: self.limit(team, pid) for team in TEAMS}
            if max(limits.values()) < base:
                continue
            self.turn += 1
            self.lot = pid
            self.stage = "open"
            self.actor = self.leader = self.cpu_at = None
            self.price = 0
            self.deadline = now + LOT_SECONDS
            self.passed.clear()
            self.trail.clear()
            self.values.clear()
            card = self.pool[pid]
            quality = card['rating'] / 100
            for team, limit in limits.items():
                if limit < base:
                    continue
                squad = self.squads[team]
                filled = sum(self.pool[player]['slot'] == card['slot'] for player in squad)
                need = 1 - filled / SLOTS[card['slot']]
                budget = self.purse[team] / (XI_SIZE - len(squad))
                interest = quality ** 2 * (0.4 + need) + (0.12 if card['former'] == team else 0)
                if pid in self.unsold:
                    interest += 0.35
                value = base + min(18, budget * 1.5) * quality ** 3 * (0.6 + 0.4 * need) * random.uniform(0.65, 1.1)
                self.values[team] = min(limit, round(value)) if random.random() < interest else 0
            return

        for pid in list(self.unsold):
            if self.pool[pid]["country"] != "India":
                continue
            eligible = [team for team in TEAMS if self.limit(team, pid) >= self.base_price(pid)]
            if eligible:
                self.sell(pid, random.choice(eligible), self.base_price(pid))
        if not all(len(squad) == XI_SIZE for squad in self.squads.values()):
            raise RuntimeError("The IPL auction pool cannot fill every XI.")
        self.lot = self.leader = None
        self.phase = "captains"
        self.deadline = None if self.solo else now + CAPTAIN_SECONDS
        self.finish_captains()

    def finish_captains(self, timed_out=False):
        for team in TEAMS:
            if team not in self.captains and (team not in self.players or timed_out):
                self.captains[team] = max(self.squads[team], key=lambda pid: self.pool[pid]["rating"])
        if len(self.captains) == len(TEAMS):
            self.phase = "season"
            self.deadline = None
            self.seed = secrets.token_hex(12)

    def offer(self, team, price, now):
        self.leader = team
        self.price = price
        self.trail.append({"team": team, "price": price})
        self.deadline = now + LOT_SECONDS
        self.cpu_at = None

    def rivals(self):
        return [team for team, value in self.values.items() if not self.manual(team) and team != self.leader
                and team not in self.passed and value >= self.next_price()]

    def rival_bid(self, now):
        team = random.choice(self.rivals())
        self.offer(team, self.next_price(), now)

    def settle(self, now, matched=False):
        if matched:
            self.leader = self.pool[self.lot]["former"]
            self.rtm[self.leader] -= 1
        self.sell(self.lot, self.leader, self.price, matched)
        self.stage = "sold"
        self.actor = self.cpu_at = None
        self.deadline = now + SALE_SECONDS

    def close_bids(self, now):
        former = self.pool[self.lot]["former"]
        if (self.leader and former and former != self.leader and self.rtm[former]
                and self.limit(former, self.lot) >= self.price
                and (self.manual(former) or self.values[former] >= self.price)):
            self.stage, self.actor = "rtm", former
            self.deadline = now + LOT_SECONDS
            self.cpu_at = None
        else:
            self.settle(now)

    def decide_rtm(self, event, now):
        former = self.pool[self.lot]["former"]
        if (self.stage, event) in (("rtm", "DECLINE_RTM"), ("match", "DECLINE_MATCH")):
            self.settle(now)
            return
        if self.stage == "rtm" and event == "USE_RTM":
            self.stage, self.actor = "raise", self.leader
        elif self.stage == "raise" and event in ("RAISE", "HOLD"):
            if event == "RAISE":
                price = self.price + 1
                if price > self.limit(self.leader, self.lot):
                    raise MatchError("A final raise would exceed the available purse.")
                self.offer(self.leader, price, now)
            if self.price > self.limit(former, self.lot):
                self.settle(now)
                return
            self.stage, self.actor = "match", former
        elif self.stage == "match" and event == "MATCH":
            if not self.rtm[former] or self.price > self.limit(former, self.lot):
                raise MatchError("This player can no longer be matched.")
            self.settle(now, matched=True)
            return
        else:
            raise MatchError("The right-to-match decision has moved on.")
        self.deadline = now + LOT_SECONDS
        self.cpu_at = None

    def automatic_decision(self, now):
        willing = self.values[self.actor] >= self.price
        if self.stage == "rtm":
            event = "USE_RTM" if willing else "DECLINE_RTM"
        elif self.stage == "raise":
            event = "RAISE" if self.values[self.actor] > self.price else "HOLD"
        else:
            event = "MATCH" if willing else "DECLINE_MATCH"
        self.decide_rtm(event, now)

    def advance(self, now):
        # Only fast-forward when nobody can act. A visible rival bid is one server tick, not a client prediction.
        while self.phase == "bidding":
            watching = any(self.manual(team) for team in self.values)
            if self.stage == "sold":
                if watching:
                    return
                self.next_lot(now)
            elif self.stage == "open":
                interested = any(self.can_bid(team) for team in self.players)
                if self.rivals():
                    if interested or self.manual(self.leader):
                        if self.cpu_at is None:
                            self.cpu_at = now + RIVAL_SECONDS
                        return
                    self.rival_bid(now)
                elif interested:
                    self.cpu_at = None
                    return
                else:
                    self.close_bids(now)
            elif self.manual(self.actor):
                return
            elif watching:
                self.cpu_at = now + RIVAL_SECONDS
                return
            else:
                self.automatic_decision(now)

    def remove_owner(self, team, now):
        del self.players[team]
        if self.host == team:
            self.host = next(iter(self.players), None)
        if not self.players:
            self.deadline = None
            return
        if self.phase == "bidding":
            self.advance(now)
        elif self.phase == "captains":
            self.finish_captains()
        elif self.phase in ('retentions', 'season'):
            self.finish_retentions(now)

    def action(self, team, message, now=None):
        now = time.time() if now is None else now
        if team not in self.players or not self.players[team].connected or message.get("matchId") != self.match_id:
            raise MatchError("Reconnect to your auction seat.")
        event = message.get("type")
        if event == "LEAVE":
            self.remove_owner(team, now)
        # Auto-finish delegates the rest of the auction, even if the hammer fell during confirmation.
        elif message.get("phase") != self.phase or (event != "AUTO" and message.get("turn") != self.turn):
            raise MatchError("The auction has moved on. Check the current lot.")
        elif event == "START" and self.phase == "lobby":
            if team != self.host or len(self.players) < 2 or not all(p.connected for p in self.players.values()):
                raise MatchError("Only the host can start, with at least two owners and everyone connected.")
            self.start(now)
        elif event == 'RETAIN' and self.phase in ('retentions', 'season'):
            self.retain(team, message.get('prices'), now)
        elif event == "CAPTAIN" and self.phase == "captains":
            pid = message.get("pid")
            if team in self.captains or not isinstance(pid, str) or pid not in self.squads[team]:
                raise MatchError("Pick one captain from your own XI.")
            self.captains[team] = pid
            self.finish_captains()
        elif self.phase == "bidding":
            if event == "AUTO":
                self.automatic.add(team)
            elif self.stage in ("rtm", "raise", "match"):
                if self.actor != team or not self.manual(team):
                    raise MatchError("Wait for the other franchise's RTM decision.")
                self.decide_rtm(event, now)
            elif event not in ("BID", "PASS") or not self.can_bid(team):
                raise MatchError("Your franchise cannot bid on this lot.")
            elif event == "PASS":
                self.passed.add(team)
            else:
                amount = message.get("amount")
                if type(amount) is not int or amount != self.next_price():
                    raise MatchError("The price changed. Review the next bid.")
                self.offer(team, amount, now)
            self.advance(now)
        else:
            raise MatchError("That action is not available in this auction.")
        self.touch(now)

    def expire(self, now=None):
        now = time.time() if now is None else now
        if not self.players or self.solo and not self.players[self.host].connected:
            return False
        changed = False
        for team, player in list(self.players.items()):
            if player.disconnected_at is None or now - player.disconnected_at < RECONNECT_SECONDS:
                continue
            if self.phase in ('lobby', 'retentions', 'season'):
                self.remove_owner(team, now)
                changed = True
            elif self.phase == "bidding" and team not in self.automatic:
                self.automatic.add(team)
                changed = True
        if self.phase == "bidding" and self.cpu_at is not None and now >= self.cpu_at:
            if self.stage == "open":
                self.rival_bid(now)
            else:
                self.automatic_decision(now)
            changed = True
        elif self.deadline is not None and now >= self.deadline:
            if self.phase == "bidding":
                if self.stage == "open":
                    self.close_bids(now)
                elif self.stage == "sold":
                    self.next_lot(now)
                else:
                    self.decide_rtm({"rtm": "DECLINE_RTM", "raise": "HOLD", "match": "DECLINE_MATCH"}[self.stage], now)
            elif self.phase == "captains":
                self.finish_captains(timed_out=True)
            changed = True
        if changed:
            self.advance(now)
            self.touch(now)
        return changed

    def snapshot(self, team):
        lot = None
        if self.lot:
            lot = {
                "pid": self.lot, "leader": self.leader, "price": self.price, "base": self.base_price(self.lot),
                "set": self.lot_sets.get(self.lot),
                "former": self.pool[self.lot]['former'],
                "recalled": self.lot in self.unsold and self.stage != 'sold',
                "next": self.next_price(), "limit": self.limit(team, self.lot), "canBid": self.can_bid(team),
                "passed": list(self.passed), "stage": self.stage, "actor": self.actor,
                "bids": [bid.copy() for bid in self.trail], "seconds": SALE_SECONDS if self.stage == "sold" else LOT_SECONDS,
            }
        return {
            "type": "STATE", "game": "auction", "code": self.code, "seat": team, "matchId": self.match_id,
            'year': self.year, 'mode': self.mode, 'carry': self.carry, 'retained': list(self.decisions),
            'retention': self.retention_rules() if self.phase in ('retentions', 'season') else None,
            "phase": self.phase, "version": self.version, "turn": self.turn, "host": self.host, "solo": self.solo,
            "players": {key: {"name": player.name, "connected": player.connected, "auto": key in self.automatic}
                        for key, player in self.players.items()},
            "purse": self.purse.copy(), "squads": {key: squad.copy() for key, squad in self.squads.items()},
            "captains": self.captains.copy(), "seed": self.seed, "lot": lot, "rtm": self.rtm.copy(),
            "upcoming": sorted((pid for pid in self.queue if pid not in self.unsold),
                               key=lambda pid: self.pool[pid]['name']) if lot else [],
            "unsold": list(self.unsold),
            "recent": [sale.copy() for sale in reversed(self.history[-6:])],
            "deadline": None if self.deadline is None else int(self.deadline * 1000),
            "serverNow": int(time.time() * 1000),
        }
