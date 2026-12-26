# Ballsense
> **The Cricket Workspace, Simulation Engine & 3D Interactive Stadium**

[![React](https://img.shields.io/badge/React-18.3.1-blue?logo=react)](https://reactjs.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-Python-009688?logo=fastapi)](https://fastapi.tiangolo.com/)
[![Three.js](https://img.shields.io/badge/Three.js-3D_Arena-black?logo=three.js)](https://threejs.org/)
[![Machine Learning](https://img.shields.io/badge/ML-Logistic_Regression_%26_Empirical_Simulator-orange)](#machine-learning--analytics)
[![Live scores](https://img.shields.io/badge/Live-ESPNcricinfo_feed-d32f2f)](#1-live-match-centre)

**Ballsense** is an all-in-one cricket analytics, predictive intelligence, and gaming platform. Built on career leaderboards, historical bilateral series results, and **4.4M+ ball-by-ball international deliveries**, Ballsense merges real-time live match tracking and scorecards with statistical analysis, empirical Monte Carlo chase simulations, and a fully interactive 3D stadium game.

---

## What Makes Ballsense Unique?

Ballsense goes beyond static stat tables by combining data science, live data, and real-time 3D web graphics into a single responsive application:

### 1. Live Match Centre
* **Every competition, no API key**: Every match from 7 days ago to 14 days ahead (typically 400-600 matches) from ESPN's public cricket feed (the data behind ESPNcricinfo), covering internationals, franchise leagues, women's and domestic cricket. There is no daily quota, so the feed refreshes every minute.
* **Browse by day and series**: A day strip (centred on today, with match counts), sections for live matches, fixtures soonest-first and results latest-first, plus series, format, competition and status filters.
* **Full scorecards**: Open any started match for the toss, series notes, officials and innings cards. An open live match checks for new deliveries and scores every 3 seconds while visible, refreshes immediately on return and stops at the result. The fixture card and ticker follow that match. Actual delivery latency depends on the provider.
* **Smart filters**: Filter by status, format (T20I, ODI, Test, Twenty20, List A, First-class...), international vs domestic, and search teams, series or venues. Team logos come from the feed, with national flags and initials as fallbacks.
* **Shared server cache**: The 22-day fixture list refreshes separately, every minute. Older results and later fixtures are cached for 15 minutes. Open live matches use a shared two-second detail cache and recheck the newest commentary page, reusing the previous full page. If commentary drops out, the last available deliveries stay visible with a delay notice.

### 2. What-If Scenario Lab (10,000 Matched Monte Carlo Simulations)
* **Empirical Chase Model**: Simulates limited-overs chases ball-by-ball using an empirical joint probability model trained on **3,240+ international second-innings matches**.
* **Dynamic Condition Matrix**: Accounts for match format (T20 vs. ODI), innings phase (*Powerplay*, *Middle*, *Death*), wickets lost ($0-2, 3-5, 6-9$), and extras (*wides* and *no-balls*).
* **Parallel Worker Engine**: Runs 10,000 matched simulations per scenario in a Web Worker using synchronized seeds, providing $95\%$ Wilson confidence intervals without freezing the UI.
* **Live Match Cloning**: Seamlessly imports live second-innings match situations into the lab to simulate custom "what-if" strategic changes.

### 3. Nightfall 3D Stadium & Adaptive Hand Cricket Engine
* **Interactive 3D Arena**: A procedural floodlit stadium built with Three.js featuring instanced crowd animation, dynamic floodlight shadows, realistic player rigs, overarm bowling actions, and directional shot gaps.
* **Detailed Player Avatars**: Hand Cricket and Chase Challenge share articulated cricketers, panelled kits, helmet grilles, gloves, shaped pads and a willow bat with a flat face, sculpted spine and wrapped grip. These are procedural game characters, not photorealistic scans or player likenesses.
* **IPL matchups**: Choose any two of the ten franchises and play at Wankhede, Eden Gardens, Chepauk, M. Chinnaswamy, Narendra Modi Stadium or HPCA Stadium. These are stylised grounds, with different stands, skylines and colours. The games show common names from representative 2026 XIs, not live selections. The striker, partner and bowler change as play progresses. Hand Cricket's AI profiles are separate from the playing XIs.
* **Celebrations**: Both games cut to a team-colour stage on boundaries and wickets. Four performers alternate punches, jump and land in formation. The Hand Cricket boundary routine begins after the umpire's signal.
* **Chase Challenge**: Choose one of nine T20 finishes on Easy, Medium or Hard. Use Director, Pitch, Helmet Cam or Broadcast. The stance, swing and helmet view follow the current batter's left or right hand. Pick a shot with the buttons or keys **1** Defend, **2** Rotate, **3** Attack, **4** Go Big, **5** Leave. The blue ring marks the bounce (none for a full toss). The score and next delivery update after the play, and the field map shows the last scoring shot. Reduced motion and the non-3D fallback skip the animation.
* **Private Online Duels**: Two-player rooms with invite codes and links, server-controlled toss and scoring, hidden locked picks, reconnect support, turn deadlines, and mutually accepted rematches. Solo mode and its saved record remain separate.
* **Physics & Presentation Realism**: Features reactive fielders with 4.5 unit/sec chase speeds, two-handed keeper gathers, dislodged bails, precommitted $30\%$ overthrow variations, safe direct hits, boundary cheer squads, fireworks, and Man of the Match trophy presentations.
* **Adaptive AI Opponent**: Trained on **286,000+ T20 deliveries** to learn opponent hand patterns, adapt to required run rates, and optimize boundary prevention.

### 4. Leakage-Free Series Predictor
* **Time-Ordered Logistic Regression**: Predicts bilateral series win probabilities for ODI, Test, and T20I matchups.
* **No Future Data Leakage**: Features are constructed strictly from time-ordered historical records (rolling win rates, home/away splits, head-to-head records) with symmetric neutral-venue handling.

### 5. Local-First Matchup Notebook
* **Key edges**: Every comparison lists who leads on runs, average, strike rate, hundreds, wickets, economy and bowling average in each format, computed directly from the stats (bowling rate edges require wickets from both players).
* **In-Browser Comparison Storage**: Saves head-to-head player comparison snapshots locally using `localStorage`, so re-opening a saved matchup is instant.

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
| **Series Predictor** | **ML Matchup Predictor** | Win probability predictions with custom team kit color mapping and historical stats breakdown. |
| **Live Matches** | **Real-Time Tracker** | Scores, logos, full scorecards, toss, filters and What-If cloning. Open matches check for new deliveries every 3 seconds; the fixture list refreshes every minute. |
| **Analytics** | **Global & Team Analytics** | Filterable career leaderboards across formats, team yearly trends, economy leaders, and series win rates. |
| **Player Comparison** | **Head-to-Head Comparison** | Side-by-side batting/bowling career metrics with visual Recharts cards and in-browser Notebook storage. |
| **What If Lab** | **Monte Carlo Chase Lab** | 10,000 matched simulations, interactive scenario controls, user prediction challenges, and score progression charts. |
| **Hand Cricket** | **3D Nightfall Arena** | XState rules engine, 3D stadium graphics, adaptive opponent, camera modes, cheer squads, and ceremony cutscenes. |
| **Chase Challenge** | **3D T20 finishes** | Nine scenarios, five shot choices, a batter's-eye camera, an end-on broadcast camera and full-screen play. |
| **Dream XI Sim** | **Spin, Draft, Win** | Ratings and full stats for every IPL, WPL, T20I, ODI and Test player, a spin-the-team-and-year draft with a captain pick, and ball-by-ball season simulations with scorecards, awards and title odds. |
| **IPL Auction** | **Solo or 2-10 owners** | Bid for an eleven against friends and computer owners, name a captain and play a 74-match season with all ten auction teams. |
| **Guess the Player** | **Daily Puzzle** | One mystery international from the twelve Test nations a day, new at midnight India time (IST). Each guess shows six clues marked green (match), amber (close) or unlit: country, role, batting hand, bowling, age (arrow towards the answer) and clubs. Eight guesses. Results share as a spoiler-free grid with a link straight to the game. Streak, win rate and guess distribution saved in the browser; the server checks every guess so far on each request, so the answer stays hidden until a win or eight different misses. |
| **Scores Ticker** | **Match Strip** | Click a score for the full scorecard and player of the match. Chase Challenge hides the strip to leave more room for the pitch. |

---

## Tech Stack & Architecture

```mermaid
graph TD
    User([User Browser]) <--> React[React 18 / Vite Frontend]
    React <--> WebWorker[Web Worker / 10,000 Monte Carlo Chases]
    React <--> ThreeJS[Three.js 3D Stadium & XState Game Engine]
    React <--> FastAPI[FastAPI Backend / Python 3.11+]
    FastAPI <--> CSV[(Leaderboards, series & ball-by-ball data)]
    FastAPI <--> ESPN[ESPNcricinfo public feed / Live scores & scorecards]
    FastAPI <--> ML[Scikit-learn Logistic Regression Model]
```

### Frontend
* **Framework**: React 18.3, Vite 5
* **Graphics & 3D**: Three.js (Procedural geometries, instanced meshes, custom shaders/lighting)
* **State Management**: XState v5 (Game state machine) & React Hooks
* **Charts & Styling**: Recharts 3.0, Lucide React Icons, Custom Responsive CSS ("Floodlit pitch" palette: night-outfield green, chalk white, trophy gold; labelled sidebar on desktop and a scrollable tab bar on narrow screens)
* **Utilities**: Seedrandom (Deterministic simulation reproducibility)

### Backend
* **API Framework**: FastAPI, Uvicorn
* **Data Processing**: Pandas, PyArrow (Parquet streaming caches), NumPy
* **Machine Learning**: Scikit-Learn (Logistic Regression classifier), Joblib
* **External data**: ESPN public cricket API (no key), via a pooled `requests` session with a shared TTL cache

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
│   ├── build_player_bios.py    # Everyday names, birth dates & roles (Wikipedia + Cricinfo) -> data/player_bios.json
│   ├── live_scores.py          # Keyless ESPN live feed + scorecards, normalised & cached
│   ├── build_guess_players.py  # Guess the Player data (Cricsheet + Wikipedia + ESPNcricinfo) -> data/guess_players.json
│   ├── daily_game.py           # Guess the Player: daily pick, clue tiles and answer checking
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
│           ├── chaseScenario.js# Dependency-free chase validation & live-match import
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

```

No API keys are required. `.env.example` lists optional settings (`CORS_ORIGINS`, and
`LIVE_SCORES_CA_BUNDLE` for networks that intercept TLS); copy it to `.env` only if you need them.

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
uvicorn backend.main:app --host 127.0.0.1 --port 8000 --reload
```
`--reload` restarts the server when Python files change; leave it off in production. Inside a OneDrive-synced folder, OneDrive's own file activity can trigger spurious reloads, so omit `--reload` there and restart manually after code changes.

### Start the React Dev Server
In a second terminal:
```powershell
cd frontend
npm run dev
```

Open **http://localhost:5173** in your browser. The Vite dev server automatically proxies `/api/*` requests to FastAPI on port 8000.

### Play Hand Cricket With a Friend

1. Open **Hand Cricket > Online 1v1**. Enter a name, choose overs, wickets, the two IPL teams and stadium, and create a private room. The creator is the **Home captain**.
2. Share the six-character room code or the invite link. Your friend joins as the **Away captain**. Both screens show the same teams, venue, captains and connection/readiness status.
3. Both players select **Ready for toss**. Only the **Away captain** calls **Heads** or **Tails**. Both watch the same server-timed coin flip, landing, and result. Each selects **Continue**, the captains shake hands, and only then can the toss winner choose **Bat first** or **Bowl first**. Both players confirm they are ready to play.
4. Each player locks a number from 1 to 6. The server reveals neither pending number until both have submitted. Matching numbers take a wicket; otherwise the batter's number scores. The existing five rule is preserved: four batting runs plus one counted no-ball extra, without a free hit.
5. Both players confirm the innings change. After the result, either can request a rematch; both must accept before the game resets.

After the toss decision, both playing XIs appear with the winning team and its choice. In solo and online games, pick your striker and non-striker when batting, the replacement after each wicket, and an eligible bowler before each over when fielding. The same bowler cannot bowl consecutive overs. The computer makes the other selection in solo play. Choices carry through the innings scorecard and reset for each Super Over.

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

### Play an IPL Auction

1. Open **IPL Auction**. Choose **Solo** for nine computer opponents, or **Create room** and share the six-character code. Friends select **Join room**, enter the code and claim different franchises. The host starts with 2-10 connected owners. Both modes need the API.
2. Bid in 1 Cr increments or pass. Each franchise has a **100 Cr virtual purse** for **11 players**: one keeper, five batting slots and five full bowling options, with at most four overseas players. The pool uses each eligible player's latest 2024-26 card. These are quick game rules, not official IPL squad or pricing rules. No real money is involved.
3. Both modes show competing bids, a 12-second clock reset by each raise, and progress toward 110 signings. Player cards show season stats and a photo when available, or initials. Computer owners bid up to private limits. The server reserves 2 Cr per empty slot. Uncontested lots close early; unsold domestic players fill any remaining gaps at base price.
4. Each franchise has **two Right to Match (RTM) cards** for players whose most recent IPL appearance in the pool was for that franchise. After bidding closes, the former team may request RTM. The leading bidder can raise once by 1 Cr or hold. The former team can then match that price. Only a successful match spends a card. All slot, overseas and purse limits still apply. An unanswered request expires, a missed final raise holds the price, and a missed match leaves the player with the leading bidder.
5. **Auto-finish my XI** delegates your remaining bids and RTM decisions, not your captain choice. Refresh the same tab to reconnect; in private rooms the computer takes over your bids after a minute offline.
6. Choose a captain from your XI. In private rooms the highest-rated player is selected after 90 seconds if you don't choose. Once all ten XIs are locked, **Start season** plays 70 league matches, Qualifier 1, the Eliminator, Qualifier 2 and the final. Every owner gets the same squads, captains and seed. Each browser simulates the same season and can reveal matches independently. The original **Dream XI Sim** spin draft remains separate.

**Hosting limits:** This version uses in-memory rooms in **one Uvicorn worker**, with up to 200 rooms and 15-minute inactive-room expiry. Server restarts remove rooms; there are no accounts, public matchmaking, permanent leaderboards, or database-backed match history. No cricket-data API or AI key is needed for multiplayer itself. For internet play, deploy the frontend and backend behind HTTPS with WebSocket upgrades (`wss://`), allow the exact frontend origins in `CORS_ORIGINS`, and apply edge rate/connection limits. Do not expose the Vite development server as a public production service. Multiple workers or persistent rooms require a shared store and coordination, such as Redis.

#### Deployment (Firebase Hosting + Cloud Run, automatic on push)

The site is served by **Firebase Hosting** and the API runs on **Cloud Run** in the same Firebase project. Every push to
`main` runs `.github/workflows/deploy.yml`: tests, then the API container, then the site (pull requests are tested only).
One-time setup and settings: [docs/DEPLOY.md](docs/DEPLOY.md).

The API runs as a single Cloud Run instance with session affinity and a 60-minute request timeout, so the in-memory
multiplayer rooms and WebSockets work. Its allowed origins (`CORS_ORIGINS`) are set by the workflow to the project's
`web.app` and `firebaseapp.com` domains. The site is built with `VITE_API_BASE` set to the deployed API URL, so room
sockets connect straight to Cloud Run (`wss://<service>.run.app/api/{game}/rooms/{code}/ws`, where `game` is `hand` or `auction`). Vite's development proxy
(`VITE_API_PROXY_TARGET`) only applies to `npm run dev`.

Focused multiplayer verification:

```powershell
python -m unittest tests.test_hand_multiplayer tests.test_ipl_auction
node --test frontend/src/lib/handMultiplayer.test.js frontend/src/lib/cricketAvatar.test.js frontend/src/lib/cricketGames.test.js frontend/src/lib/dreamSeason.test.js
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

After changing the IPL data, run `node frontend/scripts/buildIplGame.js` at the repository root to regenerate `data/ipl_game.json`. Ship the same catalogue with the API and frontend. It uses representative 2026 XIs and auction cards that qualify as a top-seven batter, a top-seven keeper or a four-over bowler. When changing the date range, refresh the generator's former-club entries for players outside the 16-player Dream XI rosters against Cricsheet match XIs. Check missing hands and headshots against the profiles linked by the Cricsheet player register.

Captain records are not in Cricsheet. `--download` also fetches Wikipedia's captain lists (CC BY-SA; the IPL list and each Full Member's Test, ODI and T20I captains), cached in `dataset/cricsheet/_captains.json`, and `src/dream_captains.py` matches them to players by name (an ambiguous name is left unmatched, never guessed). The Women's Premier League has no such list, so its 2023-26 season captains are a small table in that file. Counts can include matches from before the data begins.

### 5. Rebuild the Guess the Player Data
Refreshes the players behind the daily game (needs internet, no API keys):
```powershell
python -m src.build_guess_players
```
*Output*: Writes `data/guess_players.json` (about 1,000 men who have played Tests, ODIs or T20Is for the twelve Test nations since 2018; the possible answers are the regulars who've played lately). Cricsheet's yearly files supply who played, how much they bat and bowl (role) and their recent club sides. Cricsheet withholds Afghanistan's matches, so Afghanistan's players come from Wikipedia's lists of Afghanistan Test, ODI and T20I cricketers (linked to ESPNcricinfo through Wikidata). ESPNcricinfo's player records supply names, birth dates, batting hand, bowling style and photos. Downloads are cached in `dataset/cricsheet/` (git-ignored); commit the new JSON to ship it.

---

## Testing & Verification

Ballsense includes 48+ Node unit tests covering deterministic simulation reproducibility, XState game state transitions, 20,000 seeded presentation cases, and storage fallback behavior, plus ball-by-ball engine, calibration, season and rules tests for the Dream XI Sim (`frontend/src/lib/dream*.test.js`), alongside Python unit tests for the live feed normaliser and cache, player identity, ML logic and the Dream XI data pipeline (`tests/test_dream_data.py`).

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

The first run builds `data/series_model.joblib` automatically. Delete it to force a rebuild
after changing the CSVs.

## Notes / limitations

- The Dream XI Sim covers men's IPL, the Women's Premier League and men's T20I/ODI/Test cricket between
  the 11 ICC Full Members (Afghanistan's matches are withheld by Cricsheet; women's internationals are
  not included). Matches abandoned without a ball bowled are not in the data. Ratings, prices and
  simulated results are model outputs, not predictions.
- The leaderboard CSVs contain only *top all-time* career rows, not the full player pool.
- The series predictor only trains on rows it can confidently parse into two competing teams
  (bilateral series or two-team neutral-venue matches); multi-team tournaments (tri-series,
  World Cups, etc.) and draws/ties/no-results are excluded from training for label clarity.
- Live scores use ESPN's public (unofficial, undocumented) cricket API. It needs no key, but
  ESPN may change it without notice; the app then shows the last good scores or a clear error.
  Match scorecards show the latest innings card published by the feed.
- If the Live Matches tab fails with a TLS/SSL certificate error, you're likely on a
  corporate network/VPN that intercepts TLS traffic. `pip-system-certs` (already in
  `requirements.txt`) fixes this for most Windows corporate networks by using the OS
  certificate store instead of the bundled certifi CAs - it does **not** disable
  verification. If it's still not enough, ask IT for the corporate root CA (a `.pem` file)
  and set `LIVE_SCORES_CA_BUNDLE=<path-to-cert.pem>` in `.env` as a fallback.

