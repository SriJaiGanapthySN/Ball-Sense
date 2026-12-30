"""Player search + head-to-head comparison routes."""
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

from src import player_stats

router = APIRouter(prefix="/api/players", tags=["players"])


class ComparePlayersRequest(BaseModel):
    player_a: str
    player_b: str


class PlayerProfile(BaseModel):
    player: str
    name: str | None = None
    image_url: str | None = None
    batting: dict
    bowling: dict


class ComparePlayersResponse(BaseModel):
    player_a: PlayerProfile
    player_b: PlayerProfile


@router.get("/search")
def search(q: str = "", limit: int = Query(15, ge=1, le=50), active: bool = False):
    players = player_stats.search_players(q, limit=limit, active_only=active)
    return {"players": players, "labels": {player: player_stats.display_name(player) for player in players}}


@router.post("/compare", response_model=ComparePlayersResponse)
def compare(req: ComparePlayersRequest):
    if player_stats.canonical_player(req.player_a) == player_stats.canonical_player(req.player_b):
        raise HTTPException(400, "Pick two different players.")
    profile_a = player_stats.get_player_profile(req.player_a)
    profile_b = player_stats.get_player_profile(req.player_b)
    if profile_a is None:
        raise HTTPException(404, f"Unknown player: {req.player_a}")
    if profile_b is None:
        raise HTTPException(404, f"Unknown player: {req.player_b}")
    return ComparePlayersResponse(player_a=profile_a, player_b=profile_b)
