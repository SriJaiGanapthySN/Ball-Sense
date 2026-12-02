# IPL Dream XI & Season Simulator — Implementation Plan

> **Status:** built as a five-competition "Dream XI Season Sim" (IPL, WPL, T20I, ODI, Test). Sections 1–17 are the original IPL plan, kept as written; §18 records what was built and where it differs.
> **Idea:** browse every IPL player (2008–2025) with ratings, build an XI, simulate a full IPL season and see how it ends.

## 1. TL;DR

- **The data already exists locally.** `dataset/ball_by_ball_data.csv` (gitignored, 4.2 GB) holds 268,811 IPL deliveries: 1,128 matches, 18 seasons. Every existing module filters them out, so we add a separate pipeline and leave existing code alone.
- **Ratings are computed from the ball-by-ball data**, per player per season (a "card"), adjusted for era and shrunk for small samples.
- **The simulation runs in the browser** (JS, seeded, Web Worker) on a committed JSON file. This is the same pattern as the What-If Lab (`chaseModel.json` + `simulateChase`).
- **Opponents are real franchises** from a chosen season. The user's XI takes over one franchise's slot.
- **Fairness comes from rules:** salary cap, at most 4 overseas players, a keeper, enough bowlers.
- **Build order:** data pipeline → match engine → season engine → UI. The Player Explorer screen can start as soon as the pipeline is done.

## 2. Scope

**User flow:** Explorer (browse all players) → Build XI → League setup → Simulate season → Results (table, playoffs, champion, scorecards, caps, title odds).

**Not in v1** (see §16): auction/purse/trades, multi-season careers, venues/home advantage/weather, fielding ratings, Impact Player, injuries/form, multiplayer/leaderboards, women's league, 3D match visuals.

## 3. What is required

| # | Building block | Today | Plan |
|---|---|---|---|
| 1 | IPL ball-by-ball data | In the CSV, but [`ballbyball_stats.py`](src/ballbyball_stats.py) filters IPL out on purpose | New pipeline reads it; leave the existing filter alone |
| 2 | Player identity, role, country, batting hand, bowling style, photo | Same CSV (~99–100% of delivery rows) | Reuse |
| 3 | Rosters per franchise-season | No squad table; derivable from who batted/bowled | Derive in the pipeline |
| 4 | Player ratings | None | Build (§8) |
| 5 | XI rules and salary cap | None | Build (§9) |
| 6 | Two-innings, batter-vs-bowler match engine | Only the What-If chase simulator ([`cricketGames.js`](frontend/src/lib/cricketGames.js)) | New engine, same conventions (seedrandom, Worker) |
| 7 | Season engine (schedule, table, NRR, playoffs) | None | Build (§11) |
| 8 | UI | None | New tab in The Pavilion |
| 9 | Tests and calibration | Python `unittest`, JS `node --test` | Add both (§13) |

## 4. Data facts (measured on the real CSV)

