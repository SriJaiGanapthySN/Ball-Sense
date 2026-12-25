"""Streamlit app: series-outcome predictor + live matches."""
import html

import streamlit as st
from dotenv import load_dotenv

from src import live_scores
from src.series_predictor import load_or_train

load_dotenv()

st.set_page_config(page_title="Ballsense", page_icon="🏏", layout="wide")


# ---------------------------------------------------------------- Styling
st.markdown(
    """
    <style>
    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;600;800&display=swap');
    html, body, [class*="css"] { font-family: 'Inter', sans-serif; }

    .hero {
        background: linear-gradient(135deg,#0f2027,#203a43,#2c5364);
        padding: 2rem 2.5rem;
        border-radius: 16px;
        color: #fff;
        margin-bottom: 1.5rem;
        box-shadow: 0 8px 24px rgba(0,0,0,0.25);
    }
    .hero h1 { margin: 0; font-size: 2.2rem; font-weight: 800; }
    .hero p { margin: 0.4rem 0 0; opacity: 0.85; font-size: 1rem; }

    .team-card {
        background: rgba(127,127,127,0.08);
        border: 1px solid rgba(127,127,127,0.18);
        border-radius: 12px;
        padding: 1rem 1.2rem;
        margin-bottom: 0.5rem;
    }
    .team-card h4 { margin: 0 0 0.6rem 0; }
    .stat-row {
        display:flex; justify-content:space-between; padding:3px 0;
        font-size:0.92rem; border-bottom:1px dashed rgba(127,127,127,0.25);
    }
    .stat-row:last-child { border-bottom:none; }

    .prob-bar-wrap { margin: 0.8rem 0 1.2rem; }
    .prob-bar {
        display:flex; width:100%; height:44px; border-radius:10px; overflow:hidden;
        font-weight:700; font-size:0.85rem; box-shadow: inset 0 0 0 1px rgba(127,127,127,0.25);
    }
    .prob-a {
        background:linear-gradient(90deg,#2563eb,#3b82f6); display:flex; align-items:center;
        justify-content:flex-start; padding-left:10px; color:#fff; white-space:nowrap;
    }
    .prob-b {
        background:linear-gradient(90deg,#f97316,#fb923c); display:flex; align-items:center;
        justify-content:flex-end; padding-right:10px; color:#fff; white-space:nowrap;
    }

    .match-card h4 { margin: 0 0 0.3rem 0; }
    </style>

    <div class="hero">
        <h1>🏏 Ballsense</h1>
        <p>Predict series outcomes and track live matches.</p>
    </div>
    """,
    unsafe_allow_html=True,
)


with st.sidebar:
    st.markdown("**About this app**")
    st.caption(
        "Built on ODI/Test/T20I career leaderboards and series-history data. The predictor is a "
        "logistic-regression model trained on historical head-to-head form, and live matches come "
        f"from {live_scores.SOURCE} (no API key required)."
    )

tab_predict, tab_live = st.tabs(["📊 Series Predictor", "🔴 Live Matches"])

# ---------------------------------------------------------------- Predictor tab
with tab_predict:
    st.caption(
        "Logistic-regression model trained on historical bilateral series results "
        "(win rates, home advantage, head-to-head record) - excludes multi-team tournaments and draws."
    )

    if "series_model" not in st.session_state:
        with st.spinner("Training series prediction model..."):
            st.session_state.series_model = load_or_train()
    model = st.session_state.series_model

    fmt = st.selectbox("Format", ["ODI", "Test", "T20I"], key="predict_fmt")
    teams = model.teams_by_format.get(fmt, [])
    col1, col2 = st.columns(2)
    with col1:
        team_a = st.selectbox("Touring / Team A", teams, key="team_a")
    with col2:
        default_b_index = 1 if len(teams) > 1 else 0
        team_b = st.selectbox("Host / Team B", teams, index=default_b_index, key="team_b")
    neutral = st.checkbox("Neutral venue (no home advantage)")

    def _pct(v):
        return "-" if v is None else f"{v:.1%}"

    def _team_card(team: str, stats: dict):
        st.markdown(
            f"""
            <div class="team-card">
                <h4>{html.escape(team)}</h4>
                <div class="stat-row"><span>Series played</span><b>{stats['series_played']}</b></div>
                <div class="stat-row"><span>Series won</span><b>{stats['series_won']}</b></div>
                <div class="stat-row"><span>Win rate</span><b>{_pct(stats['win_rate'])}</b></div>
                <div class="stat-row"><span>Home win rate</span><b>{_pct(stats['home_win_rate'])}</b></div>
                <div class="stat-row"><span>Away win rate</span><b>{_pct(stats['away_win_rate'])}</b></div>
            </div>
            """,
            unsafe_allow_html=True,
        )

    if st.button("Predict winner", type="primary"):
        if team_a == team_b:
            st.error("Pick two different teams.")
        else:
            prob_a = model.predict_proba(team_a, team_b, fmt, neutral=neutral)
            pct_a, pct_b = prob_a * 100, (1 - prob_a) * 100
            st.markdown(
                f"""
                <div class="prob-bar-wrap">
                    <div class="prob-bar">
                        <div class="prob-a" style="width:{pct_a:.1f}%">{html.escape(team_a)} {pct_a:.1f}%</div>
                        <div class="prob-b" style="width:{pct_b:.1f}%">{pct_b:.1f}% {html.escape(team_b)}</div>
                    </div>
                </div>
                """,
                unsafe_allow_html=True,
            )
            c1, c2 = st.columns(2)
            with c1:
                _team_card(team_a, model.get_team_summary(team_a, fmt))
            with c2:
                _team_card(team_b, model.get_team_summary(team_b, fmt))

# ---------------------------------------------------------------- Live tab
with tab_live:
    st.caption(f"Current, recent and upcoming matches from {live_scores.SOURCE}, with a historical series estimate.")
    if st.button("Fetch current matches"):
        try:
            matches = live_scores.get_current_matches_feed()["matches"]
        except live_scores.LiveScoresError as exc:
            st.error(str(exc))
            matches = []

        if not matches:
            st.info("No current matches right now.")

        model = st.session_state.get("series_model") or load_or_train()
        formats = {"t20": "T20I", "odi": "ODI", "test": "Test"}
        for match in matches:
            teams = match["teams"]
            with st.container(border=True):
                st.markdown(f'<div class="match-card"><h4>{html.escape(match["name"])}</h4></div>', unsafe_allow_html=True)
                st.caption(" | ".join(part for part in (match.get("series"), match.get("description"), match.get("status")) if part))
                for innings in match["score"]:
                    st.write(f"{innings['inning']}: **{innings['r']}/{innings['w']}** ({innings['o']} ov)")
                fmt = formats.get(match.get("match_type") or "")
                if match.get("international") and fmt and len(teams) == 2:
                    known_teams = set(model.teams_by_format.get(fmt, []))
                    if teams[0] in known_teams and teams[1] in known_teams:
                        prob = model.predict_proba(teams[0], teams[1], fmt, neutral=True)
                        st.write(f"Historical series estimate: **{teams[0]}** win probability = {prob:.1%}")
