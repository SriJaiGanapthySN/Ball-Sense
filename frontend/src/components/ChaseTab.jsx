import { useCallback, useEffect, useRef, useState } from "react";
import { Check, LayoutGrid, Maximize, Minimize, Play, RotateCcw } from "lucide-react";
import CricketArena from "./CricketArena.jsx";
import IplMatchup from "./IplMatchup.jsx";
import { defaultMatch, grounds, inningsPlayers, matchTeams } from "../lib/iplGame.js";
import { applyChaseBall, CHASE_SCENARIOS, createChaseState, nextBowlerLength, resolveChaseBall, SHOT_MODES } from "../lib/chaseGame.js";
import { formatOvers } from "../lib/cricketGames.js";
import { BATTER_HOME, BOWLER_HOME, CATCH_POSITIONS, deliveryShotPlan } from "../lib/cricketPresentation.js";
import "./Chase.css";

const TIERS = [
  { id: "easy", label: "Easy" },
  { id: "medium", label: "Medium" },
  { id: "hard", label: "Hard" },
];

function FieldMap({ lastBall }) {
  const target = lastBall?.runs ? deliveryShotPlan(lastBall).target : null;
  return (
    <svg className="cc-radar" viewBox="-37 -33 74 66" role="img" aria-label="Field positions and last scoring shot">
      <ellipse rx="31.2" ry="26.83" fill="#214e39" stroke="#98bf91" strokeWidth=".6" />
      <ellipse rx="19" ry="16.34" fill="#2d6546" stroke="#95be94" strokeWidth=".4" strokeDasharray="1 1" />
      <rect x="-1.8" y="-9.5" width="3.6" height="19" rx=".5" fill="#d6c594" />
      {CATCH_POSITIONS.map(([x, z]) => <circle key={`${x}-${z}`} cx={x} cy={z} r="1.25" fill="#fff5ce" />)}
      <circle cx={BOWLER_HOME[0]} cy={BOWLER_HOME[2]} r="1.5" fill="#ffbd32" />
      {target && <line x1="0" y1={BATTER_HOME[2]} x2={target[0]} y2={target[2]} stroke="#69ebff" strokeWidth="1.3" />}
    </svg>
  );
}

function calloutFor(ball) {
  if (!ball) return null;
  if (ball.wicket) return { title: `OUT! ${ball.dismissal?.toUpperCase() || "WICKET"}`, cls: "wicket" };
  if (ball.runs === 6) return { title: "SIX!", cls: "boundary" };
  if (ball.runs === 4) return { title: "FOUR!", cls: "boundary" };
  if (ball.runs === 0) return { title: ball.shot === "leave" ? "LEFT ALONE" : "DOT BALL", cls: "" };
  return { title: `${ball.runs} RUN${ball.runs === 1 ? "" : "S"}`, cls: "" };
}

