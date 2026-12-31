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
* **Internationals, IPL, BBL and SA20**: Overview, Live Matches and the ticker share one feed covering 7 days back to 14 days ahead. The International filter includes all international fixtures reported by ESPN.
* **Faster first visit**: If the first schedule request takes over 250 ms, the browser requests just the current scores (`/api/live-matches?current_only=true`). They can appear while the remaining dates load. The two requests share the server's current score panel. The homepage uses responsive stadium images and loads the match detail, game and chart code on demand.
* **Browse by day and league**: Filter by league or match status, or search by team, venue, league name or abbreviation. Live matches come first, followed by upcoming fixtures and recent results.
* **Full scorecards**: Open any started match for the toss, series notes, officials and innings cards. An open live match checks for new deliveries and scores every 3 seconds while visible, refreshes immediately on return and stops at the result. The fixture card and ticker follow that match. Actual delivery latency depends on the provider.
* **Match board**: A header split in the two teams' kit colours shows each side's score and overs, hosts and tourists, and the win chance. Live T20s and ODIs use the historical share of sides that won from the same position (shown only when at least 20 such matches exist); T20s also show the pre-match call from the Preview. The split follows the chance. Tests show no chance. The scorecard board shows one innings at a time with dismissals, extras, total, fall of wickets and bowling.
* **T20 match previews**: The Preview tab (default for upcoming T20s) compares the two XIs, shows the edge in each phase, projected first innings and win chances for either side batting first, how often each total was defended in that competition, and each side's case with batting and bowling standouts. Before the toss it uses a likely XI: the 11 squad players with the most T20s in the past year. Ratings measure each player against his competition's average in Cricsheet T20s since 2023. Rebuild with `python -m src.build_match_preview` (needs the Cricsheet zips and `people.csv` in `dataset/cricsheet/`). The build fits the win model on 2026 matches the ratings never saw and fails if it does no better than a coin flip.
* **Shared server cache**: The current panel refreshes every 3 seconds during play and every minute otherwise. Nearby dates are cached for a minute, other dates for 15 minutes. Open live matches use a shared two-second detail cache and recheck the newest commentary page, reusing the previous full page. If commentary drops out, the last available deliveries stay visible with a delay notice.

### 2. What-If Scenario Lab (10,000 Matched Monte Carlo Simulations)
* **Empirical Chase Model**: Simulates limited-overs chases ball-by-ball using an empirical joint probability model trained on **3,240+ international second-innings matches**.
* **Dynamic Condition Matrix**: Accounts for match format (T20 vs. ODI), innings phase (*Powerplay*, *Middle*, *Death*), wickets lost ($0-2, 3-5, 6-9$), and extras (*wides* and *no-balls*).
* **Parallel Worker Engine**: Runs 10,000 matched simulations per scenario in a Web Worker using synchronized seeds, providing $95\%$ Wilson confidence intervals without freezing the UI.
* **Live Match Cloning**: Seamlessly imports live second-innings match situations into the lab to simulate custom "what-if" strategic changes.

### 3. Nightfall 3D Stadium & Adaptive Hand Cricket Engine
* **Interactive 3D Arena**: A procedural floodlit stadium built with Three.js featuring instanced crowd animation, dynamic floodlight shadows, high-detail player rigs, overarm bowling actions, and directional shot gaps. Frames render to a multisampled HDR target with bloom on the floodlights, stump LEDs and fireworks, then ACES Filmic tone mapping.
* **Detailed Player Avatars**: Hand Cricket and Chase Challenge share articulated cricketers, panelled kits, helmet grilles, gloves, shaped pads and a willow bat with a flat face, sculpted spine and wrapped grip. These are procedural game characters, not photorealistic scans or player likenesses.
* **League matchups**: Choose two different franchises from the same league: IPL (10 teams), BBL (8) or SA20 (6). Play at Wankhede, Eden Gardens, Chepauk, M. Chinnaswamy, Narendra Modi Stadium or HPCA Stadium. The games use representative XIs from seasons ending in 2026, not live selections. Hand Cricket's AI profiles are separate from the playing XIs.
* **Broadcast score strip**: Chase Challenge and both Hand Cricket modes show the batting side, runs/wickets, overs, batters, bowler, latest over and required or current rate below the pitch. Each chase starts with runs and balls faced for both current batters, already included in the team score. New batters start at zero. The non-striker stands on the side opposite the bowler's run-up, whether over or around the wicket. Hand Cricket keeps the detailed innings and Super Over cards below the controls.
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

