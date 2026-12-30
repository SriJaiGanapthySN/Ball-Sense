import json
import unittest

from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.routes import multiplayer
from src.bingo_room import BingoRoom, LINES, fits
from src.game_room import MatchError


def act(room, seat, event, **values):
    room.action(seat, {"type": event, "matchId": room.match_id, "phase": room.phase, "turn": room.turn, **values})


def message(state, event, **values):
    return {"type": event, "matchId": state["matchId"], "phase": state["phase"], "turn": state["turn"], **values}


def race(players=2):
    room = BingoRoom("ABCDEF", "Host")
    for i in range(1, players):
        room.join(f"Guest {i}")
    for seat in room.players:
        room.connect(seat, True)
    act(room, "1", "START")
    return room


def right_tile(room, seat):
    card, player = room.cards[seat], room.current(room.cards[seat])
    return next(i for i, tile in enumerate(room.tiles) if card.tiles[i] is None and fits(tile, player))


def wrong_tile(room, seat):
    card, player = room.cards[seat], room.current(room.cards[seat])
    return next((i for i, tile in enumerate(room.tiles) if card.tiles[i] is None and not fits(tile, player)), None)


class BingoRoomTests(unittest.TestCase):
    def test_only_the_host_starts_and_everyone_shares_one_card(self):
        room = BingoRoom("ABCDEF", "Host")
        room.join("Guest")
        room.connect("1", True)
        with self.assertRaises(MatchError):
            act(room, "1", "START")
        room.connect("2", True)
        with self.assertRaises(MatchError):
            act(room, "2", "START")
        act(room, "1", "START")
        self.assertEqual(room.phase, "race")
        self.assertEqual(len(room.tiles), 16)
        self.assertEqual(room.snapshot("1")["tiles"], room.snapshot("2")["tiles"])
        with self.assertRaises(MatchError):
            room.join("Late")

    def test_first_line_wins_and_rivals_only_see_which_tiles_are_filled(self):
        room = race()
        while room.phase == "race":
            pid = room.snapshot("1")["card"]["current"]
            with self.assertRaises(MatchError):
                act(room, "1", "PLACE", tile=right_tile(room, "1"), pid="someone-else")
            act(room, "1", "PLACE", tile=right_tile(room, "1"), pid=pid)
        self.assertEqual(room.winners, ["1"])
        self.assertTrue(room.cards["1"].lines())
        rival_view = room.snapshot("2")
        self.assertEqual(rival_view["players"]["1"]["board"], [bool(pid) for pid in room.cards["1"].tiles])
        self.assertNotIn(room.players["1"].token, json.dumps(rival_view))
        self.assertIsNone(rival_view["card"]["current"])

    def test_misses_cost_lives_and_the_fullest_card_wins_when_nobody_makes_a_line(self):
        room = race()
        act(room, "2", "PLACE", tile=right_tile(room, "2"), pid=room.current(room.cards["2"])["id"])
        for seat in ("1", "2"):
            while room.cards[seat].lives and room.phase == "race":
                tile = wrong_tile(room, seat)
                if tile is None:
                    tile = right_tile(room, seat)
                act(room, seat, "PLACE", tile=tile, pid=room.current(room.cards[seat])["id"])
        self.assertEqual(room.phase, "finished")
        filled = {seat: sum(map(bool, card.tiles)) for seat, card in room.cards.items()}
        self.assertEqual(room.winners, [seat for seat, count in filled.items() if count == max(filled.values())])
        self.assertFalse(any(all(room.cards[s].tiles[i] for i in line) for s in room.cards for line in LINES))

    def test_leaving_mid_race_hands_the_win_and_the_host_seat_over(self):
        room = race(3)
        act(room, "1", "LEAVE")
        self.assertEqual(room.host, "2")
        self.assertEqual(room.phase, "race")
        room.connect("3", False, now=0)
        self.assertTrue(room.expire(now=1000))
        self.assertEqual(room.winners, ["2"])
        with self.assertRaises(MatchError):
            act(room, "2", "START")

    def test_rooms_open_over_the_api_and_race_over_the_socket(self):
        multiplayer.channels.clear()
        multiplayer.attempts.clear()
        app = FastAPI()
        app.include_router(multiplayer.router)
        with TestClient(app) as client:
            host = client.post("/api/bingo/rooms", json={"name": "Red"}).json()
            path = f"/api/bingo/rooms/{host['code']}"
            self.assertEqual(client.post(f"/api/hand/rooms/{host['code']}/join", json={"name": "Blue"}).status_code, 404)
            guest = client.post(f"{path}/join", json={"name": "Blue"}).json()
            with client.websocket_connect(f"{path}/ws") as a, client.websocket_connect(f"{path}/ws") as b:
                a.send_json({"type": "AUTH", "token": host["token"]})
                a.receive_json()
                b.send_json({"type": "AUTH", "token": guest["token"]})
                b.receive_json()
                state = a.receive_json()
                a.send_json(message(state, "START"))
                state, other = a.receive_json(), b.receive_json()
                self.assertEqual(state["phase"], "race")
                self.assertEqual(state["tiles"], other["tiles"])
                b.send_json(message(other, "PLACE", tile=99, pid=other["card"]["current"]))
                self.assertEqual(b.receive_json()["type"], "ERROR")
