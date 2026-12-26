import { useEffect, useState } from "react";
import { RotateCcw, Target, Trophy } from "lucide-react";
import CricketArena from "./CricketArena.jsx";
import { applyChaseBall, CHASE_SCENARIOS, createChaseState, nextBowlerLength, resolveChaseBall, SHOT_MODES } from "../lib/chaseGame.js";
import { formatOvers } from "../lib/cricketGames.js";

const TIERS = [
  { id: "easy", label: "Easy" },
  { id: "medium", label: "Medium" },
  { id: "hard", label: "Hard" },
];

export default function ChaseTab({ active = true }) {
  const [tier, setTier] = useState("medium");
  const [scenario, setScenario] = useState(() => CHASE_SCENARIOS.medium[0]);
  const [game, setGame] = useState(() => createChaseState(CHASE_SCENARIOS.medium[0]));
  const [nextLength, setNextLength] = useState(() => nextBowlerLength());
  const [presentedBall, setPresentedBall] = useState(null);
  const [cameraView, setCameraView] = useState("director");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!game.lastBall || game.lastBall === presentedBall) return undefined;
    const timer = window.setTimeout(() => {
      setPresentedBall(game.lastBall);
      setBusy(false);
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [game.lastBall, presentedBall]);

  function startScenario(nextTier, nextScenario) {
    setTier(nextTier);
    setScenario(nextScenario);
    setGame(createChaseState(nextScenario));
    setNextLength(nextBowlerLength());
    setPresentedBall(null);
    setBusy(false);
  }

  function playShot(shotId) {
    if (game.finished || busy) return;
    setBusy(true);
    const outcome = resolveChaseBall({ shot: shotId, length: nextLength, difficulty: tier });
    setGame((prev) => applyChaseBall(prev, outcome));
    setNextLength(nextBowlerLength());
  }

  const runsNeeded = Math.max(0, scenario.target - game.runs);
  const ballsLeft = Math.max(0, game.totalBalls - game.balls);
  const wicketsLeft = Math.max(0, scenario.wicketLimit - game.wickets);
  const rrr = ballsLeft > 0 ? ((runsNeeded / ballsLeft) * 6).toFixed(2) : "0.00";
  const arenaPhase = game.finished ? "finished" : "playing";

  return (
    <section className="arena-experience">
      <div className="chase-bar" style={{ position: "relative", zIndex: 5, display: "flex", flexWrap: "wrap", gap: 12, justifyContent: "space-between", alignItems: "center", padding: "14px 20px", borderBottom: "1px solid var(--line)", background: "var(--surface)" }}>
        <div className="segmented-control" role="group" aria-label="Chase difficulty">
          {TIERS.map(({ id, label }) => (
            <button
              key={id}
              className={tier === id ? "selected" : ""}
              aria-pressed={tier === id}
              onClick={() => startScenario(id, CHASE_SCENARIOS[id][0])}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="segmented-control" role="group" aria-label="Chase scenarios">
          {CHASE_SCENARIOS[tier].map((item) => (
            <button
              key={item.id}
              className={scenario.id === item.id ? "selected" : ""}
              aria-pressed={scenario.id === item.id}
              onClick={() => startScenario(tier, item)}
            >
              {item.title}
            </button>
          ))}
        </div>
        <button className="btn btn-secondary" onClick={() => startScenario(tier, scenario)}>
          <RotateCcw size={15} />Restart
        </button>
      </div>

      <div className="chase-layout" style={{ position: "relative", zIndex: 2, display: "grid", gridTemplateColumns: "minmax(0, 1fr) 320px", gap: 18, padding: 18, alignItems: "start" }}>
        <div style={{ position: "relative", minHeight: 440, borderRadius: 16, overflow: "hidden", border: "1px solid var(--line)", background: "#080f15" }}>
          <CricketArena
            active={active}
            phase={arenaPhase}
            lastBall={game.lastBall}
            presentedBall={presentedBall}
            revealing={false}
            cameraView={cameraView}
            motion
            batting="you"
            bowlingLength={nextLength}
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
        </div>

        <aside className="arena-hud">
          <div className="scoreboard-card">
            <span className="eyebrow">{tier.toUpperCase()} · {scenario.title}</span>
            <div className="score-big">
              <strong>{game.runs}/{game.wickets}</strong>
              <span>({formatOvers(game.balls)} / {scenario.totalOvers} ov)</span>
            </div>
            <p className="target-line">
              <Target size={14} />
              {game.finished
                ? (game.won ? `Won by ${wicketsLeft} wicket${wicketsLeft === 1 ? "" : "s"}!` : `Fell short by ${runsNeeded} run${runsNeeded === 1 ? "" : "s"}`)
                : `Need ${runsNeeded} off ${ballsLeft} balls · RRR ${rrr}`}
            </p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
              <span className="chip">Target {scenario.target}</span>
              <span className="chip">Wickets left {wicketsLeft}</span>
              <span className="chip">Next ball: {nextLength}</span>
            </div>
          </div>

          {!game.finished ? (
            <div className="shot-controls" style={{ display: "grid", gap: 8 }}>
              <span className="eyebrow">Choose your shot</span>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                {SHOT_MODES.map((mode) => (
                  <button
                    key={mode.id}
                    className="btn btn-secondary"
                    disabled={busy}
                    onClick={() => playShot(mode.id)}
                    style={{ display: "grid", textAlign: "left", padding: "10px 12px", height: "auto" }}
                  >
                    <strong>{mode.label}</strong>
                    <small style={{ color: "var(--muted)", fontWeight: 400 }}>{mode.hint}</small>
                  </button>
                ))}
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
                {["director", "batter", "aerial"].map((cam) => (
                  <button
                    key={cam}
                    className={`chip ${cameraView === cam ? "selected" : ""}`}
                    onClick={() => setCameraView(cam)}
                  >
                    Cam: {cam}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="result-banner">
              <Trophy size={18} />
              <strong>{game.won ? "Chase Complete!" : "Defended!"}</strong>
              <button className="btn" onClick={() => startScenario(tier, scenario)}>Play Again</button>
            </div>
          )}

          {game.log.length > 0 && (
            <div className="delivery-history" style={{ maxHeight: 200, overflowY: "auto" }}>
              <span className="eyebrow">Recent balls</span>
              <ol style={{ margin: "6px 0 0", paddingLeft: 16, display: "grid", gap: 4, fontSize: 12 }}>
                {game.log.slice(0, 12).map((b, i) => (
                  <li key={`${b.ball}-${i}`}>
                    <span>{formatOvers(b.ball)}</span>{" "}
                    <strong>{b.wicket ? `OUT (${b.dismissal})` : `${b.runs} run${b.runs === 1 ? "" : "s"}`}</strong>{" "}
                    <small style={{ color: "var(--muted)" }}>({b.length})</small>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </aside>
      </div>
    </section>
  );
}