### 6. Dream XI Season Sim (IPL, BBL and SA20)
* **League data**: Browse the IPL (2008 onwards), BBL (2011/12 onwards) and SA20 (2022/23 onwards) with 1-99 BAT, BOWL and OVR ratings, traits, season-by-season and career statistics. A season spanning two calendar years is labelled by its finishing year. Unfinished BBL and SA20 seasons are available for stats, not for drafting or simulation.
* **Spin and draft**: The draft spins by itself: a reel of team-seasons slides past and stops on a random team and year, then deals out that side's 15 most-used players with their ratings for that season (and how the real side finished). Take one and the next spin starts on its own; after eleven you have an XI. A pick is final. Picks that would leave you without a keeper, six batters or enough bowling overs (or over the overseas limit in the leagues) are locked, so every draft can be completed. You can reorder the batting order before the season.
* **One team, one season**: A team plays a single season. Once it has, the XI is frozen and the only way on is a fresh draft from scratch (there is no replaying or saving the same XI). Name your team from the Your XI panel or the season setup before the season (a blank name plays as "My XI"); the name is the one thing kept for your next draft.
* **Pick your captain**: The most experienced captain is suggested when IPL captaincy records are available. BBL and SA20 use the highest-rated player instead. Results come from ratings, not from who leads.
* **Ball-by-ball season engine**: A Web Worker plays every delivery, including extras, run-outs and phase-specific bowling plans. Each season's engine is calibrated to that season's scoring and wicket rates.
* **Fixtures and playoffs**: The current formats simulate 70 IPL, 40 BBL or 30 SA20 league fixtures followed by a four-match playoff. All three use a common two-point win system in the simulator. Follow scorecards, awards and records or run up to 1,000 seasons for title odds.
* **Title odds & XI totals**: Run 100, 300 or 1,000 seasons. Each season has one champion. Titles are exact counts; the ranges alongside the percentages are 95% confidence intervals. Team runs include extras and playoff innings. The player table adds runs, wickets, fielding and awards across all seasons, keeps the best individual performances and calculates rates from combined totals.
* **Everything is optional**: Pick any competition, or just explore the stats without ever drafting an XI. Data comes from [Cricsheet](https://cricsheet.org) ball-by-ball files (ODC-BY licence), built offline into compact JSON; captaincy records come from Wikipedia's captain lists (CC BY-SA).

### 7. IPL quick games
Open a game from **The Pavilion** or use **Find a page** (Ctrl+K or Cmd+K). Rounds stay in progress when you switch tabs within the site. The games use IPL match lineups and career totals, not the auction squads. Renamed franchises count as the same club. Ranking, comparisons and Bingo draw from players with at least 25 appearances.

**Sharing across all Pavilion games:** Use **Share game** before playing or **Share score** after a round. Chat apps that support link previews can show a Ballsense card with the score or outcome. **Copy** gives you the link alone. If the share menu is unavailable, the full message is copied or shown for manual copying. Hand Cricket, IPL Auction and Bingo have separate **Share invite** links that prefill the room code; score links never include private room details.

Quick-game links replay the deal, not the answers. Shared Fours puzzles are practice copies that leave your own round and streak alone. Guess the Player always opens the current daily puzzle. Stadium games and What If Lab reopen the chosen setup; Dream XI and auction results invite friends to build their own teams rather than revealing a private draft.

Stats count up on reveal, not while you are guessing. Stat Ranking moves your picks into their actual order, Higher or Lower compares both totals with bars, Bingo traces completed lines, and Stat Hunt marks the target on the player's bar. Turn on reduced motion in your device settings to see the final values immediately. No animation changes a score or delays the next action.

* **Stat Ranking**: Start with a surprise stat or use **New round** to choose one of eight stats. All six players are shown at once. Tap a player, then a rank (or press **1-6**). No. 1 is highest. Tap a ranked player to move or swap them; the numbers stay hidden until you press **Reveal the order**. Earn 10 points per exact rank and 5 if one place away, for a maximum of 60. Compare **Actual order** and **Your order**, then replay the category or choose another.
* **Higher or Lower**: Predict whether the next player's hidden stat beats the visible number. After a correct call, the revealed player automatically becomes the next benchmark after a brief pause. A miss ends the streak. Ties are excluded.
* **Cricket Bingo**: Fill a 4-by-4 board of clubs and milestones. Each player fits at least one open tile. Rows, columns and diagonals count as lines. Fill the card before three misses.
  * **Share card** sends a friend the same solo deal with three fresh lives. After a move, **Share score** adds your score, completed lines and a spoiler-free grid (gold for completed lines, green for other hits). Use **Copy card link** or **Copy score link** for just the link. If your browser has no share menu, the full message is copied instead.
  * **Online race** (needs the API): Choose **Online race**, enter a name and **Create room**, then use **Share invite** or send the code to 1-3 friends. The host starts when everyone is connected. Everyone gets the same card and the same players in the same order, at their own pace; the server checks every tap. Rivals see how full your card is (not your answers). The first line wins; if nobody makes one, the fullest card wins. After the race, **Share score** links to a fresh solo challenge without the private room code. The host can start a rematch with a fresh card.
* **Find the Gap**: Face six real IPL deliveries (the real bowler and batter, season and over). Each ball has a length (yorker, full, good, short) and the field shades where that length can be hit; the field is set for the phase (at most two fielders outside the ring in the powerplay, five after) and the bowler type, mirrored for left-handers. Pick **Defend**, **Ground** or **Lofted**, then tap the field to aim: the bowler runs in straight away. Tap the field again, press **Swing** or Space as the ball reaches the bat (the arrow hits the red line). Before you swing, a hint shows which fielder is in your line; afterwards each result explains why (timing, shot, the fielder and how far off your line). Pure timing lofted clears the rope unless a deep fielder is right in line; a sweet ground shot into a gap goes for four; early or late swings risk a catch, and lofting a yorker risks your stumps. **Last-over chase** replays a real IPL final over (for example 14 needed, 3 wickets in hand) and ends with how the real match finished. Difficulty (Easy/Normal/Hard), sound (synthesized bat, crowd and calls), your best over, chases won and recent overs are saved on this device; **Share** posts the over. The ball and chase pool (`data/ipl_deliveries.json`) is built by `python -m src.build_gap_balls` from the IPL Cricsheet archive and the built Dream XI data.
* **Stat Hunt**: Six different clubs, each paired with a career milestone. Search by name and choose any player who meets both clues. Skip to reveal the answers.

---

## Key Features

| Tab | Feature | Highlights |
|---|---|---|
| **Home / Overview** | **Match Centre** | Switch the spotlight between matches, Stat Ranking and Dream XI. Filter the Pavilion by game type or jump directly to a page with the navigation search. Motion effects respect the device's reduced-motion preference. |
| **Series Predictor** | **ML Matchup Predictor** | Win probability predictions with custom team kit color mapping and historical stats breakdown. |
| **Live Matches** | **Real-Time Tracker** | Scores, logos, full scorecards, toss, filters and What-If cloning. Open matches check for new deliveries every 3 seconds; the fixture list refreshes every minute. |
| **Analytics** | **Global & Team Analytics** | Filterable career leaderboards across formats, team yearly trends, economy leaders, and series win rates. |
| **Player Comparison** | **Head-to-Head Comparison** | Side-by-side batting/bowling career metrics with visual Recharts cards and in-browser Notebook storage. |
| **What If Lab** | **Monte Carlo Chase Lab** | 10,000 matched simulations, interactive scenario controls, user prediction challenges, and score progression charts. |
| **Hand Cricket** | **3D Nightfall Arena** | XState rules engine, 3D stadium graphics, adaptive opponent, camera modes, cheer squads, and ceremony cutscenes. |
| **Chase Challenge** | **3D T20 finishes** | Nine scenarios, five shot choices, a batter's-eye camera, an end-on broadcast camera and full-screen play. |
| **Dream XI Sim** | **Spin, Draft, Win** | IPL, BBL and SA20 ratings and stats, a team-and-year draft, captain selection and ball-by-ball seasons with scorecards, awards and title odds. |
| **IPL Auction** | **Solo or 2-10 owners** | Bid for a squad of 18-25 against friends and computer owners, pick any XI and captain from it before each match, and play a 74-match season with all ten auction teams. |
| **Cricket Fours** | **Unlimited rounds** | Easy, Classic, Hard and Expert save separate rounds and streaks. Zimbabwe players appear only on Expert. Every board has a stats milestone. Hard and Expert require a finals connection; Expert excludes club and country-role groups. Rebuild stats and final XIs with `python -m src.build_akinator_stats` using the local Cricsheet archives. |
| **Cricket Akinator** | **Reverse quiz** | Players from the 12 Test nations, including recent IPL, BBL and SA20 players with linked profiles. Run `python -m src.build_akinator_stats` with the local match archives, player register and ESPN profile cache to refresh the league supplement and stats. Club histories can be incomplete. |
| **Guess the Player** | **Daily Puzzle** | One mystery international from the twelve Test nations a day, new at midnight India time (IST). Each guess shows six clues marked green (match), amber (close) or unlit: country, role, batting hand, bowling, age (arrow towards the answer) and clubs. Eight guesses. Results share as a spoiler-free grid with a link straight to the game. Streak, win rate and guess distribution saved in the browser; the server checks every guess so far on each request, so the answer stays hidden until a win or eight different misses. |
| **Scores Ticker** | **Match Strip** | Click a score for the full scorecard and player of the match. Chase Challenge and Hand Cricket hide the site ticker in favour of their own score strips. |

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
│   ├── build_dream_data.py     # Cricsheet JSON -> compact Dream XI league data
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

1. Open **Hand Cricket > Online 1v1**. Enter a name, choose overs, wickets, a league (IPL, BBL or SA20), two teams and a stadium, and create a private room. The creator is the **Home captain**.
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
2. Choose a starting format:
   - **Mini (2023, 2024, 2026 or 2027):** Preview each franchise's retained players and actual remaining purse. All ten teams start with those contracts, including trades. Go straight to bidding on the published shortlist, not the previous year's entire squad. The purse already accounts for retentions and adjustments; only new signings come out of it. For example, in 2026 Mumbai have 2.75 Cr and Kolkata have 64.30 Cr.
   - **Mega (2022 or 2025):** Each team gets **130 Cr** before retentions. Choose up to four players in 2022 or six in 2025 from the previous opening squad, including the bench. Set salaries in whole crore. Gujarat and Lucknow have no 2021 squad.
   - **From scratch:** Start empty with **130 Cr** per team.
3. Search the pool before bidding. Mini auctions open at the published reserve price (20 lakh = 0.20 Cr); other formats open at 1 or 2 Cr. Raises are 1 Cr. Bids reset the 12-second clock. Remaining players are listed alphabetically and drawn at random within role sets in mini and mega auctions. Squads need 18-25 players, at most eight overseas and at least one keeper. The server reserves 2 Cr for each required place after a bid and checks that every team can still finish. **Unsold** players return once if teams can still bid. Affordable players then fill short squads at base price, keepers first. Players without an eligible match card get an estimated rating of 50 and league-average match odds. The 2027 auction uses the 2026 match model.
4. Scratch gives two Right to Match (RTM) cards. Mega auctions from 2025 give one per unused retention. Mini auctions and 2022 have none. The former owner can request RTM, the leader may raise once by 1 Cr, then the former owner can match. Only a successful match spends a card.
5. **Auto-finish my squad** delegates your remaining bids and RTM decisions, not your XI. Refresh the same tab to reconnect; in private rooms the computer takes over your bids after a minute offline.
6. The season starts straight after the auction. Every team gets a default XI (best keeper, five batters and five bowlers by rating, at most four overseas) and its highest-rated player as captain. **Your XI** lets you play any 11 from your squad with a keeper and at most four overseas, and change the captain. Change it whenever you like: the server records it from the next match. The solo owner or the host plays the next match, round or the rest of the 70 league matches, Qualifier 1, the Eliminator, Qualifier 2 and the final. Every browser simulates the same season from the same squads, XIs and seed, and each match has its own seed, so a change never alters a played match. Every browser simulates the whole season, so the browser's developer tools can reveal unplayed results. The original **Dream XI Sim** spin draft remains separate.
7. **Continuing a career** keeps the squads you built, not the historical starting squads. All owners confirm next year's contracts. Keep up to 18 players at existing salaries for a mini, or up to six at whole-crore prices for a mega. Reserve 2 Cr for each required place. Released players return to bidding. Custom minis use the season budget less your own retentions. Beyond 2026, careers use the 2026 match data, a projected 130 Cr budget and a three-year mega cycle. Progress lives in the room, not a permanent save.

**Roster sources:** Player and contract facts are compiled from Wikipedia contributors' [IPL personnel changes](https://en.wikipedia.org/wiki/List_of_2027_Indian_Premier_League_personnel_changes) (annual pages 2021-2027, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)), matched to Cricsheet cards. Corrections use [Delhi 2021](https://en.wikipedia.org/wiki/Delhi_Capitals_in_2021), [Lucknow 2024](https://en.wikipedia.org/wiki/Lucknow_Super_Giants_in_2024), [Mumbai 2025](https://en.wikipedia.org/wiki/Mumbai_Indians_in_2025) and [Kolkata 2025](https://en.wikipedia.org/wiki/Kolkata_Knight_Riders_in_2025). Historical snapshots are not live transfer lists.

| Starting mini | Retained | Published IPL shortlist and reserve prices | Purses and trades |
| --- | ---: | ---: | --- |
| 2023 | 163 | [405 players](https://www.iplt20.com/cms/files/jot2qw8s50z1/i84JgHWTXB1sBKJnnYTJQ/ae2c10e65b6b601f4f065e0aed45deec/TATA_IPL_2023_Player_Auction_List.pdf) | [IPL retentions](https://www.iplt20.com/news/article/tata-ipl-2023-player-retentions-list) |
| 2024 | 173 | [333 players](https://www.iplt20.com/cms/files/jot2qw8s50z1/4uWL0ZpUcDe51UAfaVq45m/44a89146cc35057b6e4cd1349761a012/IPL_2024_Auction_List_Nov_12.pdf) | [IPL post-trade squads](https://www.iplt20.com/news/article/hardik-pandya-and-cameron-green-traded-to-mi-and-rcb) |
| 2026 | 173 | [369 players](https://www.iplt20.com/cms/files/jot2qw8s50z1/6I7aEzrceYYpeUVi2qZm3/ce1814c9d6d5b2a8e112f45202804884/TATA-IPL-2026-Auction-List-8.12.25.pdf) | [IPL retentions](https://www.iplt20.com/news/article/tata-ipl-2026-player-retentions-announced) |
| 2027 | 181 | [296 players](https://www.iplt20.com/cms/files/jot2qw8s50z1/1C2rzkzPKzoAooxX6DUxJ2/315745fb3787fc1463c336b0e14e108b/TATA_IPL_2027_Auction_List_15th_December.pdf) | [IPL trade](https://www.iplt20.com/news/article/pbks-gt-complete-player-trade-involving-suryansh-shedge-and-gurnoor-brar) and [auction-day balances after withdrawals](https://www.cricbuzz.com/cricket-news/141304/ipl-2027-auction-live-updates-cricbuzzcom) |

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
# Fetch missing Cricsheet archives and match BBL/SA20 player profiles by register ID
python -m src.build_dream_data ipl bbl sa20 --download

# Regenerate the compact catalogues shared by the games and the API
node .\frontend\scripts\buildIplGame.js

# Rebuild opening squads, then historical mini auctions (downloads missing tables and PDFs)
python -m src.build_retention_squads
python -m src.build_mini_auctions
```
*Output*: Generates `frontend/src/lib/dream/{ipl,bbl,sa20}.json` from the `ipl_json`, `bbl_json` and `sat_json` archives. Building IPL also writes `data/ipl_stats.json`, the smaller quick-game catalog (with the Bingo milestones). Ship it with both the API (online Bingo rooms) and the frontend. `--names-only` refreshes player names in the built files without re-reading Cricsheet. Raw downloads land in `dataset/cricsheet/` (git-ignored). Cricsheet data is licensed ODC-BY. Only the three leagues in `data/leagues.json` are offered in the app; older competition fixtures remain available for engine tests.

Ship `data/ipl_game.json`, `data/league_rosters.json` and `data/mini_auctions.json` with both the API and frontend. The API also needs `data/retention_squads.json`. The offline PDF reader (`pypdf`) is not needed at runtime. The league roster file adds BBL and SA20 teams without adding anyone to the IPL auction. When changing seasons, refresh the generator's IPL former-club entries for players outside the 16-player Dream XI rosters against Cricsheet match XIs. Check missing hands and portraits against profiles linked by the Cricsheet register.

Captain records are not in Cricsheet. For IPL, `--download` also fetches Wikipedia's captain lists (CC BY-SA), cached in `dataset/cricsheet/_captains.json`. `src/dream_captains.py` leaves ambiguous names unmatched.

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

- The Dream XI Sim covers men's IPL, BBL and SA20. Matches abandoned without a ball bowled are not in the data. Ratings, prices and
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