| Fact | Implication |
|---|---|
| **IPL rows:** 268,811 deliveries, 1,128 matches, men's T20 only. `event == "Indian Premier League"` and `type == "Fran(IPL)"` select the same rows. | Filter on `event`, as the existing code does. |
| **Season labels are irregular:** `2007/08` = IPL 2008, `2009/10` = IPL 2010, `2020/21` = IPL 2020. | Derive the year from `start_date`. Do **not** reuse `_season_year` in [`ballbyball_stats.py`](src/ballbyball_stats.py): it keeps the first 4 characters, so IPL 2010 would merge into IPL 2009. |
| **Completeness:** 2025 is partial (33 matches, last on 2025-04-17). 2024 has 71 of 74 matches; a few older seasons are 1–3 short (probably washed-out matches with no deliveries). | Add a `partial` flag. Default league season = 2024. |
| **Teams:** 19 name strings = 15 franchises (Delhi Daredevils/Capitals, Kings XI/Punjab Kings, Bangalore/Bengaluru, Rising Pune Supergiant/Supergiants). Sunrisers Hyderabad is a different franchise from Deccan Chargers. | Explicit franchise map. Test expects **156 franchise-seasons** (teams per season 2008–2025: 8, 8, 8, 10, 9, 9, 8×8, 10×4). |
| **Super overs** are stored as innings 3–6 (171 deliveries). | Use innings 1–2 only for ratings. |
| **Players:** 752 distinct names. Short name ↔ full name is 1-to-1 (no conflicts). 5 have no metadata: Navdeep Saini, R Minz, PVSN Raju, DS Rathi, V Puthur. | Player id = slug of the short name, guarded by a test. Check the 5 are not duplicates of other entries; infer their role from stats. |
| **Rosters:** no squad table. Players who batted, bowled or were at the crease: median 20 per franchise-season (range 13–26). Bench players who never played are invisible. | Pool = "players who appeared". Say so in the UI. |
| **Playing XI:** only 62.9% of team-matches show exactly 11 distinct players (25.8% fewer, 11.3% more; Impact Player era 2023+ averages ~11.5). | Use each franchise-season's *usual XI* (by appearances), not per-match XIs. |
| **Movement:** 389 of 752 players appear under more than one team name (before merging renames). | Card = player + season, not player + team. |
| **Sample sizes:** 237 players appear in a single season; 242 in five or more. | Shrinkage is mandatory (§8). |
| **Missing columns:** no fielder column; ball length/line/shot are only ~50–85% filled. | No fielding ratings; ignore those columns in v1. |
| **Results:** `winner` is empty for 20 matches (15 ties, 5 no-results). 732 of 1,128 tosses chose to field first. | Ties need a super-over rule. Toss decision: field first ~65%. Real champions should be derivable from each season's last match (verify in Phase 1; 2025 has no final yet). |

## 5. Decisions (defaults — change any before Phase 1)

| # | Decision | Default | Why / alternative |
|---|---|---|---|
| 1 | Where the simulation runs | Browser: JS in a Web Worker, seeded with `seedrandom` | Same as the What-If Lab; works without the 4 GB CSV; instant re-runs; 1,000-season odds are feasible. Alternative: FastAPI endpoint (slower Python loops, needs a server). |
| 2 | How data reaches the UI | Python builds a committed `frontend/src/lib/iplData.json` | Same pattern as `chaseModel.json`; only loaded with the IPL tab (lazy chunk). |
| 3 | What you pick for the XI | A **card** = player + season, plus a pooled "Career" card | Form changes; a 2016 card is not a 2022 card. One person can be picked once. |
| 4 | Era fairness | Ratings are indices vs. that season's league; the engine applies them in the reference season's scoring environment | A 140 strike rate means different things in 2009 and 2024. |
| 5 | Opponents | Real franchises of a reference season (default 2024), each using its usual XI. The user's XI takes over one franchise's slot. | Later alternative: AI draft from the whole pool. |
| 6 | Fairness rules | Salary cap + ≤ 4 overseas + ≥ 1 keeper + ≥ 5 bowling options | Without a cap everyone picks the 11 best players. |
| 7 | Format | IPL league + Page-system playoffs (§11) | Matches the real tournament. |
| 8 | Scope | One season per run | Multi-season later. |
| 9 | Ratings vs. engine | The engine consumes probability indices; the 0–99 ratings are for display, pricing and sorting | Keeps the engine empirical; ratings are a readable summary. |

## 6. Architecture and files

```mermaid
flowchart LR
    CSV[("dataset/ball_by_ball_data.csv<br/>IPL slice, gitignored")] --> BUILD["src/build_ipl_data.py<br/>franchises, rosters, ratings"]
    BUILD --> CACHE[("data/ipl_deliveries.parquet<br/>gitignored cache")]
    BUILD --> JSON["frontend/src/lib/iplData.json<br/>committed artifact"]
    JSON --> ENGINE["iplMatch.js / iplSeason.js<br/>seeded, Web Worker"]
    ENGINE --> UI["IPL tab<br/>Explorer, Builder, Season, Results"]
    UI <--> LS[("localStorage<br/>saved XIs and seasons")]
```

**New** (not created yet):

