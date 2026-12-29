import json
import unittest
from unittest.mock import patch
from collections import Counter

from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.routes import multiplayer
from src.game_room import MatchError
from src.ipl_auction import AuctionRoom, MAX_OVERSEAS, MAX_SQUAD, MIN_SQUAD, POOL, PURSE, SEASON_MATCHES, TEAMS, XI_OVERSEAS


def action(state, event, **values):
    return {"type": event, "matchId": state["matchId"], "phase": state["phase"], "turn": state["turn"], **values}


class AuctionTests(unittest.TestCase):
    def test_direct_minis_open_with_auction_day_squads_and_only_the_published_shortlist(self):
        for year, retained, lots, domestic, mi, kkr in [
            (2023, 163, 405, 273, 20.55, 7.05), (2024, 173, 333, 214, 17.75, 32.70),
            (2026, 173, 369, 251, 2.75, 64.30), (2027, 181, 296, 214, 30.25, 41.65),
        ]:
            with self.subTest(year=year):
                room = AuctionRoom('ABC234', 'Host', 'csk', solo=True, now=100)
                room.select_year(year)
                opening = room.snapshot('csk')
                self.assertTrue(opening['miniPreset'])
                self.assertEqual(opening['carry'], {})
                self.assertEqual((room.purse['mi'], room.purse['kkr']), (mi, kkr))
                self.assertEqual(set(room.rtm.values()), {0})
                owned = set().union(*room.squads.values())
                self.assertEqual(len(owned), retained)
                room.connect('csk', True, 100)
                self.assertEqual(room.phase, 'bidding')
                available = {room.lot, *room.queue}
                self.assertEqual(len(available), lots)
                self.assertEqual(available, {pid for pid, player in room.pool.items() if 'base' in player})
                self.assertTrue(owned.isdisjoint(available))
                self.assertEqual(sum(room.pool[pid]['country'] == 'India' for pid in available), domestic)
                with self.assertRaises(MatchError):
                    self.send(room, 'csk', 'RETAIN', prices={})
                self.send(room, 'csk', 'AUTO')
                self.assertEqual(room.phase, 'season')
                self.check_squads(room, opening=opening)
                other = AuctionRoom('NEW234', 'Host', 'mi')
                other.select_year(year)
                self.assertEqual(other.purse, opening['purse'])
                self.assertEqual(other.squads, opening['squads'])

    def test_mini_trades_withdrawals_and_namesakes(self):
        room = self.make_room(10, year=2024)
        self.assertIn('dbe50b21', room.squads['mi'])  # Hardik Pandya
        self.assertIn('eaa76d3c', room.squads['rcb'])  # Cameron Green
        self.assertIn('ad427b5c', room.squads['dc'])
        self.assertEqual(room.pool['ipl-lalityadavvca']['role'], 'BOWL')
        self.assertEqual(room.pool['26989d80']['role'], 'AR')
        self.assertEqual(room.pool['ipl-shashanksinghcab']['role'], 'BAT')
        self.assertIsNone(room.pool['ipl-shashanksinghcab']['year'])
        self.assertEqual(room.pool['8dc152d1']['former'], 'mi')  # Duan Jansen
        self.assertEqual(room.pool['12314277']['country'], 'India')
        room = self.make_room(1, year=2027)
        self.assertIn('970ddd24', room.squads['gt'])  # Suryansh Shedge
        self.assertIn('99258814', room.squads['pbks'])  # Gurnoor Brar
        self.assertFalse({'50c6bc2b', '3d8feaf8', '81c36ee9'} & room.pool.keys())
        self.assertEqual(room.squads['csk']['ipl-ramakrishnaghosh'], 0.3)
        self.assertEqual(room.squads['csk']['7b679de5'], 14.2)
        self.assertEqual(room.pool['e148e6bd']['base'], 0.3)
        self.assertEqual(room.pool['9ca68676']['former'], 'mi')

    def test_private_mini_allows_a_fractional_bid_up_to_the_exact_remaining_purse(self):
        room = self.make_room(10, year=2026)
        self.assertEqual(room.phase, 'bidding')
        self.assertEqual(room.pool['9ca68676']['country'], 'Afghanistan')
        self.assertEqual(room.squads['dc']['5ffc0565'], 0.5)
        while room.base_price(room.lot) != 0.75:
            room.expire(room.deadline)
        pid = room.lot
        self.assertEqual(room.snapshot('mi')['lot']['limit'], 2.75)
        with self.assertRaises(MatchError):
            self.send(room, 'mi', 'BID', amount=0.751)
        self.send(room, 'mi', 'BID', amount=0.75)
        self.send(room, 'kkr', 'BID', amount=1.75)
        self.send(room, 'mi', 'BID', amount=2.75)
        room.expire(room.deadline)
        self.assertEqual(room.squads['mi'][pid], 2.75)
        self.assertEqual(room.purse['mi'], 0)
        self.assertEqual(room.purse['kkr'], 64.30)

    def test_passing_every_2023_lot_fills_kkr_on_7_05_cr_and_finds_srh_a_keeper(self):
        room = self.make_room(10, year=2023)
        opening = room.snapshot('kkr')
        self.assertEqual(room.needed(room.squads['kkr']), 4)
        self.assertFalse(any(map(room.keeper, room.squads['srh'])))
        while room.phase == 'bidding':
            room.expire(room.deadline)
        self.assertEqual(len(room.squads['kkr']), MIN_SQUAD)
        self.check_squads(room, opening=opening)

    def test_every_squad_member_can_be_retained_in_a_continuing_mini(self):
        room = self.make_room(10, year=2026)
        for team in room.players:
            self.send(room, team, 'AUTO')
        self.send(room, room.host, 'PLAY', to=SEASON_MATCHES)
        for team, squad in room.squads.items():
            for pid, price in squad.items():
                self.send(room, team, 'RETAIN', prices={pid: price})
                self.assertEqual(room.decisions.pop(team), {pid: price})

    def test_megas_start_at_130_and_allow_manual_retentions_including_bench_keepers(self):
        for year, maximum, rtm in [(2022, 4, 0), (2025, 6, 5)]:
            room = AuctionRoom('ABC234', 'Host', 'csk', solo=True, now=100)
            room.select_year(year)
            room.connect('csk', True, 100)
            self.assertEqual(room.phase, 'retentions')
            self.assertEqual(set(room.purse.values()), {130})
            self.assertEqual(room.retention_rules()['maximum'], maximum)
            with self.assertRaises(MatchError):
                self.send(room, 'csk', 'RETAIN', prices=dict.fromkeys(list(room.squads['csk'])[:maximum + 1], 1))
            keeper = '4a8a2e3b' if year == 2022 else 'ipl-avanishraoaravelly'
            self.assertTrue(room.keeper(keeper))
            self.send(room, 'csk', 'RETAIN', prices={keeper: 5})
            self.assertEqual(room.purse['csk'], 125)
            self.assertEqual(room.rtm['csk'], rtm)
            self.assertNotIn(keeper, [room.lot, *room.queue])
            self.send(room, 'csk', 'AUTO')
            self.check_squads(room)
            self.assertEqual(room.squads['csk'][keeper], 5)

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
        self.assertEqual(room.phase, 'season')
        host, guest = room.players
        pid, salary = next(iter(room.squads[host].items()))
        with self.assertRaises(MatchError):
            self.send(room, host, 'RETAIN', prices={pid: salary})
        with self.assertRaises(MatchError):
            self.send(room, guest, 'PLAY', to=SEASON_MATCHES)
        self.send(room, host, 'PLAY', to=SEASON_MATCHES)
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
        self.send(room, 'mi', 'AUTO')
        self.send(room, 'mi', 'PLAY', to=SEASON_MATCHES)
        pid = next(pid for pid in room.squads['mi'] if 'base' in room.pool[pid])
        for year, kind, budget in [(2025, 'mega', 130), (2026, 'mini', 125), (2027, 'mini', 130), (2028, 'mega', 130)]:
            self.assertEqual(room.retention_rules()['type'], kind)
            salary = room.squads['mi'][pid]
            with self.assertRaises(MatchError):
                self.send(room, 'mi', 'RETAIN', prices={pid: budget})
            price = salary if kind == 'mini' else 15
            self.send(room, 'mi', 'RETAIN', prices={pid: price})
            self.assertEqual(room.year, year)
            self.assertFalse(room.mini_preset)
            self.assertEqual(room.squads['mi'], {pid: price})
            self.assertEqual(room.purse['mi'], budget - price)
            self.assertNotIn(pid, [room.lot, *room.queue])
            self.send(room, 'mi', 'AUTO')
            self.assertEqual(room.squads['mi'][pid], price)
            self.assertEqual(room.phase, 'season')
            self.check_squads(room, budget)
            self.send(room, 'mi', 'PLAY', to=SEASON_MATCHES)

    def send(self, room, team, event, **values):
        room.action(team, action(room.snapshot(team), event, **values), room.updated_at)

    def make_room(self, count, year=None):
        room = AuctionRoom("ABC234", "Host", TEAMS[0], solo=count == 1, now=100)
        if year is not None:
            room.select_year(year)
        for i, team in enumerate(TEAMS[:count]):
            if i:
                room.join(f"Owner {i}", team, 100)
            room.connect(team, True, 100)
        if count > 1:
            self.send(room, room.host, "START")
        return room

    def check_squads(self, room, budget=PURSE, opening=None):
        owned = [pid for squad in room.squads.values() for pid in squad]
        self.assertEqual(len(owned), len(set(owned)))
        for team, squad in room.squads.items():
            self.assertTrue(MIN_SQUAD <= len(squad) <= MAX_SQUAD, (team, len(squad)))
            self.assertLessEqual(sum(room.pool[p]["country"] != "India" for p in squad), MAX_OVERSEAS)
            self.assertTrue(any(map(room.keeper, squad)), team)
            contracts = opening['squads'][team] if opening else {}
            self.assertTrue(contracts.items() <= squad.items())
            spent = sum(price for pid, price in squad.items() if pid not in contracts)
            self.assertEqual(round(spent + room.purse[team], 2), opening['purse'][team] if opening else budget)
            self.assertGreaterEqual(room.purse[team], 0)
            sheet = room.sheets[team][-1]
            self.assertEqual(len(set(sheet["xi"])), 11)
            self.assertTrue(set(sheet["xi"]) <= squad.keys())
            self.assertTrue(any(map(room.keeper, sheet["xi"])))
            self.assertLessEqual(sum(room.pool[p]["country"] != "India" for p in sheet["xi"]), XI_OVERSEAS)
            self.assertIn(sheet["captain"], sheet["xi"])

    def test_squads_take_eight_overseas_any_number_of_keepers_and_keep_a_place_for_one(self):
        room = self.make_room(1)
        team, rival = TEAMS[0], TEAMS[1]
        indian = [pid for pid in POOL if POOL[pid]["country"] == "India" and not room.keeper(pid)]
        overseas = [pid for pid in POOL if POOL[pid]["country"] != "India" and not room.keeper(pid)]
        keepers = [pid for pid in POOL if POOL[pid]["country"] == "India" and room.keeper(pid)]
        room.squads[team] = dict.fromkeys(overseas[:MAX_OVERSEAS], 1)
        self.assertFalse(room.fits(room.squads[team], overseas[MAX_OVERSEAS]))
        self.assertTrue(room.fits(room.squads[team], indian[0]))
        room.squads[team].update(dict.fromkeys(indian[:MAX_SQUAD - 1 - MAX_OVERSEAS], 1))
        self.assertFalse(room.fits(room.squads[team], indian[-1]))
        self.assertTrue(room.fits(room.squads[team], keepers[0]))
        self.assertEqual(room.limit(team, keepers[0]), int(room.purse[team]))
        # A side may hold several keepers while enough Indian keepers stay free for the nine sides without one.
        room.purse[rival] = 100
        room.squads[rival] = dict.fromkeys(keepers[:len(keepers) - 10], 1)
        self.assertGreater(room.limit(rival, keepers[-1]), 0)
        room.squads[rival][keepers[-10]] = 1
        self.assertEqual(room.limit(rival, keepers[-1]), 0)
        self.assertGreater(room.limit(rival, overseas[0]), 0)

    def test_xi_changes_apply_from_the_next_match_and_follow_the_xi_rules(self):
        room = self.make_room(1)
        self.send(room, room.host, "AUTO")
        team = room.host
        squad = room.squads[team]
        default = room.sheets[team][0]
        bench = [pid for pid in squad if pid not in default["xi"] and POOL[pid]["country"] == "India"]
        keeper = next(pid for pid in default["xi"] if room.keeper(pid))
        swap = [keeper, *[pid for pid in default["xi"] if pid != keeper][:9], bench[0]]
        self.send(room, team, "LINEUP", xi=swap, captain=keeper)
        self.assertEqual(room.sheets[team], [{"from": 0, "xi": swap, "captain": keeper}])
        self.send(room, team, "PLAY", to=5)
        self.send(room, team, "LINEUP", xi=default["xi"], captain=default["captain"])
        self.send(room, team, "LINEUP", xi=swap, captain=swap[1])
        self.assertEqual([sheet["from"] for sheet in room.sheets[team]], [0, 5])
        self.assertEqual(room.sheets[team][-1]["captain"], swap[1])
        not_keepers = [pid for pid in squad if not room.keeper(pid) and POOL[pid]["country"] == "India"]
        foreign = [pid for pid in squad if POOL[pid]["country"] != "India"]
        rival = next(iter(room.squads[TEAMS[1]]))
        for xi, captain in [(swap[:10], keeper), (swap[:10] + [swap[0]], keeper), (swap[:10] + [rival], keeper),
                            (not_keepers[:11], not_keepers[0]), (swap, bench[1])]:
            with self.assertRaises(MatchError):
                self.send(room, team, "LINEUP", xi=xi, captain=captain)
        if len(foreign) > XI_OVERSEAS:
            with self.assertRaises(MatchError):
                self.send(room, team, "LINEUP", xi=[keeper, *foreign[:XI_OVERSEAS + 1], *not_keepers][:11], captain=keeper)
        self.send(room, team, "PLAY", to=3)
        self.assertEqual(room.played, 5)
        with self.assertRaises(MatchError):
            self.send(room, team, "PLAY", to=SEASON_MATCHES + 1)
        self.send(room, team, "PLAY", to=SEASON_MATCHES)
        with self.assertRaises(MatchError):
            self.send(room, team, "LINEUP", xi=swap, captain=keeper)

    def test_mini_and_mega_sets_do_not_mix_roles(self):
        for year in (2025, 2027):
            room = AuctionRoom('TEST', 'Owner', 'csk', solo=True, now=0)
            room.select_year(year)
            if year == 2027:
                self.assertEqual(room.pool['bafd0398']['role'], 'WK')
            room.connect('csk', True, 0)
            if room.phase == 'retentions':
                self.send(room, 'csk', 'RETAIN', prices={})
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
            self.assertGreaterEqual(room.purse[room.host], 2 * room.needed(room.squads[room.host]))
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
        self.assertEqual(room.phase, "season")
        sheet = room.sheets[guest][0]
        self.send(room, guest, "LINEUP", xi=sheet["xi"], captain=sheet["xi"][-1])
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
                    self.assertEqual(state["phase"], "season")
                    self.assertTrue(state["seed"])
                    for owner, socket in [("rcb", a), ("mi", b)]:
                        sheet = state["sheets"][owner][0]
                        socket.send_json(action(state, "LINEUP", xi=sheet["xi"][::-1], captain=sheet["xi"][0]))
                        state = a.receive_json()
                        other = b.receive_json()
                    b.send_json(action(state, "PLAY", to=1))
                    self.assertEqual(b.receive_json()["type"], "ERROR")
                    a.send_json(action(state, "PLAY", to=1))
                    state, other = a.receive_json(), b.receive_json()
                    self.assertEqual(state["played"], 1)
                    for key in ("seed", "squads", "purse", "sheets", "played"):
                        self.assertEqual(state[key], other[key])
