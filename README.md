# Ballsense
> **The AI-Powered Cricket Workspace, Simulation Engine & 3D Interactive Stadium**

[![React](https://img.shields.io/badge/React-18.3.1-blue?logo=react)](https://reactjs.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-Python-009688?logo=fastapi)](https://fastapi.tiangolo.com/)
[![Three.js](https://img.shields.io/badge/Three.js-3D_Arena-black?logo=three.js)](https://threejs.org/)
[![Machine Learning](https://img.shields.io/badge/ML-Logistic_Regression_%26_Empirical_Simulator-orange)](#machine-learning--analytics)
[![Google Gemini API](https://img.shields.io/badge/AI-Gemini_Function_Calling-8E75B2?logo=google)](https://ai.google.dev/)

**Ballsense** is an all-in-one cricket analytics, predictive intelligence, and gaming platform. Built on career leaderboards, historical bilateral series results, and **4.4M+ ball-by-ball international deliveries**, Ballsense merges real-time live match tracking with AI-driven statistical analysis, empirical Monte Carlo chase simulations, and a fully interactive 3D stadium game.

---

## What Makes Ballsense Unique?

Ballsense goes beyond static stat tables by combining data science, generative AI, and real-time 3D web graphics into a single responsive application:

### 1. Fact-Grounded AI Analyst (Zero Hallucinations)
* **Executable SQL Synthesis**: Unlike traditional LLM chatbots that generate unverified stats, the **Cricket Assistant** uses Google Gemini function-calling to translate natural language questions into safe, read-only SQL queries executed live against a local SQLite database.
* **Grounded Answers**: Responses are generated strictly from actual database results, accompanied by structured data tables and analytical takeaways.

### 2. What-If Scenario Lab (10,000 Matched Monte Carlo Simulations)
* **Empirical Chase Model**: Simulates limited-overs chases ball-by-ball using an empirical joint probability model trained on **3,240+ international second-innings matches**.
* **Dynamic Condition Matrix**: Accounts for match format (T20 vs. ODI), innings phase (*Powerplay*, *Middle*, *Death*), wickets lost ($0-2, 3-5, 6-9$), and extras (*wides* and *no-balls*).
* **Parallel Worker Engine**: Runs 10,000 matched simulations per scenario in a Web Worker using synchronized seeds, providing $95\%$ Wilson confidence intervals without freezing the UI.
* **Live Match Cloning**: Seamlessly imports live second-innings match situations into the lab to simulate custom "what-if" strategic changes.

### 3. Nightfall 3D Stadium & Adaptive Hand Cricket Engine
* **Interactive 3D Arena**: A procedural floodlit stadium built with Three.js featuring instanced crowd animation, dynamic floodlight shadows, realistic player rigs, overarm bowling actions, and directional shot gaps.
* **Detailed Player Avatars**: Anatomical proportions, sculpted faces, varied skin tones, fingers, helmet grilles, shaped pads and shoes, numbered fabric jerseys, and continuous skinned limbs. These are procedural game characters, not photorealistic scans or player likenesses.
* **Private Online Duels**: Two-player rooms with invite codes and links, server-controlled toss and scoring, hidden locked picks, reconnect support, turn deadlines, and mutually accepted rematches. Solo mode and its saved record remain separate.
* **Physics & Presentation Realism**: Features reactive fielders with 4.5 unit/sec chase speeds, two-handed keeper gathers, dislodged bails, precommitted $30\%$ overthrow variations, safe direct hits, boundary cheer squads, fireworks, and Man of the Match trophy presentations.
* **Adaptive AI Opponent**: Trained on **286,000+ T20 deliveries** to learn opponent hand patterns, adapt to required run rates, and optimize boundary prevention.

### 4. Leakage-Free Series Predictor
* **Time-Ordered Logistic Regression**: Predicts bilateral series win probabilities for ODI, Test, and T20I matchups.
* **No Future Data Leakage**: Features are constructed strictly from time-ordered historical records (rolling win rates, home/away splits, head-to-head records) with symmetric neutral-venue handling.

### 5. Local-First Matchup Notebook
* **In-Browser Comparison Storage**: Saves head-to-head player comparison snapshots locally using `localStorage`. Re-opening a saved snapshot restores instant stats and cached AI insights without burning extra API quota.

### 6. Dream XI Season Sim (IPL, WPL, T20I, ODI and Test)
* **Every player, every stat**: Browse the IPL (2008-2026), the Women's Premier League (2023-2026) and men's T20I, ODI and Test cricket (2003 onwards) with 1-99 BAT, BOWL and OVR ratings, traits, season-by-season and career batting, bowling and fielding lines, and phase splits.
* **Spin and draft**: The draft spins by itself: a reel of team-seasons slides past and stops on a random team and year, then deals out that side's 15 most-used players with their ratings for that season (and how the real side finished). Take one and the next spin starts on its own; after eleven you have an XI. A pick is final. Picks that would leave you without a keeper, six batters or enough bowling overs (or over the overseas limit in the leagues) are locked, so every draft can be completed. You can reorder the batting order before the season.
* **One team, one season**: A team plays a single season. Once it has, the XI is frozen and the only way on is a fresh draft from scratch (there is no replaying or saving the same XI). Name your team from the Your XI panel or the season setup before the season (a blank name plays as "My XI"); the name is the one thing kept for your next draft.
* **Pick your captain**: See each player's rating and how many matches they have captained (from Wikipedia's captain lists), with the most experienced captain suggested. The captain is named on every scorecard and in the season story; results come from the ratings, not from who leads.
* **Ball-by-ball season engine**: A Web Worker plays every delivery (extras, run-outs, per-phase bowling plans). Tests have follow-ons, declarations, new-ball and fourth-innings effects, and draws. Each season's engine is calibrated so the real sides replay that season's run rates and wicket rates.
* **Seasons with the full trimmings**: Fixtures, real playoff formats (IPL Qualifier/Eliminator, WPL eliminator, international semi-finals, a Test final), full scorecards with fall of wickets, awards, records and your players' season lines. Run up to 1,000 seasons for title odds with 95% Wilson intervals.
* **Everything is optional**: Pick any competition, or just explore the stats without ever drafting an XI. Data comes from [Cricsheet](https://cricsheet.org) ball-by-ball files (ODC-BY licence), built offline into compact JSON; captaincy records come from Wikipedia's captain lists (CC BY-SA).

---

## Key Features

| Tab | Feature | Highlights |
|---|---|---|
| **Home / Overview** | **Match Centre** | Full-screen landing banner, quick feature launchpad, feed status, and instant navigation. |
| **Cricket Assistant** | **AI SQL Chat** | Natural language queries $\rightarrow$ validated SQL execution against 4.4M+ ball dataset. |
| **Series Predictor** | **ML Matchup Predictor** | Win probability predictions with custom team kit color mapping and historical stats breakdown. |
| **Live Matches** | **Real-Time Tracker** | CricAPI live feed with scores, venue, toss info, 5-min caching, rate-limit protection, and What-If cloning. |
| **Analytics** | **Global & Team Analytics** | Filterable career leaderboards across formats, team yearly trends, economy leaders, and series win rates. |
| **Player Comparison** | **Head-to-Head Comparison** | Side-by-side batting/bowling career metrics with visual Recharts cards and in-browser Notebook storage. |
| **What If Lab** | **Monte Carlo Chase Lab** | 10,000 matched simulations, interactive scenario controls, user prediction challenges, and score progression charts. |
| **Hand Cricket** | **3D Nightfall Arena** | XState rules engine, 3D stadium graphics, adaptive opponent, camera modes, cheer squads, and ceremony cutscenes. |
| **Dream XI Sim** | **Spin, Draft, Win** | Ratings and full stats for every IPL, WPL, T20I, ODI and Test player, a spin-the-team-and-year draft with a captain pick, and ball-by-ball season simulations with scorecards, awards and title odds. |

---

## Tech Stack & Architecture

```mermaid
graph TD
    User([User Browser]) <--> React[React 18 / Vite Frontend]
    React <--> WebWorker[Web Worker / 10,000 Monte Carlo Chases]
    React <--> ThreeJS[Three.js 3D Stadium & XState Game Engine]
    React <--> FastAPI[FastAPI Backend / Python 3.11+]
    FastAPI <--> SQLite[(SQLite Stats Database)]
    FastAPI <--> Gemini[Google Gemini API / SQL Tool Calling]
    FastAPI <--> CricAPI[CricAPI Live Match Feed]
    FastAPI <--> ML[Scikit-learn Logistic Regression Model]
```

### Frontend
* **Framework**: React 18.3, Vite 5
* **Graphics & 3D**: Three.js (Procedural geometries, instanced meshes, custom shaders/lighting)
* **State Management**: XState v5 (Game state machine) & React Hooks
* **Charts & Styling**: Recharts 3.0, Lucide React Icons, Custom Responsive CSS (Charcoal & Emerald palette)
* **Utilities**: Seedrandom (Deterministic simulation reproducibility)

### Backend
* **API Framework**: FastAPI, Uvicorn
* **Data Processing**: Pandas, PyArrow (Parquet streaming caches), SQLite3, NumPy
* **Machine Learning**: Scikit-Learn (Logistic Regression classifier), Joblib
* **External APIs**: Google GenAI SDK (Gemini Interaction API), CricAPI REST Client

---

## Project Structure

```
Cricket/
├── app.py                      # Streamlit alternative interface
├── requirements.txt            # Python dependencies
├── backend/
│   ├── main.py                 # FastAPI application entry & core routes
│   └── routes/                 # Specialized API routers (dashboard, player_comparison)
├── dataset/                    # Ball-by-ball CSV data & static leaderboards
│   └── ball_by_ball_data.csv   # 4.4M+ ball-by-ball dataset (2003-2024)
├── data/                       # Serialized models & Parquet caches
│   └── series_model.joblib     # Trained Series Predictor model
├── src/                        # Python business logic & ML scripts
│   ├── ballbyball_stats.py     # Streaming CSV aggregator & Parquet cache builder
│   ├── build_dream_data.py     # Cricsheet JSON -> compact Dream XI data for 5 competitions
│   ├── chat_assistant.py       # Gemini SQL tool-calling engine
│   ├── cricapi_client.py       # Live score API client with TTL caching & retry logic
│   ├── db.py                   # SQLite database connection & schema helpers
│   ├── dream_captains.py       # Wikipedia captain lists -> matches captained per player (Dream XI)
│   ├── player_stats.py         # Player search, profile canonicalization & stats merging
│   ├── series_predictor.py     # Series Predictor feature engineering & training
│   ├── train_chase_model.py    # Empirical What-If Chase Model trainer
│   └── train_hand_opponent.py  # Adaptive Hand Cricket AI trainer
├── frontend/                   # React SPA
│   ├── package.json            # Node dependencies
│   ├── vite.config.js          # Vite build configuration with polling
│   └── src/
│       ├── App.jsx             # Root layout & tab router
│       ├── api.js              # Backend API client
│       ├── components/         # React UI components & 3D Arena wrappers
│       │   ├── HandCricketTab.jsx # 3D Stadium & Game Controls
│       │   ├── WhatIfTab.jsx   # Monte Carlo Chase Simulator UI & Guide
│       │   ├── DreamTab.jsx    # Dream XI Season Sim shell (Dream*.jsx: draft, captain, season, players, stats)
│       │   ├── Wordmark.jsx    # Shared Ballsense branding component
│       │   └── ...
│       └── lib/                # Core frontend business logic & Web Workers
│           ├── chaseModel.json # Trained empirical delivery distribution artifact
│           ├── cricketGames.js # XState machine & chase simulation engine
│           ├── cricketWorker.js# Parallel Web Worker for 10,000 chase trials
│           ├── dream/          # Generated Dream XI data, one JSON per competition
│           ├── dreamModel.js   # Outcome counts -> shrunk ratings and traits
│           ├── dreamDraft.js   # Spin draft: random team-season, 15-player squads, pick locks, captain ranking
│           ├── dreamMatch.js   # Ball-by-ball match engine (T20/ODI and Test) + calibration
│           ├── dreamSeason.js  # Fixtures, playoffs, tables, awards and title odds
│           └── dreamWorker.js  # Runs seasons and odds off the UI thread
└── tests/                      # Python backend unit tests
```

---

## Installation & Setup

### Prerequisites
* **Python**: 3.11 or higher
* **Node.js**: v18 or higher (v20+ recommended)
* **npm**: 9+

---

### 1. Backend Setup

> **Note for OneDrive Users**: If working inside a OneDrive-synced folder, create the virtual environment outside OneDrive (e.g. `C:\venvs\cricket-ai`) to avoid file-locking stalls during `pip install`.

```powershell
# Create virtual environment
python -m venv .venv

# Activate virtual environment
# Windows PowerShell:
.venv\Scripts\Activate.ps1
# macOS/Linux:
# source .venv/bin/activate

# Install Python dependencies
pip install -r requirements.txt

# Configure environment variables
copy .env.example .env
```

Edit `.env` and add your API keys:
```env
GEMINI_API_KEY=your_gemini_api_key_here
CRICAPI_KEY=your_cricapi_key_here
```

*(Optional: You can specify backup Gemini keys `GEMINI_API_KEY_2`, `GEMINI_API_KEY_3` for automatic failover).*

---

### 2. Frontend Setup

```powershell
cd frontend
npm install
```

---

## Running the Application

### Start the FastAPI Backend
From the repository root:
```powershell
uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

### Start the React Dev Server
In a second terminal:
```powershell
cd frontend
npm run dev
```

Open **http://localhost:5173** in your browser. The Vite dev server automatically proxies `/api/*` requests to FastAPI on port 8000.

### Play Hand Cricket With a Friend

1. Open **Hand Cricket > Online 1v1**. Enter a name, choose overs and wickets, and create a private room. The creator is the **Home captain**, wearing blue.
2. Share the six-character room code or the invite link. Your friend joins as the **Away captain**, wearing yellow. Both screens show the captains, their roles, and their connection/readiness status.
3. Both players select **Ready for toss**. Only the **Away captain** calls **Heads** or **Tails**. Both watch the same server-timed coin flip, landing, and result. Each selects **Continue**, the captains shake hands, and only then can the toss winner choose **Bat first** or **Bowl first**. Both players confirm they are ready to play.
4. Each player locks a number from 1 to 6. The server reveals neither pending number until both have submitted. Matching numbers take a wicket; otherwise the batter's number scores. The existing five rule is preserved: four batting runs plus one counted no-ball extra, without a free hit.
5. Both players confirm the innings change. After the result, either can request a rematch; both must accept before the game resets.

Tied hand-cricket matches continue into a Super Over in both modes: **3 balls per side for a 1-over match**, or **6 balls per side for every other match format**, with a maximum of two wickets per side. The side that chased in the previous round bats first. Another tied Super Over starts another round with the same ball limit and reversed batting order. Online play waits for both players to be ready. The scorecard keeps the original match and each Super Over separate; the final result, win record, celebration, and match award wait for a winner. Existing hand scoring, including the counted five-run no-ball variant, is unchanged.

Dismissals are sampled evenly from the eligible outcomes in both modes, rather than converting ineligible outcomes into catches. Run-outs are limited to 1-3 run attempts. An attempted boundary can be caught, bowled, or LBW on an appropriate length; short balls can be played onto the stumps but cannot produce LBW. Boundary attempts cannot be caught by the keeper. Wickets score zero runs; successful hand values still score exactly their value, including the existing five-run variant above. These are hand-cricket rules and presentation choices, not a simulation of every cricket law.

Overthrows continue along the incoming throw's direction, bounce and slow on the ground, and finish with the keeper gathering the ball. One third of the precommitted overthrow variants strike the stumps and deflect, dislodging the bails at contact; the batters have completed their first run safely, so this does not create an extra wicket or change the hand score. Held balls stop spinning and leave no flight trail. The umpire stands behind the bowler's-end stumps, clear of the run-up, and signals four and six before the celebration. Five shows the no-ball signal followed by the four signal. Inputs unlock only after the complete presentation and player recovery.

Each delivery finishes its running, fielding, or wicket sequence, then smoothly returns players to their starting positions before the next pick unlocks. Completed results remain in the scorecard, not as a frozen arena scene. Reduced-motion and unavailable-3D modes also advance automatically.

For phones or laptops on the same trusted network, start the frontend with:

```powershell
npm --prefix frontend run dev -- --host 0.0.0.0
```

Open the **Network** URL printed by Vite on both devices, rather than `localhost`. Invite links use the address currently open in the browser, so create the room from that network address when sharing with another device. Windows Firewall or a corporate network may block device-to-device connections; only allow access on networks where it is permitted. The backend can remain bound to `127.0.0.1` because Vite proxies HTTP and WebSocket traffic. To use another backend port, set `VITE_API_PROXY_TARGET` to its HTTP URL before starting Vite.

Room sessions use private, randomly generated seat tokens stored in `sessionStorage`; they are not included in invite links or shared match snapshots. Refreshing the same tab reconnects to the same seat without rerolling the toss or restarting its animation. Opening a seat in another tab replaces the previous connection. A disconnected player has 60 seconds to reconnect, and picks already accepted by the server stay locked. Normal turns and ready/choice phases have a 45-second deadline. Missing an assigned toss call or batting choice forfeits the match. For shared ready and number-pick phases, if one player acts and the other times out, the active player wins; if neither acts, the match is abandoned. Reveal phases advance after both animations finish, with a 45-second fallback. Explicitly leaving an unfinished match forfeits it. Solo records are not modified by multiplayer games.

Solo and multiplayer share the upgraded stadium: covered spectator stands, textured turf, boundary advertising, and in-ground screens displaying the actual team names and scores. A separate broadcast score strip keeps totals clear of the pitch. Broadcast, pitch, and director cameras, reduced motion, sound, and fullscreen remain available.

**Hosting limits:** This version uses in-memory rooms in **one Uvicorn worker**, with up to 200 rooms and 15-minute inactive-room expiry. Server restarts remove rooms; there are no accounts, public matchmaking, permanent leaderboards, or database-backed match history. No cricket-data API or AI key is needed for multiplayer itself. For internet play, deploy the frontend and backend behind HTTPS with WebSocket upgrades (`wss://`), allow the exact frontend origins in `CORS_ORIGINS`, and apply edge rate/connection limits. Do not expose the Vite development server as a public production service. Multiple workers or persistent rooms require a shared store and coordination, such as Redis.

#### Separate Render Services

For the current frontend static site and backend web service, configure:

| Render service | Environment variable | Value |
| --- | --- | --- |
| Frontend | `VITE_API_BASE` | `https://ball-sense.onrender.com/api` |
| Backend | `CORS_ORIGINS` | `https://ballsense-frontend.onrender.com` |

The frontend URL in `CORS_ORIGINS` must not have a trailing slash. The backend should run from the repository root with `uvicorn backend.main:app --host 0.0.0.0 --port $PORT --workers 1`.

Deploy the updated source and rebuild the frontend after setting `VITE_API_BASE`: Vite embeds this value at build time. On Render, use **Manual Deploy > Clear build cache & deploy** for the frontend if an older build is still being served. Restarting only the backend does not update the static frontend.

Room creation uses `https://ball-sense.onrender.com/api/hand/rooms`, joining uses `https://ball-sense.onrender.com/api/hand/rooms/{code}/join`, and room sockets use `wss://ball-sense.onrender.com/api/hand/rooms/{code}/ws`. Invite links stay on the frontend site. Vite's development proxy (`VITE_API_PROXY_TARGET`) does not run on a deployed static site, and an SPA rewrite is not an API proxy. A successful-looking response from the frontend's `/api/hand/rooms` that contains no room JSON indicates incorrect routing, not an invalid invite code.

Focused multiplayer verification:

```powershell
python -m unittest discover -s tests -p test_hand_multiplayer.py -v
node --test frontend/src/lib/handMultiplayer.test.js frontend/src/lib/cricketAvatar.test.js
```

---

## Machine Learning & Model Training

Ballsense includes reproducible Python training scripts for offline model generation:

### 1. Rebuild the Empirical Chase Model
Trains the What-If Lab delivery distributions on 3,240+ international second-innings matches and measures held-out log loss:
```powershell
python -m src.train_chase_model
```
*Output*: Generates `frontend/src/lib/chaseModel.json`.

**Held-Out Delivery Fit Evaluation**:
On 50,000+ held-out legal deliveries from 2024 onward, negative log-likelihood (lower is better) improved over fixed baselines:
* **T20**: $1.5211 \rightarrow \mathbf{1.4835}$
* **ODI**: $1.2931 \rightarrow \mathbf{1.2255}$

---

### 2. Rebuild the Hand Cricket Adaptive AI
Fits phase-conditioned scoring tendencies and transition distributions from 286,000+ T20 deliveries:
```powershell
python src/train_hand_opponent.py
```
*Output*: Generates `frontend/src/lib/cricketTraining.js`.

---

### 3. Retrain the Series Predictor
Fits the time-ordered Logistic Regression classifier on bilateral series records:
```powershell
python -m src.series_predictor
```
*Output*: Serializes the pipeline to `data/series_model.joblib`.

---

### 4. Rebuild the Dream XI Data
Turns [Cricsheet](https://cricsheet.org) ball-by-ball JSON into per-competition outcome counts, exact stats, real standings and ratings inputs:
```powershell
# IPL needs ipl_json.zip (or an extracted ipl_json/) in the repo root; --download fetches everything else
python -m src.build_dream_data --download

# Rebuild only some competitions (ipl, wpl, t20i, odi, test), skipping the optional CSV player metadata
python -m src.build_dream_data ipl wpl --no-meta
```
*Output*: Generates `frontend/src/lib/dream/{ipl,wpl,t20i,odi,test}.json` (about 5 MB in total). Raw downloads land in `dataset/cricsheet/` (git-ignored). Cricsheet data is licensed ODC-BY.

Captain records are not in Cricsheet. `--download` also fetches Wikipedia's captain lists (CC BY-SA; the IPL list and each Full Member's Test, ODI and T20I captains), cached in `dataset/cricsheet/_captains.json`, and `src/dream_captains.py` matches them to players by name (an ambiguous name is left unmatched, never guessed). The Women's Premier League has no such list, so its 2023-26 season captains are a small table in that file. Counts can include matches from before the data begins.

---

## Testing & Verification

Ballsense includes 48+ Node unit tests covering deterministic simulation reproducibility, XState game state transitions, 20,000 seeded presentation cases, and storage fallback behavior, plus ball-by-ball engine, calibration, season and rules tests for the Dream XI Sim (`frontend/src/lib/dream*.test.js`), alongside Python unit tests for live data, ML logic and the Dream XI data pipeline (`tests/test_dream_data.py`).

```powershell
# Run frontend unit tests
npm --prefix frontend test

# Run Python backend unit tests
python -m unittest discover -s tests -p "test_*.py" -v

# Verify production build
npm --prefix frontend run build
```

---

## Contributing & License

Contributions, issues, and feature requests are welcome!
Feel free to open an issue or submit a pull request.

Distributed under the **MIT License**.

---

<p align="center">
  <b>Ballsense</b> • Beyond the boundary.
</p>
live filters, stale-score recovery, and snapshot import. Live UI success cases were checked
with explicitly labelled test fixtures because the configured account reported quota exhaustion.

## Visual Asset

The locally bundled stadium photograph (`frontend/public/cricket-ground.jpg`) is from
[Unsplash](https://images.unsplash.com/photo-1540747913346-19e32dc3e97e), used under the
[Unsplash license](https://unsplash.com/license). Country flags use FlagCDN with an initials
fallback. Game hand and pitch illustrations are local SVG; font requests use Google Fonts
with local system fallbacks.

## Run (Streamlit alternative)

```powershell
streamlit run app.py
```

The first run builds `data/cricket.db` (SQLite) and `data/series_model.joblib` automatically.
Delete either file to force a rebuild after changing the CSVs.

## Notes / limitations

- The Dream XI Sim covers men's IPL, the Women's Premier League and men's T20I/ODI/Test cricket between
  the 11 ICC Full Members (Afghanistan's matches are withheld by Cricsheet; women's internationals are
  not included). Matches abandoned without a ball bowled are not in the data. Ratings, prices and
  simulated results are model outputs, not predictions.
- The leaderboard CSVs contain only *top all-time* career rows, not the full player pool.
- The series predictor only trains on rows it can confidently parse into two competing teams
  (bilateral series or two-team neutral-venue matches); multi-team tournaments (tri-series,
  World Cups, etc.) and draws/ties/no-results are excluded from training for label clarity.
- No API keys are stored in code - both are read from environment variables via `.env`
  (which is git-ignored). Get your own free keys from [aistudio.google.com/apikey](https://aistudio.google.com/apikey)
  (Gemini) and cricapi.com (CricAPI).
- If the Live Matches tab fails with a TLS/SSL certificate error, you're likely on a
  corporate network/VPN that intercepts TLS traffic. `pip-system-certs` (already in
  `requirements.txt`) fixes this for most Windows corporate networks by using the OS
  certificate store instead of the bundled certifi CAs - it does **not** disable
  verification. If it's still not enough, ask IT for the corporate root CA (a `.pem` file)
  and set `CRICAPI_CA_BUNDLE=<path-to-cert.pem>` in `.env` as a fallback.