| Path | Purpose |
|---|---|
| `src/build_ipl_data.py` | Load/cache the IPL slice, franchise map, rosters, ratings, usual XIs → writes the JSON. Run as `python -m src.build_ipl_data`. |
| `frontend/src/lib/iplData.json` | Generated artifact, committed (like `chaseModel.json`). |
| `frontend/src/lib/iplRules.js` | XI validation, price/cap, bowling capacity, one-person-one-team replacement. |
| `frontend/src/lib/iplMatch.js` | Ball model, innings, bowling plan, toss, super over. |
| `frontend/src/lib/iplSeason.js` | Schedule, table/NRR, playoffs, awards, N-season odds. |
| `frontend/src/lib/iplWorker.js` | Worker wrapper (pattern: [`cricketWorker.js`](frontend/src/lib/cricketWorker.js)). |
| `frontend/src/lib/iplStorage.js` | Versioned `localStorage` save/load. |
| `frontend/src/lib/ipl*.test.js` | `node:test` unit tests. |
| `frontend/src/components/IplTab.jsx` + `Ipl*.jsx` + `Ipl.css` | UI (CSS-per-game pattern, as `BookCricket.css`). |
| `frontend/src/lib/iplTeams.js` | Franchise colours/short codes ([`jerseyColors.js`](frontend/src/components/jerseyColors.js) is keyed by country). |
| `tests/test_ipl_data.py` | Pipeline tests. |

**Changed:**

| Path | Change |
|---|---|
| [`frontend/src/App.jsx`](frontend/src/App.jsx) | Add `ipl` to `PAGES`, the lazy imports, the `setTab` opened-games check, the "not a game tab" condition and a hidden wrapper div. Copy the `whatif` lines, so the XI survives tab switches. |
| [`frontend/src/components/Navbar.jsx`](frontend/src/components/Navbar.jsx) | New item "IPL Season Sim" in the "The pavilion" group. |
| [`frontend/src/components/LandingPage.jsx`](frontend/src/components/LandingPage.jsx) | New `pavilion-item` card (04) next to What If Lab and Book Cricket. |
| [`README.md`](README.md) | Feature section, project structure, test commands. |

**Backend:** no change in v1 (static JSON). If server-side saves are wanted later, add `backend/routes/ipl.py` and register it in [`backend/main.py`](backend/main.py).

## 7. Data contract (`iplData.json`)

```jsonc
{
  "version": 1,
  "outcomes": ["0", "1", "2", "3", "4", "6", "W"],   // plus wide / no-ball for bowlers; final list fixed in Phase 0
  "phases": { "pp": [1, 6], "mid": [7, 16], "death": [17, 20] },   // same boundaries as the What-If Lab
  "seasons": {
    "2024": { "partial": false, "franchises": ["csk", "dd", "..."], "base": { "pp": [], "mid": [], "death": [] } }
  },
  "franchises": {
    "dd": { "code": "DC", "names": { "2008": "Delhi Daredevils", "2019": "Delhi Capitals" }, "defunct": false }
  },
  "players": {
    "<playerId>": { "name": "", "country": "", "hand": "R", "bowling": "", "role": "Batter", "img": null }
  },
  "cards": {
    "<playerId>:<year or career>": {
      "ovr": 0, "bat": 0, "bowl": 0, "price": 0, "traits": {},
      "avgPos": 0, "capacity": 0, "balls": { "bat": 0, "bowl": 0 },
      "idx": { "bat": { "pp": [], "mid": [], "death": [] }, "bowl": { "pp": [], "mid": [], "death": [] } }
    }
  },
  "rosters": {
    "<franchise>:<year>": { "cards": [], "xi": [], "order": [] }
  }
}
```

**Size budget:** about 3,000 cards, so expect ≈1 MB raw; hard limit 2 MB. Use two-decimal indices and no bowling block for non-bowlers. If still over budget, split per era. Measure in Phase 1.

## 8. Ratings and pricing

A card is built from innings 1–2 of that season's IPL matches, split into phases: powerplay (overs 1–6), middle (7–16), death (17–20).

