import json
import unittest
from unittest.mock import patch
from collections import Counter

from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.routes import multiplayer
from src.game_room import MatchError
from src.ipl_auction import AuctionRoom, POOL, PURSE, SLOTS, TEAMS


def action(state, event, **values):
    return {"type": event, "matchId": state["matchId"], "phase": state["phase"], "turn": state["turn"], **values}


class AuctionTests(unittest.TestCase):
    def test_every_current_squad_member_can_be_retained(self):
        room = self.make_room_for_retentions()
        for team, squad in room.squads.items():
            self.assertEqual(len(squad), 25)
            for pid, price in squad.items():
                self.send(room, team, 'RETAIN', prices={pid: price})
                self.assertEqual(room.decisions.pop(team), {pid: price})

    def make_room_for_retentions(self):
        room = AuctionRoom('ABC234', 'Host', TEAMS[0], now=100)
        room.select_year(2027)
        for team in TEAMS:
            if team != room.host:
                room.join(team, team, now=100)
            room.connect(team, True, now=100)
        self.send(room, room.host, 'START')
        return room

    def test_full_preauction_squads_and_bench_contracts(self):
        room = AuctionRoom('ABC234', 'Host', 'csk', solo=True, now=100)
        room.select_year(2027)
        self.assertTrue(all(len(squad) == 25 for squad in room.squads.values()))
        room.connect('csk', True, 100)
        by_name = {room.pool[pid]['name']: pid for pid in room.squads['csk']}
        self.assertEqual(room.squads['csk'][by_name['Prashant Veer']], 14.2)
        self.assertIn('Kartik Sharma', by_name)
        with self.assertRaises(MatchError):
            self.send(room, 'csk', 'RETAIN', prices={by_name['MS Dhoni']: 4, by_name['Sanju Samson']: 18})
        bench = by_name['Ramakrishna Ghosh']
        self.send(room, 'csk', 'RETAIN', prices={bench: 0.3})
        self.assertEqual(room.purse['csk'], 129.7)
        self.assertNotIn(bench, [room.lot, *room.queue])
        self.send(room, 'csk', 'AUTO')
        self.assertEqual(len(set().union(*room.squads.values())), 110)
        self.assertEqual(room.squads['csk'][bench], 0.3)

    def test_historical_team_counts_and_unplayed_keeper(self):
        room = AuctionRoom('ABC234', 'Host', 'csk', solo=True, now=100)
        room.select_year(2026)
        self.assertEqual(len(room.squads['csk']), 25)
        self.assertEqual(len(room.squads['dc']), 23)
        keeper = next(pid for pid in room.squads['csk'] if room.pool[pid]['name'] == 'Vansh Bedi')
        self.assertEqual(room.pool[keeper]['slot'], 'WK')
        room.connect('csk', True, 100)
        self.send(room, 'csk', 'RETAIN', prices={keeper: room.squads['csk'][keeper]})
        self.assertIn(keeper, room.squads['csk'])

    def test_bots_can_skip_a_lot_without_blocking_the_owner(self):
        room = self.make_room(1)
        player = min(room.queue, key=lambda pid: POOL[pid]['rating'])
        room.queue = [player]
        with patch('src.ipl_auction.random.random', return_value=0.99):
            room.next_lot(100)
        self.assertFalse(room.rivals())
        self.assertTrue(room.can_bid(room.host))
        self.send(room, room.host, 'PASS')
        self.assertIn(player, room.unsold)
        self.assertEqual(room.queue, [player])

    def test_unsold_return_once_in_order_after_regular_lots(self):
        room = self.make_room(10)
        first = room.lot
        state = room.snapshot(room.host)
        self.assertEqual(state['upcoming'], sorted(room.queue, key=lambda pid: POOL[pid]['name']))
        self.assertEqual(state['upcoming'], room.snapshot(TEAMS[1])['upcoming'])
        second = state['upcoming'][0]
        room.queue = [second]
        for pid in (first, second):
            self.assertEqual(room.lot, pid)
            room.expire(room.deadline)
            room.expire(room.deadline)
        state = room.snapshot(room.host)
        self.assertEqual(state['upcoming'], [])
        self.assertEqual(state['unsold'], [first, second])
        self.assertTrue(state['lot']['recalled'])
        self.assertEqual(room.lot, first)
        room.expire(room.deadline)
        self.assertEqual(room.queue, [second])
        room.expire(room.deadline)
        self.send(room, POOL[second]['former'], 'BID', amount=room.next_price())
        room.expire(room.deadline)
        self.assertEqual(room.snapshot(room.host)['unsold'], [first])

    def test_scratch_prices_and_shared_retention(self):
        room = self.make_room(2)
        self.assertEqual(set(room.purse.values()), {130})
        for team in room.players:
            self.send(room, team, 'AUTO')
        prices = [sale['price'] for sale in room.history if sale['team']]
        self.assertGreater(sum(price < 10 for price in prices), len(prices) // 2)
        for team in room.players:
            self.send(room, team, 'CAPTAIN', pid=next(iter(room.squads[team])))
        host, guest = room.players
        pid, salary = next(iter(room.squads[host].items()))
        with self.assertRaises(MatchError):
            self.send(room, guest, 'RETAIN', prices={pid: salary})
        with self.assertRaises(MatchError):
            self.send(room, host, 'RETAIN', prices={pid: salary + 1})
        self.send(room, host, 'RETAIN', prices={pid: salary})
        self.assertEqual(room.phase, 'season')
        self.send(room, guest, 'RETAIN', prices={})
        self.assertEqual(room.phase, 'bidding')
        self.assertEqual(room.squads[host], {pid: salary})
        self.assertNotIn(pid, [room.lot, *room.queue])

    def test_career(self):
        room = AuctionRoom('ABC234', 'Host', 'mi', solo=True, now=100)
        room.select_year(2024)
        room.connect('mi', True, 100)
        for year, kind, budget in [(2024, 'mini', 100), (2025, 'mega', 120), (2026, 'mini', 125), (2027, 'mini', 130), (2028, 'mega', 130)]:
            self.assertEqual(room.retention_rules()['type'], kind)
            pid, salary = next(iter(room.squads['mi'].items()))
            with self.assertRaises(MatchError):
                self.send(room, 'mi', 'RETAIN', prices={pid: budget})
            price = salary if kind == 'mini' else 15
            self.send(room, 'mi', 'RETAIN', prices={pid: price})
            self.assertEqual(room.year, year)
            self.send(room, 'mi', 'AUTO')
            self.assertEqual(room.squads['mi'][pid], price)
            self.send(room, 'mi', 'CAPTAIN', pid=pid)
            self.assertEqual(room.phase, 'season')
            self.assertEqual(len(set().union(*room.squads.values())), 110)
            for team, squad in room.squads.items():
                self.assertEqual(room.purse[team] + sum(squad.values()), budget)

    def send(self, room, team, event, **values):
        room.action(team, action(room.snapshot(team), event, **values), room.updated_at)

    def make_room(self, count):
        room = AuctionRoom("ABC234", "Host", TEAMS[0], solo=count == 1, now=100)
        for i, team in enumerate(TEAMS[:count]):
            if i:
                room.join(f"Owner {i}", team, 100)
            room.connect(team, True, 100)
        if count > 1:
            self.send(room, room.host, "START")
        return room

    def check_squads(self, room):
        self.assertEqual(len(set().union(*room.squads.values())), 110)
        for team, squad in room.squads.items():
            self.assertEqual(Counter(POOL[p]["slot"] for p in squad), SLOTS)
            self.assertLessEqual(sum(POOL[p]["country"] != "India" for p in squad), 4)
            self.assertEqual(sum(squad.values()) + room.purse[team], PURSE)
            self.assertGreaterEqual(room.purse[team], 0)
            self.assertIn(room.captains[team], squad)

    def test_mini_and_mega_sets_do_not_mix_roles(self):
        for year in (2025, 2027):
            room = AuctionRoom('TEST', 'Owner', 'csk', solo=True, now=0)
            room.select_year(year)
            if year == 2027:
                self.assertEqual(room.pool['bafd0398']['role'], 'WK')
            room.connect('csk', True, 0)
            room.retain('csk', {}, 1)
            self.assertEqual(room.snapshot('csk')['lot']['set'], 'BA1')
            self.assertEqual(set(room.lot_sets), room.pool.keys() - set().union(*room.squads.values()))
            groups = {}
            for pid, code in room.lot_sets.items():
                groups.setdefault(code, set()).add(room.pool[pid]['role'])
            self.assertTrue(all(len(roles) == 1 for roles in groups.values()))
            self.assertEqual(groups['WK1'], {'WK'})
            self.assertTrue(max(Counter(room.lot_sets.values()).values()) <= 8)

    def test_solo_bidding_reserves_the_remaining_purse_and_locks_only_an_owned_captain(self):
        room = self.make_room(1)
        with self.assertRaises(MatchError):
            room.join("Guest", TEAMS[1])
        with self.assertRaises(MatchError):
            self.send(room, room.host, "BID", amount=101)
        while room.phase == "bidding":
            if room.can_bid(room.host):
                self.send(room, room.host, "BID", amount=room.next_price())
            else:
                room.expire(room.cpu_at or room.deadline)
            self.assertGreaterEqual(room.purse[room.host], 2 * (11 - len(room.squads[room.host])))
        with self.assertRaises(MatchError):
            self.send(room, room.host, "CAPTAIN", pid=next(iter(room.squads[TEAMS[1]])))
        self.send(room, room.host, "CAPTAIN", pid=next(iter(room.squads[room.host])))
        self.assertEqual(room.phase, "season")
        self.check_squads(room)

    def test_ten_owners_racing_for_one_price_and_everyone_passing_still_make_legal_teams(self):
        room = self.make_room(10)
        first = room.snapshot(TEAMS[0])
        bid = action(first, "BID", amount=first["lot"]["next"])
        room.action(TEAMS[0], bid, 100)
        with self.assertRaises(MatchError):
            room.action(TEAMS[1], bid, 100)
        room.expire(room.deadline)
        if room.stage == "rtm":
            room.expire(room.deadline)
        self.assertIn(first["lot"]["pid"], room.squads[TEAMS[0]])
        with self.assertRaises(MatchError):
            room.action(TEAMS[1], bid, room.updated_at)
        while room.phase == "bidding":
            room.expire(room.deadline)
        room.expire(room.deadline)
        self.assertEqual(room.phase, "season")
        self.check_squads(room)

    def test_rivals_raise_in_visible_steps_and_keep_their_limits_private(self):
        room = self.make_room(1)
        room.values[TEAMS[1]] = 10
        room.advance(100)
        room.expire(room.cpu_at)
        opening = room.snapshot(room.host)["lot"]
        self.assertEqual(len(opening["bids"]), 1)
        self.assertEqual(opening["price"], opening["base"])
        self.send(room, room.host, "BID", amount=room.next_price())
        self.assertEqual(room.leader, room.host)
        room.expire(room.cpu_at)
        raised = room.snapshot(room.host)["lot"]
        self.assertEqual(len(raised["bids"]), 3)
        self.assertNotEqual(raised["leader"], room.host)
        self.assertEqual(raised["price"], opening["price"] + 2)
        self.assertNotIn("values", raised)
        self.assertNotIn(room.lot, room.squads[room.host])

    def test_auto_finish_crosses_a_lot_boundary_but_a_bid_cannot(self):
        room = self.make_room(10)
        state = room.snapshot(room.host)
        room.expire(room.deadline)
        room.expire(room.deadline)
        self.assertNotEqual(room.turn, state["turn"])
        with self.assertRaises(MatchError):
            room.action(room.host, action(state, "BID", amount=room.next_price()), room.updated_at)
        room.action(room.host, action(state, "AUTO"), room.updated_at)
        self.assertTrue(room.snapshot(room.host)["players"][room.host]["auto"])

    def test_rtm_is_exclusive_and_charges_only_the_matching_franchise_at_the_final_price(self):
        room = self.make_room(10)
        pid = room.lot
        former = POOL[pid]["former"]
        leader = next(team for team in TEAMS if team != former)
        original = room.next_price()
        self.send(room, leader, "BID", amount=original)
        room.expire(room.deadline)
        self.assertEqual(room.stage, "rtm")
        with self.assertRaises(MatchError):
            self.send(room, leader, "USE_RTM")
        self.send(room, former, "USE_RTM")
        self.send(room, leader, "RAISE")
        with self.assertRaises(MatchError):
            self.send(room, leader, "RAISE")
        self.send(room, former, "MATCH")
        self.assertEqual(room.squads[former][pid], original + 1)
        self.assertEqual(room.purse[former], PURSE - original - 1)
        self.assertEqual(room.purse[leader], PURSE)
        self.assertNotIn(pid, room.squads[leader])
        self.assertEqual(room.rtm[former], 1)
        with self.assertRaises(MatchError):
            self.send(room, former, "MATCH")
        self.assertEqual(room.rtm[former], 1)

    def test_declined_match_preserves_card_and_charges_original_bidder(self):
        room = self.make_room(10)
        former = POOL[room.lot]["former"]
        leader = next(team for team in TEAMS if team != former)
        self.send(room, leader, "BID", amount=room.next_price())
        room.expire(room.deadline)
        self.send(room, former, "USE_RTM")
        room.expire(room.deadline)
        self.assertEqual(room.stage, "match")
        self.send(room, former, "DECLINE_MATCH")
        self.assertEqual(room.rtm[former], 2)
        self.assertIn(room.lot, room.squads[leader])

    def test_no_third_match_when_the_former_club_has_spent_both_cards(self):
        room = self.make_room(10)
        former = POOL[room.lot]["former"]
        leader = next(team for team in TEAMS if team != former)
        room.rtm[former] = 0
        self.send(room, leader, "BID", amount=room.next_price())
        room.expire(room.deadline)
        self.assertEqual(room.stage, "sold")
        with self.assertRaises(MatchError):
            self.send(room, former, "USE_RTM")
        self.assertIn(room.lot, room.squads[leader])

    def test_offline_owner_keeps_their_seat_but_bids_are_delegated_after_a_minute(self):
        room = self.make_room(2)
        guest = TEAMS[1]
        token = room.players[guest].token
        room.connect(guest, False, 100)
        room.expire(159)
        self.assertFalse(room.snapshot(guest)["players"][guest]["auto"])
        room.expire(160)
        room.connect(room.authenticate(token), True, 161)
        self.assertTrue(room.snapshot(guest)["players"][guest]["auto"])
        self.send(room, room.host, "AUTO")
        self.assertEqual(room.phase, "captains")
        self.assertNotIn(guest, room.captains)
        self.send(room, guest, "CAPTAIN", pid=next(iter(room.squads[guest])))
        room.expire(room.deadline)
        self.check_squads(room)

    def test_private_room_reconnect_and_shared_season(self):
        multiplayer.channels.clear()
        multiplayer.attempts.clear()
        app = FastAPI()
        app.include_router(multiplayer.router)
        with TestClient(app) as client:
            host = client.post("/api/auction/rooms", json={"name": "Red", "team": "rcb"}).json()
            path = f"/api/auction/rooms/{host['code']}"
            self.assertEqual(client.post(f"{path}/join", json={"name": "Red", "team": "rcb"}).status_code, 409)
            self.assertEqual(client.post(f"/api/hand/rooms/{host['code']}/join", json={"name": "Guest"}).status_code, 404)
            guest = client.post(f"{path}/join", json={"name": "Blue", "team": "mi"}).json()
            with client.websocket_connect(f"{path}/ws") as a:
                a.send_json({"type": "AUTH", "token": host["token"]})
                state = a.receive_json()
                self.assertNotIn(guest["token"], json.dumps(state))
                with client.websocket_connect(f"{path}/ws") as b:
                    b.send_json({"type": "AUTH", "token": guest["token"]})
                    b.receive_json()
                    state = a.receive_json()
                    b.send_json(action(state, "START"))
                    self.assertEqual(b.receive_json()["type"], "ERROR")
                    a.send_json(action(state, "START"))
                    state = a.receive_json()
                    self.assertEqual(b.receive_json()["lot"]["pid"], state["lot"]["pid"])
                    a.send_json(action(state, "BID", amount=state["lot"]["next"]))
                    state = a.receive_json()
                    self.assertEqual(b.receive_json()["lot"]["price"], state["lot"]["price"])
                self.assertFalse(a.receive_json()["players"]["mi"]["connected"])
                with client.websocket_connect(f"{path}/ws") as b:
                    b.send_json({"type": "AUTH", "token": guest["token"]})
                    self.assertEqual(b.receive_json()["seat"], "mi")
                    state = a.receive_json()
                    for socket in (a, b):
                        socket.send_json(action(state, "AUTO"))
                        state = a.receive_json()
                        self.assertEqual(b.receive_json()["squads"], state["squads"])
                    self.assertEqual(state["phase"], "captains")
                    for owner, socket in [("rcb", a), ("mi", b)]:
                        socket.send_json(action(state, "CAPTAIN", pid=next(iter(state["squads"][owner]))))
                        state = a.receive_json()
                        other = b.receive_json()
                    self.assertEqual(state["phase"], "season")
                    self.assertTrue(state["seed"])
                    for key in ("seed", "squads", "purse", "captains"):
                        self.assertEqual(state[key], other[key])