export default function ChaseTab({ active = true }) {
  const [scenario, setScenario] = useState(() => CHASE_SCENARIOS.medium[0]);
  const [match, setMatch] = useState(defaultMatch);
  const teams = matchTeams(match);
  const ground = grounds[match.venue];
  const tier = scenario.difficulty;
  const [game, setGame] = useState(null);
  const [pending, setPending] = useState(null);
  const [nextLength, setNextLength] = useState(() => nextBowlerLength());
  const [cameraView, setCameraView] = useState("director");
  const [motion, setMotion] = useState(() => !window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [fullscreen, setFullscreen] = useState(false);
  const [notice, setNotice] = useState("");
  const stage = useRef(null);
  const players = game && inningsPlayers(teams.you, teams.computer, game.log.slice().reverse(), { ...scenario, totalBalls: game.totalBalls });
  const hand = players?.striker.hand;

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updateMotion = () => setMotion(!preference.matches);
    const updateFullscreen = () => setFullscreen(Boolean(stage.current && document.fullscreenElement === stage.current));
    preference.addEventListener("change", updateMotion);
    document.addEventListener("fullscreenchange", updateFullscreen);
    return () => {
      preference.removeEventListener("change", updateMotion);
      document.removeEventListener("fullscreenchange", updateFullscreen);
    };
  }, []);

  async function toggleFullscreen() {
    try {
      if (fullscreen) await document.exitFullscreen();
      else await stage.current.requestFullscreen();
      setNotice("");
    } catch {
      setNotice("Fullscreen is unavailable in this browser.");
    }
  }

  function launchScenario() {
    setGame(createChaseState(scenario));
    setNextLength(nextBowlerLength());
    setPending(null);
    setNotice("");
  }

  const playShot = useCallback((shot) => {
    if (!active || !game || game.finished || pending) return;
    setPending(applyChaseBall(game, { ...resolveChaseBall({ shot, length: nextLength, difficulty: tier }), hand }));
  }, [active, game, pending, nextLength, tier, hand]);

  function completeBall(ball) {
    if (pending?.lastBall !== ball) return;
    setGame(pending);
    setPending(null);
    setNextLength(nextBowlerLength());
  }

  useEffect(() => {
    if (!active || !game || game.finished || pending) return undefined;
    const onKey = (event) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.target.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(event.target.tagName)) return;
      const match = SHOT_MODES.find((m) => m.key === event.key);
      if (match) {
        event.preventDefault();
        playShot(match.id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, game, pending, playShot]);

  if (!game) {
    return (
      <section className="cc-wrap cc-hub">
        <div className="cc-intro">
          <span className="cc-kicker">{ground.name} &nbsp; / &nbsp; {teams.you.code} vs {teams.computer.code}</span>
          <h2 className="cc-brand">Chase <span>Challenge</span></h2>
          <p>Face the bowler from the crease. Pick a shot for each ball and reach the target before you run out of balls or wickets.</p>
          <button type="button" className="cc-play-now" onClick={launchScenario}>
            <Play size={20} fill="currentColor" /> Play now <span>{scenario.title}</span>
          </button>
        </div>
        <div className="cc-picker">
          <IplMatchup match={match} onChange={setMatch} />
          <div className="cc-hub-head">
            <h3>Pick your chase</h3>
            <div className="cc-tiers" role="group" aria-label="Chase difficulty">
              {TIERS.map(({ id, label }) => (
                <button
                  key={id}
                  type="button"
                  className={`cc-tier-btn ${tier === id ? "active" : ""}`}
                  aria-pressed={tier === id}
                  onClick={() => setScenario(CHASE_SCENARIOS[id][0])}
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
                <small>{item.subtitle} · {item.wicketLimit - item.startWickets} wickets left</small>
                {scenario.id === item.id && <Check size={18} aria-hidden="true" />}
              </button>
            ))}
          </div>
        </div>
      </section>
    );
  }

  const runsNeeded = Math.max(0, scenario.target - game.runs);
  const ballsLeft = game.totalBalls - game.balls;
  const wicketsLeft = scenario.wicketLimit - game.wickets;
  const rrr = ballsLeft > 0 ? ((runsNeeded / ballsLeft) * 6).toFixed(2) : "0.00";
  const callout = !pending && calloutFor(game.lastBall);
  const over = game.log.slice(0, game.balls % 6 || 6).reverse();
  const { striker, partner, bowler } = players;

  return (
    <section className="cc-wrap cc-stage" ref={stage} aria-label="Chase Challenge">
      <CricketArena
        chase
        active={active}
        phase={game.finished ? "finished" : "playing"}
        lastBall={pending?.lastBall ?? null}
        cameraView={cameraView}
        motion={motion}
        batting="you"
        bowlingLength={nextLength}
        winner={game.finished ? (game.won ? "you" : "computer") : "tie"}
        ceremony={game.finished && motion ? "victory" : null}
        players={players}
        teams={teams}
        venue={match.venue}
        scoreboard={{ innings: 2, batting: "you", target: scenario.target, history: game.log, scores: { you: game } }}
        onPresentationComplete={completeBall}
      />

      <div className="cc-hud-top">
        <div className="cc-scorebug" aria-live="polite" style={{ borderLeftColor: teams.you.color }}>
          <div className="cc-scorebug-main">
            <strong>{teams.you.code} {game.runs}/{game.wickets}</strong>
            <span>{formatOvers(game.balls)} / {scenario.totalOvers} ov</span>
          </div>
          <div className="cc-scorebug-sub">
            {game.finished
              ? (game.won ? `Won by ${wicketsLeft} wkt${wicketsLeft === 1 ? "" : "s"}` : `Short by ${runsNeeded} run${runsNeeded === 1 ? "" : "s"}`)
              : `Need ${runsNeeded} off ${ballsLeft} · RRR ${rrr}`}
          </div>
          <div className="cc-scorebug-sub">vs {teams.computer.code} · Target {scenario.target}</div>
          {!game.finished && <div className="cc-batters"><b aria-label={`On strike: ${striker.name}`}>{striker.name} * / {hand}HB</b><span aria-label={`Non-striker: ${partner.name}`}>{partner.name} / {partner.hand}HB</span></div>}
          <div className="cc-over" aria-label="Latest over">
            {Array.from({ length: 6 }, (_, index) => {
              const ball = over[index];
              return <span key={index} className={ball?.wicket ? "out" : ball?.runs >= 4 ? "boundary" : ""}>{ball?.wicket ? "W" : ball?.runs ?? "-"}</span>;
            })}
          </div>
        </div>
        <div className="cc-pitch-pill">{ground.name} · {tier.toUpperCase()}</div>
        <div className="cc-bowler-box">
          <div className="cc-controls-mini" role="group" aria-label="Game controls">
            <button type="button" className="cc-mini-btn" onClick={launchScenario} title="Restart" aria-label="Restart"><RotateCcw size={16} /></button>
            <button type="button" className="cc-mini-btn" onClick={() => setGame(null)} title="Scenarios" aria-label="Scenarios"><LayoutGrid size={16} /></button>
            {document.fullscreenEnabled && (
              <button type="button" className="cc-mini-btn" onClick={toggleFullscreen} aria-label={fullscreen ? "Exit fullscreen" : "Enter fullscreen"}>
                {fullscreen ? <Minimize size={16} /> : <Maximize size={16} />}
              </button>
            )}
          </div>
          {!game.finished && <div className="cc-bowler-card">
            <b>{bowler}</b>
            <small>{pending ? "In play" : "Next delivery"}</small>
            <strong>{nextLength}</strong>
          </div>}
          {notice && <span role="alert">{notice}</span>}
        </div>
      </div>

      {callout && !game.finished && (
        <div className="cc-callout" role="status" key={game.balls}>
          <h3 className={`cc-callout-title ${callout.cls}`}>{callout.title}</h3>
          <span className="cc-callout-pill">{formatOvers(game.lastBall.ball)} ov · {game.lastBall.length}</span>
        </div>
      )}

      {game.finished ? (
        <div className="cc-result-modal" role="status">
          <strong>{game.won ? `${teams.you.code} win the chase!` : `${teams.computer.code} defended!`}</strong>
          <span>
            {game.won
              ? `Reached ${scenario.target} with ${ballsLeft} ball${ballsLeft === 1 ? "" : "s"} and ${wicketsLeft} wicket${wicketsLeft === 1 ? "" : "s"} left.`
              : `Finished on ${game.runs}/${game.wickets}, ${runsNeeded} run${runsNeeded === 1 ? "" : "s"} short of ${scenario.target}.`}
          </span>
          <div className="cc-result-actions">
            <button type="button" className="cc-shot-btn big" onClick={launchScenario}>Play Again</button>
            <button type="button" className="cc-shot-btn" onClick={() => setGame(null)}>Change Scenario</button>
          </div>
        </div>
      ) : (
        <div className="cc-hud-bottom">
          <div className="cc-cameras" role="group" aria-label="Camera view">
            {[["director", "Director"], ["pitch", "Pitch"], ["helmet", "Helmet Cam"], ["chase", "Broadcast"]].map(([id, label]) =>
              <button type="button" key={id} className="cc-mini-btn" aria-pressed={cameraView === id} onClick={() => setCameraView(id)}>{label}</button>)}
          </div>
          <div className="cc-shots" role="group" aria-label="Shot controls">
            {SHOT_MODES.map((mode) => (
              <button
                key={mode.id}
                type="button"
                className={`cc-shot-btn ${mode.id === "loft" ? "big" : ""} ${pending?.lastBall.shot === mode.id ? "playing" : ""}`}
                disabled={Boolean(pending)}
                onClick={() => playShot(mode.id)}
                aria-keyshortcuts={mode.key}
                title={mode.hint}
              >
                <span className="cc-key">{mode.key}</span>
                {mode.label}
              </button>
            ))}
          </div>
          <FieldMap lastBall={game.log.find((ball) => ball.runs > 0)} />
        </div>
      )}
    </section>
  );
}