1. **Count outcomes** per phase: batting `0,1,2,3,4,6,W` per ball faced; bowling the same plus wides and no-balls. Run-outs (not credited to the bowler) are removed from both and modelled as a constant league hazard.
2. **Era index:** `idx_o = (observed_o + K·L_o) / (expected_o + K·L_o)`, where `expected_o = balls × L_o` and `L_o` is the league rate for the same season, phase and bucket. 1.00 = average of that era; the `K·L_o` terms shrink small samples towards average. A career card sums observed and expected over seasons.
3. **Buckets (priors):** batters by batting-position group (top 1–3, middle 4–6, lower 7–11); bowlers by pace/spin. Without this, tail-enders with few balls would shrink to the *overall* average and the lower order would be too strong.
4. **Shrinkage strength:** start with `K` ≈ 120 balls (batters) and ≈ 150 (bowlers); tune in Phase 1 using calibration (§13).
5. **Displayed ratings** (1–99, percentile-scaled over qualified cards: ≥ 150 balls faced / ≥ 120 balls bowled; others get a "limited data" badge):

| Rating | Meaning | Built from |
|---|---|---|
| BAT | Batting quality | Net runs per 100 balls = runs/ball − λ·P(dismissal), λ ≈ 25 runs (tunable), over the player's own phase mix |
| BOWL | Bowling quality | Same idea for runs conceded and wickets |
| OVR | Single number for sorting and pricing | Batter → BAT, bowler → BOWL, all-rounder/keeper → blend |
| Traits | Power (boundary %), Consistency (dismissal rate), Powerplay, Death, Economy, Wicket-taking | Same index vectors |

6. **Price:** a monotonic function of OVR (credits). The cap in §9 is calibrated against it.

## 9. XI rules

All values live in one `RULES` object; one function validates and returns structured errors for the UI.

| Rule | Default | Notes |
|---|---|---|
| Squad | 11 distinct players | One card per person |
| Overseas | ≤ 4 | Country is not India |
| Keeper | ≥ 1 | Role contains "Wicketkeeper" (fielding itself is not modelled) |
| Bowling | ≥ 5 options, total capacity ≥ 20 overs | Capacity from average overs per appearance: ≥ 2 → 4 overs, 0.5–2 → 2 overs, < 0.5 → none |
| Cap | Total price ≤ `CAP` | Calibrate so the best cap-legal XI wins the title in ~25–40% of simulated seasons (a sensible XI ~10–20%) |
| Batting order | Default by average batting position; user can reorder | Up/down buttons, not drag-only |

## 10. Match engine

Per delivery:

1. **Extras:** wide/no-ball chance from the bowler's index → +1 run, ball not counted.
2. **Outcome (legal ball):** `p(o) ∝ base[phase][o] × batIdx[o] × bowlIdx[o]`, normalised (odds-ratio method). `base` = the reference season's league rates.
3. **Run-out:** constant league hazard per ball, not credited to the bowler.
4. **Flow:** odd runs swap strike, over end swaps strike, a wicket brings in the next batter; the innings ends at 10 wickets, 20 overs or the target.

Per innings and match:

- **Bowling plan** (decided before the first ball): ≤ 4 overs each (within capacity), never back-to-back, death and powerplay overs go to the best phase specialists first. Dynamic captaincy is a later upgrade.
- **Chase pressure:** when the required rate is high, tilt outcomes with the same "attack" weighting idea used in [`simulateChase`](frontend/src/lib/cricketGames.js).
- **Toss:** random; field first about 65% of the time.
- **Tie:** super over (1 over, best 3 batters vs. best bowler, same ball model).
- **Output:** compact scorecard (batters: runs, balls, 4s, 6s, out/not out, bowler; bowlers: overs, runs, wickets) plus Man-of-the-Match points.
- **Determinism:** RNG seeded with `${seed}:${season}:${match}`, so the same XI + league + seed gives the same season.
- **Speed target:** one season < ~50 ms; 1,000 seasons in a Worker, with progress, < ~20 s.

## 11. Season engine

| Teams in the league | League stage |
|---|---|
| 10 (2022+) | 14 games each, 70 matches. Two groups of 5 (seeded draw): twice vs. each in-group team (8), twice vs. the paired team in the other group (2), once vs. the other four (4). |
| 8 | Double round robin, 14 each, 56 matches |
| 9 | Double round robin, 16 each, 72 matches |

