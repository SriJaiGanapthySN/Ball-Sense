import { useCallback, useEffect, useState } from "react";
import { Play, RotateCcw } from "lucide-react";
import CricketArena from "./CricketArena.jsx";
import { applyChaseBall, CHASE_SCENARIOS, createChaseState, nextBowlerLength, resolveChaseBall, SHOT_MODES } from "../lib/chaseGame.js";
import { formatOvers } from "../lib/cricketGames.js";
import "./Chase.css";

const TIERS = [
  { id: "easy", label: "Easy" },
  { id: "medium", label: "Medium" },
  { id: "hard", label: "Hard" },
];

const FIELD_DOTS = [
  [50, 14], [74, 24], [84, 48], [76, 74], [52, 84], [24, 72], [16, 48], [26, 24], [50, 62],
];

function calloutFor(ball) {
  if (!ball) return null;
  if (ball.wicket) return { title: `OUT! ${ball.dismissal?.toUpperCase() || "WICKET"}`, cls: "wicket" };
  if (ball.runs === 6) return { title: "SIX!", cls: "boundary" };
  if (ball.runs === 4) return { title: "FOUR!", cls: "boundary" };
  if (ball.runs === 0) return { title: ball.shot === "leave" ? "LEFT ALONE" : "DOT BALL", cls: "" };
  return { title: `${ball.runs} RUN${ball.runs === 1 ? "" : "S"}`, cls: "" };
}

