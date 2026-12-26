"""Seat and session lifecycle shared by private cricket games."""
import json
import secrets
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path


DATA = Path(__file__).resolve().parents[1] / "data"
IPL = json.loads((DATA / "ipl_game.json").read_text(encoding="utf-8"))
ARENA_TEAMS = {
    **{key: {**team, "league": "ipl"} for key, team in IPL["teams"].items()},
    **json.loads((DATA / "league_rosters.json").read_text(encoding="utf-8"))["teams"],
}
ROOM_SECONDS = 900
RECONNECT_SECONDS = 60


class MatchError(ValueError):
    pass


@dataclass
class Player:
    name: str
    token: str = field(default_factory=lambda: secrets.token_urlsafe(32))
    connected: bool = False
    disconnected_at: float | None = field(default_factory=time.time)


class GameRoom:
    def __init__(self, code, seat, name, now=None):
        self.code = code
        self.match_id = uuid.uuid4().hex
        self.version = 0
        self.turn = 0
        self.phase = "lobby"
        self.deadline: float | None = None
        self.updated_at = time.time() if now is None else now
        self.players = {seat: Player(self.clean_name(name), disconnected_at=self.updated_at)}

    @staticmethod
    def clean_name(name):
        if not isinstance(name, str):
            raise MatchError("Enter a player name.")
        cleaned = " ".join(name.split())
        if not 1 <= len(cleaned) <= 24 or any(ord(char) < 32 for char in cleaned):
            raise MatchError("Player names must contain 1 to 24 characters.")
        return cleaned

    def touch(self, now):
        self.version += 1
        self.updated_at = now

    def authenticate(self, token):
        if not isinstance(token, str) or not token.isascii():
            raise MatchError("Your room session is invalid.")
        for side, player in self.players.items():
            if secrets.compare_digest(player.token, token):
                return side
        raise MatchError("Your room session has expired. Join a new room.")