- **Points:** 2 per win. No abandoned matches in v1; ties go to the super over.
- **Table:** played, won, lost, points, NRR. NRR counts the full 20 overs for an all-out innings. The tie-break order is one constant (default: points → wins → NRR); check it against the current IPL playing conditions.
- **Playoffs:** top 4. Qualifier 1 (1st v 2nd), Eliminator (3rd v 4th), Qualifier 2 (loser of Q1 v winner of Eliminator), Final.
- **One person, one team:** if the user's XI contains a player from an opponent's usual XI, that opponent replaces him with its next most-used roster player (rules re-checked); fallback is the best unused card of that season.
- **Awards:** Orange Cap, Purple Cap, Player of the Tournament, Man of the Match, plus a one-line "season story" for the user's team.
- **Odds:** "Run N seasons" (default 1,000) → title %, playoff %, average finish and points, with Wilson intervals as in the What-If Lab.

## 12. UI

| Step | Screen | Contents |
|---|---|---|
| 1 | **Explorer** | Search/filter (franchise, season, role, country, rating range); sort by OVR/BAT/BOWL/price; card detail with ratings, season-by-season trend (Recharts) and "limited data" badges. Useful on its own, so ship it early. |
| 2 | **Builder** | 11 slots, cap meter, rule chips (overseas x/4, keeper, bowling overs x/20), batting-order reorder, live strength estimate (debounced ~300-match sim in the Worker). |
| 3 | **League setup** | Reference season (partial ones labelled), franchise slot to take over, team name/colour, seed. |
| 4 | **Season** | Sim next match / week / league / playoffs / all, revealing precomputed results with a live table. |
| 5 | **Results** | Table, bracket, champion, your journey, scorecards, caps, odds panel. |

Components (under `frontend/src/components/`): `IplTab.jsx` (container + stepper), `IplExplorer.jsx`, `IplPlayerCard.jsx`, `IplBuilder.jsx`, `IplLeagueSetup.jsx`, `IplSeasonView.jsx`, `IplScorecard.jsx`, `IplOdds.jsx`, `Ipl.css`.

Requirements:

- State survives tab switches (same `openedGames` mechanism as the other games).
- Keyboard-accessible; no drag-only interactions. Responsive: card list on narrow screens.
- Existing theme and Recharts. Franchises get colour/text badges, not official logos.
- Save/load XI and season results in `localStorage`, versioned with the data `version` (the Matchup Notebook approach). Unknown card ids after a data update degrade gracefully.

## 13. Testing and calibration

**Python** — `tests/test_ipl_data.py`, run with `python -m unittest discover -s tests -p "test_ipl_data.py" -v`:

- year comes from `start_date` (2009/10 → 2010, 2007/08 → 2008)
- franchise merges (Delhi, Punjab, Bangalore/Bengaluru, Pune Supergiant/Supergiants); Sunrisers ≠ Deccan Chargers
- super-over rows excluded from ratings
- shrinkage pulls small samples to 1.00 and leaves large samples near the raw rate
- indices > 0, ratings within 1–99, ids unique
- opt-in real-data audit (skipped when the CSV is missing): 18 seasons, 15 franchises, 156 franchise-seasons, 752 players
- existing [`tests/test_dashboard.py`](tests/test_dashboard.py) still passes (IPL exclusion untouched)

**JS** — `frontend/src/lib/ipl*.test.js`, run with `npm test` in `frontend/`:

- same seed → identical scorecards
- invariants: ≤ 120 legal balls and ≤ 10 wickets per innings, chase stops at the target, team total = batter runs + extras
- schedule: games per team (14 / 14 / 16), no self-matches, pair counts per §11
- table/NRR (all-out = 20 overs), tie-breaks, playoff bracket
- rules: overseas, keeper, bowling capacity, cap, one-person-one-team replacement
- storage versioning

**Calibration** (seeded, so deterministic): targets are computed from the real data for the reference season — average first-innings score, runs per over by phase, wickets per innings, boundary %, chasing-side win %. The simulated league must land within ±5% (wickets ±0.5).

