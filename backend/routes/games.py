"""Cricket guessing games and Fours."""
from datetime import date
from functools import lru_cache
import json
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Response
from pydantic import BaseModel, Field

from src import daily_game, fours_game

router = APIRouter(prefix="/api/games", tags=["games"])


class GuessRequest(BaseModel):
    day: date
    # Every guess so far, oldest first, so the server can check the whole game rather than trust a guess count.
    guesses: list[str] = Field(min_length=1, max_length=daily_game.MAX_GUESSES)


class FoursGuessRequest(BaseModel):
    number: int = Field(ge=1, le=2**53 - 1, strict=True)
    difficulty: fours_game.Difficulty = 'classic'
    guess: list[str] = Field(min_length=4, max_length=4)
    solved: list[str] = Field(default_factory=list, max_length=16)
    misses: int = Field(default=0, ge=0, le=fours_game.MAX_MISSES)


def _check_day(day: date) -> None:
    # Only today's puzzle is playable; past and future days are rejected.
    if day != daily_game.today():
        raise HTTPException(400, "That puzzle is not available.")


@router.get("/guess-player")
def guess_player(response: Response):
    # Cached for up to five minutes, but never past midnight IST, when the next player starts.
    response.headers["Cache-Control"] = f"public, max-age={min(300, daily_game.seconds_until_next_puzzle())}"
    return daily_game.public_puzzle(daily_game.today())


@router.get("/guess-player/players")
def guess_player_players(response: Response):
    response.headers["Cache-Control"] = "public, max-age=3600"
    return daily_game.guessable_players()


@router.post("/guess-player/guess")
def guess_player_answer(req: GuessRequest):
    _check_day(req.day)
    try:
        return daily_game.check_guesses(req.day, req.guesses)
    except daily_game.GuessError as error:
        raise HTTPException(400, str(error)) from error


@router.get("/akinator")
@lru_cache(maxsize=1)
def akinator_players():
    players = {player['id']: player for player in fours_game.game_players()}
    extra = json.loads(daily_game.DATA.with_name('akinator_league_players.json').read_text(encoding='utf8'))
    players.update((player['id'], player) for player in extra if player['country'] in fours_game.TEST_NATIONS)
    return [{key: player.get(key) for key in ("id", "name", "country", "role", "bats", "kind", "born", "clubs", "photo")}
            for player in players.values()]


@router.get("/fours")
def fours_puzzle(number: Annotated[int, Query(ge=1, le=2**53 - 1)] = 1,
                 difficulty: fours_game.Difficulty = 'classic'):
    return fours_game.public_puzzle(number, difficulty)


@router.post("/fours/guess")
def fours_guess(req: FoursGuessRequest):
    try:
        return fours_game.check_guess(req.number, req.guess, req.solved, req.misses, req.difficulty)
    except fours_game.FoursError as error:
        raise HTTPException(400, str(error)) from error