export default function ChaseTab({ active = true }) {
  const [tier, setTier] = useState("medium");
  const [scenario, setScenario] = useState(() => CHASE_SCENARIOS.medium[0]);
  const [screen, setScreen] = useState("hub");
  const [game, setGame] = useState(() => createChaseState(CHASE_SCENARIOS.medium[0]));
  const [nextLength, setNextLength] = useState(() => nextBowlerLength());
  const [presentedBall, setPresentedBall] = useState(null);
  const [cameraView, setCameraView] = useState("chase");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!game.lastBall || game.lastBall === presentedBall) return undefined;
    const timer = window.setTimeout(() => {
      setPresentedBall(game.lastBall);
      setBusy(false);
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [game.lastBall, presentedBall]);

  function launchScenario(nextTier, nextScenario) {
    setTier(nextTier);
    setScenario(nextScenario);
    setGame(createChaseState(nextScenario));
    setNextLength(nextBowlerLength());
    setPresentedBall(null);
    setBusy(false);
    setScreen("play");
  }

  const playShot = useCallback((shotId) => {
    if (screen !== "play" || game.finished || busy) return;
    setBusy(true);
    const outcome = resolveChaseBall({ shot: shotId, length: nextLength, difficulty: tier });
    setGame((prev) => applyChaseBall(prev, { ...outcome, shot: shotId }));
    setNextLength(nextBowlerLength());
  }, [screen, game.finished, busy, nextLength, tier]);

  useEffect(() => {
    if (!active || screen !== "play") return undefined;
    const onKey = (event) => {
      const match = SHOT_MODES.find((m) => m.key === event.key);
      if (match) {
        event.preventDefault();
        playShot(match.id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, screen, playShot]);

  const runsNeeded = Math.max(0, scenario.target - game.runs);
  const ballsLeft = Math.max(0, game.totalBalls - game.balls);
  const wicketsLeft = Math.max(0, scenario.wicketLimit - game.wickets);
  const rrr = ballsLeft > 0 ? ((runsNeeded / ballsLeft) * 6).toFixed(2) : "0.00";
  const callout = calloutFor(game.lastBall);

  if (screen === "hub") {
    return (
      <section className="cc-wrap">
        <div className="cc-hub">
          <div className="cc-hub-head">
            <div>
              <span className="cc-kicker">3D Browser Cricket · Chase Scenarios</span>
              <h2 className="cc-brand">Chase <span>Challenge</span></h2>
            </div>
            <div className="cc-tiers" role="group" aria-label="Chase difficulty">
              {TIERS.map(({ id, label }) => (
                <button
                  key={id}
                  type="button"
                  className={`cc-tier-btn ${tier === id ? "active" : ""}`}
                  aria-pressed={tier === id}
                  onClick={() => { setTier(id); setScenario(CHASE_SCENARIOS[id][0]); }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="cc-cards" role="group" aria-label="Chase scenarios">
            {CHASE_SCENARIOS[tier].map((item) => (
              <button
                key={item.id}
                type="button"
                className={`cc-card ${scenario.id === item.id ? "selected" : ""}`}
                aria-pressed={scenario.id === item.id}
                onClick={() => setScenario(item)}
              >
                <strong>{item.title}</strong>
                <small>{item.subtitle}</small>
                <small>Target {item.target} · {item.wicketLimit - item.startWickets} wkts left</small>
              </button>
            ))}
          </div>

          <button type="button" className="cc-play-now" onClick={() => launchScenario(tier, scenario)}>
            <Play size={18} fill="currentColor" />Play Now · {scenario.title}
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="cc-wrap">
      <div className="cc-stage">
        <CricketArena
          active={active}
          phase={game.finished ? "finished" : "playing"}
          lastBall={game.lastBall}
          presentedBall={presentedBall}
          revealing={false}
          cameraView={cameraView}
          motion
          batting="you"
          bowlingLength={nextLength}
          showPitchMarker
          winner={game.finished ? (game.won ? "you" : "computer") : "tie"}
          teamNames={{ you: "CHASING XI", computer: "DEFENDING XI" }}
          scoreboard={{
            innings: 2,
            superOver: 0,
            scores: {
              you: { runs: game.runs, wickets: game.wickets, balls: game.balls },
              computer: { runs: scenario.target - 1, wickets: 6, balls: game.totalBalls },
            },
          }}
          onPresentationComplete={(ball) => {
            setPresentedBall(ball);
            setBusy(false);
          }}
        />

        <div className="cc-hud-top">
          <div className="cc-scorebug">
            <div className="cc-scorebug-main">
              <strong>YOU {game.runs}/{game.wickets}</strong>
              <span>{formatOvers(game.balls)} / {scenario.totalOvers}</span>
            </div>
            <div className="cc-scorebug-sub">
              {game.finished
                ? (game.won ? `Won by ${wicketsLeft} wkt${wicketsLeft === 1 ? "" : "s"}` : `Short by ${runsNeeded} run${runsNeeded === 1 ? "" : "s"}`)
                : `Need ${runsNeeded} off ${ballsLeft} · RRR ${rrr}`}
            </div>
            <div className="cc-scorebug-sub">Target {scenario.target} · Wkts left {wicketsLeft}</div>
          </div>

          <div className="cc-pitch-pill">
            {tier.toUpperCase()} · {scenario.title}
          </div>

          <div className="cc-bowler-box">
            <div className="cc-controls-mini">
              <button
                type="button"
                className={`cc-mini-btn ${cameraView === "chase" ? "active" : ""}`}
                onClick={() => setCameraView("chase")}
              >
                Broadcast
              </button>
              <button
                type="button"
                className={`cc-mini-btn ${cameraView === "helmet" ? "active" : ""}`}
                onClick={() => setCameraView("helmet")}
              >
                Helmet Cam
              </button>
              <button type="button" className="cc-mini-btn" onClick={() => launchScenario(tier, scenario)}>
                <RotateCcw size={11} /> Restart
              </button>
              <button type="button" className="cc-mini-btn" onClick={() => setScreen("hub")}>
                Scenarios
              </button>
            </div>
            <div className="cc-bowler-card">
              <strong>Incoming Delivery</strong>
              <span>{nextLength}</span>
            </div>
          </div>
        </div>

        {callout && !game.finished && (
          <div className="cc-callout">
            <h3 className={`cc-callout-title ${callout.cls}`}>{callout.title}</h3>
            <span className="cc-callout-pill">
              {formatOvers(game.lastBall.ball)} ov · {game.lastBall.length} · {game.lastBall.wicket ? "Wicket!" : `${game.lastBall.runs} runs`}
            </span>
          </div>
        )}

        {game.finished && (
          <div className="cc-result-modal">
            <strong>{game.won ? "Chase Complete!" : "Defended!"}</strong>
            <span>
              {game.won
                ? `Reached ${scenario.target} with ${ballsLeft} ball${ballsLeft === 1 ? "" : "s"} and ${wicketsLeft} wicket${wicketsLeft === 1 ? "" : "s"} left.`
                : `Finished on ${game.runs}/${game.wickets}, ${runsNeeded} run${runsNeeded === 1 ? "" : "s"} short of ${scenario.target}.`}
            </span>
            <div className="cc-result-actions">
              <button type="button" className="cc-shot-btn big" onClick={() => launchScenario(tier, scenario)}>Play Again</button>
              <button type="button" className="cc-shot-btn" onClick={() => setScreen("hub")}>Change Scenario</button>
            </div>
          </div>
        )}

        <div className="cc-hud-bottom">
          {!game.finished && (
            <div className="cc-shots" role="group" aria-label="Shot controls">
              {SHOT_MODES.map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  className={`cc-shot-btn ${mode.id === "loft" ? "big" : ""}`}
                  disabled={busy}
                  onClick={() => playShot(mode.id)}
                  title={mode.hint}
                >
                  <span className="cc-key">{mode.key}</span>
                  {mode.label}
                </button>
              ))}
            </div>
          )}

          <svg className="cc-radar" viewBox="0 0 100 100" aria-label="Field radar">
            <circle cx="50" cy="50" r="46" fill="#17592c" stroke="#86efac" strokeWidth="1.5" />
            <circle cx="50" cy="50" r="24" fill="none" stroke="rgba(255,255,255,0.28)" strokeDasharray="3 2" />
            <rect x="46" y="37" width="8" height="26" rx="1" fill="#d6c594" />
            {FIELD_DOTS.map(([x, y], i) => (
              <circle key={i} cx={x} cy={y} r="2.4" fill="#fde047" />
            ))}
            {game.lastBall && !game.lastBall.wicket && game.lastBall.runs > 0 && (
              <line
                x1="50"
                y1="42"
                x2={50 + (game.lastBall.side || 1) * (game.lastBall.runs >= 4 ? 38 : 22)}
                y2={game.lastBall.runs >= 4 ? 14 : 28}
                stroke="#38bdf8"
                strokeWidth="2"
              />
            )}
          </svg>
        </div>
      </div>
    </section>
  );
}