**Back-test** (report, not pass/fail): simulate each season with its real usual XIs and compare average finish with the real table (Spearman ρ). IPL is high-variance, so expect a modest correlation, not a match.

**Sanity:** high-OVR teams beat low-OVR teams clearly more than half the time, monotonic across rating bands.

## 14. Phases

Legend: S ≈ hours, M ≈ a day or two, L ≈ several days. Order: 0 → 1 → 2 → 3 → 4b–4d, with 4a able to start right after 1.

### Phase 0 — Lock decisions (S)
- [ ] Review §5 and change anything you disagree with
- [ ] Fix the outcome alphabet and the franchise map
- [ ] Create the `tests/test_ipl_data.py` skeleton

**Done when:** decisions agreed, nothing open.

### Phase 1 — Data pipeline (L) — `src/build_ipl_data.py`
- [ ] Chunked IPL loader with a parquet cache (`data/ipl_deliveries.parquet`, already ignored by `data/*.parquet`; same freshness check as `load_team_runs_by_year`). A full scan of the CSV took ~70 s here; the cache makes re-runs instant.
- [ ] Season year from `start_date`; season metadata (`partial`, real champion, match counts)
- [ ] Franchise map and names by year
- [ ] Player table, role mapping, fallbacks for the 5 players without metadata
- [ ] Rosters, usual XIs, batting order (average batting position), bowling capacity
- [ ] Outcome counts → indices (buckets, shrinkage), career cards
- [ ] Ratings, traits, price, league base rates, calibration targets
- [ ] Export `iplData.json` and print a size report
- [ ] Keep functions small and pure (like `_build_batting(df)` in `ballbyball_stats.py`) so tests can feed DataFrames

**Done when:** `python -m src.build_ipl_data` regenerates the JSON from the CSV, Python tests pass, size within budget.

### Phase 2 — Match engine (L)
- [ ] `iplMatch.js`: outcome sampler with cached cumulative tables per (batter, bowler, phase)
- [ ] Innings loop: strike, overs, wickets, extras, run-outs, target stop
- [ ] Bowling plan; toss; chase pressure; super over
- [ ] Scorecard and Man-of-the-Match points
- [ ] Determinism and invariant tests; seeded calibration test; tune `K` and base rates

**Done when:** simulated scoring matches the reference-season targets (§13) and tests pass.

### Phase 3 — Season engine (M)
- [ ] `iplRules.js`: validation, price, cap, one-person-one-team replacement
- [ ] `iplSeason.js`: schedule (8/9/10 teams), table and NRR, playoffs, awards
- [ ] `iplWorker.js`: one season and N-season odds, with progress messages
- [ ] Cap calibration: search the best cap-legal XI offline and set `CAP` per §9
- [ ] Tests for all of the above

**Done when:** a full season runs in < ~50 ms, 1,000 seasons in < ~20 s, tests pass.

### Phase 4 — UI (L)
- [ ] **4a Explorer** (after Phase 1): data loader, list/filter/sort, card detail and trend chart; wire `Navbar`, `App.jsx`, `LandingPage`
- [ ] **4b Builder:** slots, cap meter, rule chips, batting order, live strength
- [ ] **4c League setup, Season, Results:** progressive reveal, table, bracket, scorecards, caps
- [ ] **4d Persistence and odds:** versioned `localStorage`, Monte Carlo panel

**Done when:** the full flow works end to end at desktop and mobile widths, and a keyboard-only path works.

### Phase 5 — Polish and docs (M)
- [ ] README: feature section, project structure, test commands
- [ ] Loading, empty and error states; mobile and accessibility pass
- [ ] `npm run build`; check the size of the lazy IPL chunk

## 15. Risks

