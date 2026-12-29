"""FastAPI backend exposing the Ballsense features (series predictor, live matches, analytics,
player comparison, hand-cricket and IPL auction rooms) to the React frontend.
Run with: uvicorn backend.main:app --port 8000
"""
import os
from typing import Literal, Optional

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from pydantic import BaseModel

from backend.routes import dashboard as dashboard_routes
from backend.routes import games as games_routes
from backend.routes import multiplayer as multiplayer_routes
from backend.routes import player_comparison as player_comparison_routes
from src import live_scores, match_preview, player_stats
from src.series_predictor import load_or_train

load_dotenv()

CORS_ORIGINS = [origin.strip() for origin in os.getenv("CORS_ORIGINS", "http://localhost:5173").split(",") if origin.strip()]

_model = load_or_train()

app = FastAPI(title="Ballsense API")
app.add_middleware(GZipMiddleware, minimum_size=1024)
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(player_comparison_routes.router)
app.include_router(dashboard_routes.router)
app.include_router(multiplayer_routes.router)
app.include_router(games_routes.router)

Format = Literal["ODI", "Test", "T20I"]
_PREDICTOR_FORMATS = {"t20": "T20I", "odi": "ODI", "test": "Test"}


class PredictRequest(BaseModel):
    team_a: str
    team_b: str
    format: Format
    neutral: bool = False


class TeamStats(BaseModel):
    series_played: int
    series_won: int
    win_rate: Optional[float]
    home_win_rate: Optional[float]
    away_win_rate: Optional[float]


class PredictResponse(BaseModel):
    prob_team_a: float
    team_a_stats: TeamStats
    team_b_stats: TeamStats


@app.get("/api/status")
def status():
    return {"live_feed": live_scores.SOURCE, "live_configured": True}


@app.get("/api/teams")
def teams(response: Response, format: Format = "ODI"):
    response.headers["Cache-Control"] = "public, max-age=3600"
    return {"teams": _model.teams_by_format.get(format, [])}


@app.post("/api/predict", response_model=PredictResponse)
def predict(req: PredictRequest):
    if req.team_a == req.team_b:
        raise HTTPException(400, "Pick two different teams.")
    prob = _model.predict_proba(req.team_a, req.team_b, req.format, neutral=req.neutral)
    return PredictResponse(
        prob_team_a=prob,
        team_a_stats=TeamStats(**_model.get_team_summary(req.team_a, req.format)),
        team_b_stats=TeamStats(**_model.get_team_summary(req.team_b, req.format)),
    )


def _prediction(match: dict) -> dict | None:
    fmt = _PREDICTOR_FORMATS.get(match.get("match_type") or "")
    match_teams = match.get("teams") or []
    if not match.get("international") or not fmt or len(match_teams) != 2:
        return None
    known = set(_model.teams_by_format.get(fmt, []))
    if match_teams[0] not in known or match_teams[1] not in known:
        return None
    return {
        "team": match_teams[0],
        "prob": _model.predict_proba(match_teams[0], match_teams[1], fmt, neutral=True),
        "basis": "historical_series",
    }


def _live_error(exc: Exception) -> HTTPException:
    if isinstance(exc, live_scores.LiveScoresError):
        return HTTPException(exc.status_code, str(exc), headers={"Retry-After": "30"})
    return HTTPException(502, "Live match data is temporarily unavailable.")


@app.get("/api/live-matches")
def live_matches(response: Response, current_only: bool = False):
    try:
        feed = live_scores.get_current_matches_feed(current_only=current_only)
    except Exception as exc:  # noqa: BLE001
        raise _live_error(exc) from exc
    response.headers["Cache-Control"] = "no-store" if current_only else "public, max-age=15"
    return {**feed, "matches": [{**match, "prediction": _prediction(match)} for match in feed["matches"]]}


@app.get("/api/live-matches/{league_id}/{event_id}")
def live_match_detail(league_id: str, event_id: str, response: Response):
    try:
        detail = live_scores.get_match_detail(league_id, event_id)
    except Exception as exc:  # noqa: BLE001
        raise _live_error(exc) from exc
    response.headers["Cache-Control"] = "no-store" if detail["match"]["state"] == "live" else "public, max-age=15"
    awards = []
    for award in detail.get("awards") or []:
        # ESPN's cricket headshot links often 404, so the dataset photo and Wikipedia come first.
        photos = [url for url in (*_player_photos(award), award.get("headshot")) if url]
        awards.append({**award, "headshot": photos[0] if photos else None, "photos": list(dict.fromkeys(photos))})
    return {**detail, "awards": awards, "match": {**detail["match"], "prediction": _prediction(detail["match"])}}


@app.get('/api/live-matches/{league_id}/{event_id}/insights')
def live_insights(league_id: str, event_id: str):
    try:
        return live_scores.match_insights(league_id, event_id)
    except Exception as exc:
        raise _live_error(exc) from exc


@app.get('/api/live-matches/{league_id}/{event_id}/preview')
def live_preview(league_id: str, event_id: str, response: Response):
    try:
        preview = match_preview.live_preview(league_id, event_id)
    except Exception as exc:  # noqa: BLE001
        raise _live_error(exc) from exc
    response.headers['Cache-Control'] = 'public, max-age=300'
    return preview


def _player_photos(award: dict) -> list[str | None]:
    names = award.get("aliases") or [award.get("player")]
    from_dataset = player_stats.find_player_image(names, award.get("team"))
    return [from_dataset, None if from_dataset else live_scores.wikipedia_image(award.get("player") or names[0])]
