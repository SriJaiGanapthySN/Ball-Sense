"""Online Cricket Bingo race: 2-4 players, one card, one shuffled deck, first line wins.

Everyone gets the same 16 tiles and works through the same player order at their own speed. As in solo play, a
player who fits none of your open tiles is skipped for you, a wrong tile costs one of three lives, and the server
checks every placement. If nobody makes a line, the fullest card wins.
"""
import json
import random
import time

from src.game_room import DATA, GameRoom, MatchError, Player, RECONNECT_SECONDS

STATS = json.loads((DATA / "ipl_stats.json").read_text(encoding="utf-8"))
REGULARS = [player for player in STATS["players"] if player["matches"] >= 25]
SEATS = ("1", "2", "3", "4")
LIVES = 3
LINES = [
    [0, 1, 2, 3], [4, 5, 6, 7], [8, 9, 10, 11], [12, 13, 14, 15],
    [0, 4, 8, 12], [1, 5, 9, 13], [2, 6, 10, 14], [3, 7, 11, 15],
    [0, 5, 10, 15], [3, 6, 9, 12],
]


def fits(tile, player):
    return tile["club"] in player["clubs"] if "club" in tile else player[tile["stat"]] >= tile["minimum"]


def deal(rng):
    """Eight club and eight milestone tiles, each with enough answers to survive misses (as in solo play)."""
    def eight(clues):
        usable = [clue for clue in clues if sum(fits(clue, player) for player in REGULARS) >= 18]
        rng.shuffle(usable)
        return usable[:8]

    tiles = eight([{"club": club["id"]} for club in STATS["clubs"]])
    tiles += eight([{"stat": stat, "minimum": minimum} for stat, minimum in STATS["milestones"]])
    if len(tiles) != 16:
        raise MatchError("Not enough IPL clues for a complete bingo card.")
    rng.shuffle(tiles)
    deck = REGULARS[:]
    rng.shuffle(deck)
    return tiles, deck


class Card:
    def __init__(self):
        self.tiles = [None] * 16
        self.lives = LIVES
        self.cursor = 0
        self.last = None

    def lines(self):
        return [line for line in LINES if all(self.tiles[i] for i in line)]


class BingoRoom(GameRoom):
    def __init__(self, code, name, now=None):
        super().__init__(code, SEATS[0], name, now)
        self.host = SEATS[0]
        self.tiles, self.deck, self.cards, self.winners = [], [], {}, []

    def join(self, name, now=None):
        if self.phase == "race" or not self.players:
            raise MatchError("This bingo race has already started.")
        seat = next((seat for seat in SEATS if seat not in self.players), None)
        if seat is None:
            raise MatchError("This bingo room is full (4 players).")
        now = time.time() if now is None else now
        player = Player(self.clean_name(name), disconnected_at=now)
        self.players[seat] = player
        self.touch(now)
        return player

    def connect(self, seat, connected, now=None):
        if seat not in self.players:
            return
        now = time.time() if now is None else now
        self.players[seat].connected = connected
        self.players[seat].disconnected_at = None if connected else now
        self.touch(now)

    def current(self, card):
        return self.deck[card.cursor] if card.cursor < len(self.deck) else None

    def done(self, card):
        return not card.lives or self.current(card) is None or all(card.tiles)

    def skip(self, card):
        open_tiles = [tile for tile, pid in zip(self.tiles, card.tiles) if pid is None]
        while card.cursor < len(self.deck) and not any(fits(tile, self.deck[card.cursor]) for tile in open_tiles):
            card.cursor += 1

    def start(self, seat):
        if seat != self.host:
            raise MatchError("Only the host can start the race.")
        if len(self.players) < 2 or not all(player.connected for player in self.players.values()):
            raise MatchError("You need at least two connected players to start.")
        self.tiles, self.deck = deal(random.SystemRandom())
        self.cards = {seat: Card() for seat in self.players}
        for card in self.cards.values():
            self.skip(card)
        self.winners = []
        self.phase = "race"
        self.turn += 1

    def place(self, seat, message):
        card = self.cards[seat]
        tile = message.get("tile")
        player = self.current(card)
        if self.done(card):
            raise MatchError("Your card is finished. Wait for the others.")
        if message.get("pid") != player["id"]:
            raise MatchError("That player has already been played.")
        if type(tile) is not int or not 0 <= tile < 16 or card.tiles[tile] is not None:
            raise MatchError("Choose an open bingo tile.")
        hit = fits(self.tiles[tile], player)
        if hit:
            card.tiles[tile] = player["id"]
        else:
            card.lives -= 1
        card.last = {"tile": tile, "pid": player["id"], "hit": hit}
        card.cursor += 1
        self.skip(card)
        if hit and card.lines():
            self.finish([seat])
        else:
            self.settle()

    def settle(self):
        """End a race nobody can win by a line: the last player standing, or the fullest card once all are done."""
        if self.phase != "race" or not self.cards:
            return
        if len(self.cards) == 1:
            self.finish(list(self.cards))
        elif all(self.done(card) for card in self.cards.values()):
            best = max(sum(map(bool, card.tiles)) for card in self.cards.values())
            self.finish([key for key, card in self.cards.items() if sum(map(bool, card.tiles)) == best])

    def finish(self, winners):
        self.winners = winners
        self.phase = "finished"

    def remove(self, seat, now):
        self.players.pop(seat, None)
        self.cards.pop(seat, None)
        if self.host == seat and self.players:
            self.host = next(iter(self.players))
        self.settle()
        self.touch(now)

    def action(self, seat, message, now=None):
        now = time.time() if now is None else now
        if seat not in self.players or not self.players[seat].connected or message.get("matchId") != self.match_id:
            raise MatchError("Reconnect to your bingo seat.")
        event = message.get("type")
        if event == "LEAVE":
            self.remove(seat, now)
            return
        if message.get("phase") != self.phase or message.get("turn") != self.turn:
            raise MatchError("The race has moved on.")
        if event == "START" and self.phase in ("lobby", "finished"):
            self.start(seat)
        elif event == "PLACE" and self.phase == "race" and seat in self.cards:
            self.place(seat, message)
        else:
            raise MatchError("That action is not available in this bingo room.")
        self.touch(now)

    def expire(self, now=None):
        now = time.time() if now is None else now
        gone = [seat for seat, player in self.players.items()
                if player.disconnected_at is not None and now - player.disconnected_at >= RECONNECT_SECONDS]
        for seat in gone:
            self.remove(seat, now)
        return bool(gone)

    def snapshot(self, seat):
        card = self.cards.get(seat)
        current = card and not self.done(card) and self.phase == "race" and self.current(card)
        return {
            "type": "STATE", "game": "bingo", "code": self.code, "seat": seat, "matchId": self.match_id,
            "phase": self.phase, "version": self.version, "turn": self.turn, "host": self.host,
            "players": {key: {"name": player.name, "connected": player.connected,
                              **({"filled": sum(map(bool, c.tiles)), "lives": c.lives, "lines": len(c.lines()),
                                  "done": self.done(c), "board": [bool(pid) for pid in c.tiles]}
                                 if (c := self.cards.get(key)) else {})}
                        for key, player in self.players.items()},
            "tiles": self.tiles,
            "card": card and {"tiles": card.tiles, "lives": card.lives, "lines": card.lines(), "last": card.last,
                              "current": current["id"] if current else None},
            "winners": self.winners, "deadline": None, "serverNow": int(time.time() * 1000),
        }