| Risk | Mitigation |
|---|---|
| Small samples make silly ratings | Shrinkage with buckets; "limited data" badge; minimum-ball thresholds |
| Era inflation unfair across years | Era indices + reference-season environment |
| Franchise renames and defunct teams | Explicit map; 156 franchise-season test |
| No squad data; bench players absent | Pool = "players who appeared", stated in the UI |
| Partial 2025 data | `partial` flag, shrinkage, default league 2024 |
| A super team dominates | Cap and rules; calibrate with a best-XI search |
| Engine scores too high or low | Calibration targets within ±5% |
| JSON too large | Lazy chunk, two decimals, omit empty blocks, split per era as fallback |
| Player photos are hotlinked from a third-party host | Follow the Player Comparison tab's approach; initials fallback; confirm you are comfortable with it |
| Team names and logos are trademarks | Text/colour badges only |

## 16. Later (out of scope for v1)

Auction and purse; draft against AI teams; multi-season dynasty mode; Impact Player; venues, home advantage, toss/pitch effects; injuries and form; fielding ratings (needs fielder data); women's league mode (the CSV has 15,406 `Fran(WPL)` rows); an AI season recap using the existing Gemini assistant, grounded strictly on the simulated results; share-by-seed links.

## 17. Definition of done (v1)

- Explorer lists all 752 players and their season cards with ratings; search and filters work.
- A valid XI can be built and saved; the rules explain every violation.
- A full season (league + playoffs) simulates, with table, NRR, scorecards, caps and a champion, reproducible from a seed.
- Title/playoff odds over 1,000 seasons are shown.
- Calibration targets met; `python -m unittest discover -s tests -p "test_*.py" -v`, `npm test` and `npm run build` pass.
- README updated.

## 18. Implementation notes (what was built)

**Names.** The code is generic across competitions, so `ipl*` became `dream*`:

| Plan | Built |
|---|---|
| `src/build_ipl_data.py`, `iplData.json` | `src/build_dream_data.py` → `frontend/src/lib/dream/{ipl,wpl,t20i,odi,test}.json` |
| `iplMatch.js`, `iplRules.js`, `iplSeason.js`, `iplWorker.js` | `dreamMatch.js`, `dreamRules.js`, `dreamSeason.js`, `dreamWorker.js`, plus `dreamModel.js` (ratings), `dreamData.js`, `dreamClient.js` |
| `IplTab.jsx` … `IplOdds.jsx` | `DreamTab.jsx` (shell), `DreamPlayers.jsx` / `DreamPlayerList.jsx` / `DreamPlayerDetail.jsx` (Explorer), `DreamStats.jsx`, `DreamDraft.jsx` (spin draft, replaces the planned Builder), `DreamCaptain.jsx`, `DreamSeason.jsx`, `DreamScorecard.jsx`, `DreamTable.jsx`, `DreamOdds.jsx` |
| (not planned) | `dreamDraft.js` (draft rules and state), `src/dream_captains.py` (captain records) |
| `tests/test_ipl_data.py`, `ipl*.test.js` | `tests/test_dream_data.py`, `frontend/src/lib/dream*.test.js` |

**Deviations from the plan.**

