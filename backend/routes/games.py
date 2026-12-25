"""Daily games (Guess the Player)."""
from datetime import date, datetime, timezone

from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, Field

from src import daily_game

router = APIRouter(prefix="/api/games", tags=["games"])


class GuessRequest(BaseModel):
    day: date
    guess: str = Field(min_length=1, max_length=120)
    attempt: int = Field(ge=1, le=daily_game.MAX_GUESSES)


def _check_day(day: date) -> None:
    today = datetime.now(timezone.utc).date()
    if abs((day - today).days) > 1:
        raise HTTPException(400, "That puzzle is not available.")


@router.get("/guess-player")
def guess_player(response: Response):
    response.headers["Cache-Control"] = "public, max-age=300"
    return daily_game.public_puzzle(datetime.now(timezone.utc).date())


@router.post("/guess-player/guess")
def guess_player_answer(req: GuessRequest):
    # The client sends its own puzzle day so a game started just before midnight UTC can finish.
    _check_day(req.day)
    return daily_game.check_guess(req.day, req.guess, req.attempt)
