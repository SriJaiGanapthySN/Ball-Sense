"""Server-authoritative quick IPL auction. Only seat actions, never balances or squads, come from clients."""
import random
import secrets
import time

from src.game_room import GameRoom, IPL, MatchError, Player, RECONNECT_SECONDS


TEAMS = tuple(IPL["teams"])
POOL = {pid: card for pid, card in IPL["players"].items() if card["slot"]}
SLOTS = {"WK": 1, "BAT": 5, "BOWL": 5}
XI_SIZE = sum(SLOTS.values())
PURSE = 100
MAX_BASE = 2
LOT_SECONDS = 12
CAPTAIN_SECONDS = 90


def base_price(pid):
    return MAX_BASE if POOL[pid]["rating"] >= 65 else 1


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
        self.history = []
        self.lot = None
        self.leader = None
        self.price = 0
        self.cpu_limit = 0
        self.seed = None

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
        self.phase = "bidding"
        self.queue = sorted(POOL, key=lambda pid: POOL[pid]["rating"] + random.uniform(-22, 22))
        self.next_lot(now)

    def limit(self, team, pid):
        squad = self.squads[team]
        card = POOL[pid]
        slot = card["slot"]
        if sum(POOL[p]["slot"] == slot for p in squad) >= SLOTS[slot]:
            return 0
        if card["country"] != "India" and sum(POOL[p]["country"] != "India" for p in squad) >= 4:
            return 0
        # Reserve the highest possible base price for every slot still to fill.
        return self.purse[team] - MAX_BASE * (XI_SIZE - len(squad) - 1)

    def next_price(self):
        return self.price + 1 if self.leader else base_price(self.lot)

    def can_bid(self, team):
        return (team in self.players and team not in self.automatic and team not in self.passed
                and team != self.leader and self.limit(team, self.lot) >= self.next_price())

    def sell(self, pid, team, price):
        if team:
            self.squads[team][pid] = price
            self.purse[team] -= price
        self.history.append({"pid": pid, "team": team, "price": price})

    def next_lot(self, now):
        # Computer owners use proxy bids. Resolve uncontested lots in the same turn.
        while self.queue and not all(len(squad) == XI_SIZE for squad in self.squads.values()):
            pid = self.queue.pop()
            base = base_price(pid)
            limits = {team: self.limit(team, pid) for team in TEAMS}
            if max(limits.values()) < base:
                continue
            self.turn += 1
            self.lot = pid
            self.passed.clear()
            bids = []
            for team, limit in limits.items():
                if limit < base or team in self.players and team not in self.automatic:
                    continue
                average = self.purse[team] / (XI_SIZE - len(self.squads[team]))
                value = average * (0.45 + POOL[pid]["rating"] / 100) * random.uniform(0.7, 1.3)
                bids.append((min(limit, max(base, round(value))), random.random(), team))
            bids.sort(reverse=True)
            self.leader = bids[0][2] if bids else None
            self.cpu_limit = bids[0][0] if bids else 0
            self.price = min(self.cpu_limit, bids[1][0] + 1) if len(bids) > 1 else base if bids else 0
            if any(self.can_bid(team) for team in self.players):
                self.deadline = None if self.solo else now + LOT_SECONDS
                return
            self.sell(pid, self.leader, self.price)

        # If all eligible owners passed, recall unsold domestic players at base price.
        # The pool contains at least ten complete domestic XIs, even with no overseas bids.
        for sale in self.history.copy():
            pid = sale["pid"]
            if sale["team"] or POOL[pid]["country"] != "India":
                continue
            eligible = [team for team in TEAMS if self.limit(team, pid) >= base_price(pid)]
            if eligible:
                self.sell(pid, random.choice(eligible), base_price(pid))
        if not all(len(squad) == XI_SIZE for squad in self.squads.values()):
            raise RuntimeError("The IPL auction pool cannot fill every XI.")
        self.lot = self.leader = None
        self.phase = "captains"
        self.deadline = None if self.solo else now + CAPTAIN_SECONDS
        self.finish_captains()

    def finish_captains(self, timed_out=False):
        for team in TEAMS:
            if team not in self.captains and (team not in self.players or timed_out):
                self.captains[team] = max(self.squads[team], key=lambda pid: POOL[pid]["rating"])
        if len(self.captains) == len(TEAMS):
            self.phase = "season"
            self.deadline = None
            self.seed = secrets.token_hex(12)

    def settle(self, now):
        self.sell(self.lot, self.leader, self.price)
        self.next_lot(now)

    def remove_owner(self, team, now):
        del self.players[team]
        if self.host == team:
            self.host = next(iter(self.players), None)
        if not self.players:
            self.deadline = None
            return
        if self.phase == "bidding" and not any(self.can_bid(key) for key in self.players):
            self.settle(now)
        elif self.phase == "captains":
            self.finish_captains()

    def action(self, team, message, now=None):
        now = time.time() if now is None else now
        if team not in self.players or not self.players[team].connected or message.get("matchId") != self.match_id:
            raise MatchError("Reconnect to your auction seat.")
        event = message.get("type")
        if event == "LEAVE":
            self.remove_owner(team, now)
        elif message.get("phase") != self.phase or message.get("turn") != self.turn:
            raise MatchError("The auction has moved on. Check the current lot.")
        elif event == "START" and self.phase == "lobby":
            if team != self.host or len(self.players) < 2 or not all(p.connected for p in self.players.values()):
                raise MatchError("Only the host can start, with at least two owners and everyone connected.")
            self.start(now)
        elif event == "CAPTAIN" and self.phase == "captains":
            pid = message.get("pid")
            if team in self.captains or not isinstance(pid, str) or pid not in self.squads[team]:
                raise MatchError("Pick one captain from your own XI.")
            self.captains[team] = pid
            self.finish_captains()
        elif self.phase == "bidding" and event in ("BID", "PASS", "AUTO"):
            if event == "AUTO":
                self.automatic.add(team)
            elif not self.can_bid(team):
                raise MatchError("Your franchise cannot bid on this lot.")
            elif event == "PASS":
                self.passed.add(team)
            else:
                amount = message.get("amount")
                if type(amount) is not int or amount != self.next_price():
                    raise MatchError("The price changed. Review the next bid.")
                if self.cpu_limit > amount:
                    self.price = amount + 1
                else:
                    self.price, self.leader = amount, team
                if not self.solo:
                    self.deadline = now + LOT_SECONDS
            if not any(self.can_bid(key) for key in self.players):
                self.settle(now)
        else:
            raise MatchError("That action is not available in this auction.")
        self.touch(now)

    def expire(self, now=None):
        now = time.time() if now is None else now
        if self.solo or self.phase == "season":
            return False
        changed = False
        for team, player in list(self.players.items()):
            if player.disconnected_at is None or now - player.disconnected_at < RECONNECT_SECONDS:
                continue
            if self.phase == "lobby":
                self.remove_owner(team, now)
                changed = True
            elif self.phase == "bidding" and team not in self.automatic:
                self.automatic.add(team)
                changed = True
        if self.deadline is not None and now >= self.deadline:
            if self.phase == "bidding":
                self.settle(now)
            elif self.phase == "captains":
                self.finish_captains(timed_out=True)
            changed = True
        if changed:
            self.touch(now)
        return changed

    def snapshot(self, team):
        lot = None
        if self.lot:
            lot = {
                "pid": self.lot, "leader": self.leader, "price": self.price, "base": base_price(self.lot),
                "next": self.next_price(), "limit": self.limit(team, self.lot), "canBid": self.can_bid(team),
                "passed": list(self.passed),
            }
        return {
            "type": "STATE", "game": "auction", "code": self.code, "seat": team, "matchId": self.match_id,
            "phase": self.phase, "version": self.version, "turn": self.turn, "host": self.host, "solo": self.solo,
            "players": {key: {"name": player.name, "connected": player.connected, "auto": key in self.automatic}
                        for key, player in self.players.items()},
            "purse": self.purse.copy(), "squads": {key: squad.copy() for key, squad in self.squads.items()},
            "captains": self.captains.copy(), "seed": self.seed, "lot": lot,
            "recent": [sale.copy() for sale in reversed(self.history[-6:])],
            "deadline": None if self.deadline is None else int(self.deadline * 1000),
            "serverNow": int(time.time() * 1000),
        }