1. **Source data:** Cricsheet JSON instead of the 4.4 GB CSV: the supplied `ipl_json.zip` (IPL 2008–2026) plus downloads for the rest (`--download`). The CSV is only an optional source of player metadata (full name, hand, bowling style, photo). Raw files are git-ignored.
2. **Scope:** added the Women's Premier League and men's T20I, ODI and Test cricket (the 11 ICC Full Members; Afghanistan's matches are withheld by Cricsheet). Women's internationals are not included. Every competition is an option in the tab.
3. **Counts in the JSON, model in JS:** the pipeline stores raw outcome counts and exact stats; shrinkage, ratings, prices and traits are computed in `dreamModel.js`, so the model can change without rebuilding data. Four batting-position buckets, bowling-workload buckets, per-season league base rates, and a per-season drift normalisation keep indices on one scale.
4. **Formats:** phases per format (T20 1–6/7–16/17–20, ODI 1–10/11–40/41–50, Test 1–20/21–80/81+). Leagues: IPL as planned (10 teams: two groups of five), WPL double round robin with an eliminator, internationals a single round robin with semi-finals and a final, Tests with WTC points (12/6/4) and a final (a draw goes to the higher seed). Tests add declarations, follow-ons, new-ball and fourth-innings effects.
5. **Calibration layer:** `calibrateEnv` tunes a few engine constants per (competition, season) so the real sides replay that season's run rates, wicket rates and (Tests) draw/chase shares. It runs once in the worker and is cached.
6. **Defaults:** the reference season defaults to the latest playable year (IPL 2026), since 2025 and 2026 are complete in the supplied data.
7. **Spin draft instead of the Builder (requested):** the free-pick, salary-cap Builder was replaced. The draft spins by itself (a reel of team-seasons stops on a random team and year, never repeating one within a draft) and deals that side's 15 most-used players with their ratings for that season; the user takes one, the next spin starts on its own, and after eleven picks the XI is complete. Picks are final (no undo, so a spin cannot be re-rolled). Fairness comes from luck plus locks, not a cap: `pickProblem` locks any card that would break the rules (duplicate, overseas limit, or too few places left for the missing keeper, batters or bowling overs), and a spin only lands on a team-season with at least one legal pick, so a draft can always finish (tested over random, greedy and worst-first policies on all five competitions). Players slot into the free batting position nearest their usual one, and the order can be changed until the season is played. `CAPS`, prices and `autoPick` remain in `dreamRules.js` for the engine tests only.
8. **Captain step (requested):** after the draft the user names a captain, shown with rating and matches captained, the most experienced suggested. Captaincy records are not in Cricsheet, so `src/dream_captains.py` reads Wikipedia's captain lists (CC BY-SA: IPL, and each Full Member's Test, ODI and T20I tables), matches names to players (ambiguous names are left unmatched) and writes `captains` into each JSON. WPL has no list page, so its 2023–26 season captains are a small table counted from roster appearances. The captain is cosmetic in the engine (marked "(c)" on scorecards and in the season story); results are unchanged, which is tested.
9. **One team, one season (requested):** the played season is kept on the draft (`draft.run`), which freezes the XI, captain and team name; the setup, "play another season" and saved XIs were removed, and the only way on is "Draft a new team", which starts an empty draft (`game` + 1) and re-keys the draft, captain and season screens so nothing carries over. The title-odds panel is analysis and still works on the finished team.
10. **Team name (requested):** the name is `draft.name`, edited from the "Your XI" panel or the season setup (one value, two fields) until the season is played. It is the one thing carried into the next draft (`emptyDraft(game + 1, name)`). A blank name plays as "My XI", and the three-letter table code comes from the name actually used (MYX for the default). An auto-spin that lands while the name is being typed does not take focus from the field.

**Still out of scope (§16):** auction/purse, venues and home advantage, Impact Player, fielding ratings in the engine, women's internationals, multi-season mode.

**Known caveats.** Ratings use each season's own performance as "true talent", so simulated title odds are more extreme than the real tables. With no cap, a careful drafter wins the title in roughly half of simulated seasons (greedy-by-rating drafts: IPL 67%, WPL 52%, T20I 59%, ODI 60%, Test 47%) against 1–16% for random picks, so the difficulty is spin luck. Captain records can include matches from before the data window and come from Wikipedia, not Cricsheet. Test results lean towards chases more than real Tests do. National-team stats cover Full Member matches only.

**Back-test (report only, §13).** Each playable season simulated with the real usual XIs (60 seasons each), average simulated finish vs the real table (Spearman ρ, mean over seasons): IPL 0.62 (19 seasons), WPL 0.85 (4), T20I 0.71 (19), ODI 0.70 (24), Test 0.69 (24). The real IPL champion averages a 26% simulated title chance against 10% for an even league and ranks in the top three in 15 of 19 seasons (WPL: 4 of 4). That is the modest-but-real correlation the plan expected for a high-variance league.

**Calibrated constants.** `CHASE_K` (chase aggression) is 0.2: it reproduces the real chasing-win share (IPL 54%, T20I 50%, ODI 52%), where 0.55 overshoots to 55–59%. `CAPS` (IPL 100, WPL 72, T20I 105, ODI 110, Test 100) were calibrated so the best cap-legal XI wins a mean 28%, 38%, 29%, 29% and 35% of seasons over the last five playable years; the spin draft does not apply them.
