import { useEffect, useRef, useState } from "react";
import { Crosshair, RotateCcw, Zap } from "lucide-react";
import { BALLS, playShot, PURE, realOutcome, spot } from "../lib/findTheGap.js";
import { Avatar } from "./DreamPrimitives.jsx";
import { ScoreBurst, StatNumber } from "./StatMotion.jsx";
import "./FindTheGap.css";

const SWEEP_MS = { fast: 950, medium: 1150, spin: 1400 };
const mark = (result) => (result.out ? "W" : result.runs ? String(result.runs) : "•");

function Field({ ball, aim, result, onAim }) {
  const svg = useRef(null);
  function pick(event) {
    if (!onAim) return;
    const point = svg.current.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const { x, y } = point.matrixTransform(svg.current.getScreenCTM().inverse());
    if (Math.hypot(x, y) > 0.08) onAim(Math.atan2(x, -y) * 180 / Math.PI);
  }
  const target = aim !== null && spot(aim, 0.98);
  return (
    <svg ref={svg} className="fg-field" viewBox="-1.1 -1.1 2.2 2.2" onClick={pick} data-aiming={Boolean(onAim)}
      role="img" aria-label={onAim ? "Field. Tap where you want to hit the ball." : "Field"}>
      <circle r="1" className="fg-boundary" />
      <circle r="0.56" className="fg-ring" />
      <rect x="-0.055" y="-0.36" width="0.11" height="0.42" rx="0.01" className="fg-pitch" />
      <path d="M-0.04 -0.33h0.08M-0.04 0.03h0.08" className="fg-crease" />
      {target && !result && <line x1="0" y1="0" x2={target.x} y2={target.y} className="fg-aim" />}
      {target && !result && <circle cx={target.x} cy={target.y} r="0.045" className="fg-target" />}
      {ball.field.map((f) => (
        <circle key={f.key} cx={f.x} cy={f.y} r="0.036" className="fg-fielder" data-deep={f.deep} data-role={f.key}>
          <title>{f.name}</title>
        </circle>
      ))}
      <circle r="0.03" className="fg-batter" />
      {result?.path && (
        <g key={`${ball.batter.id}-${ball.over}-${ball.ball}`} className="fg-shot" data-out={Boolean(result.out)}>
          <line x1="0" y1="0" x2={result.path.x} y2={result.path.y} pathLength="1" />
          <circle r="0.028" style={{ "--x": result.path.x, "--y": result.path.y }} />
        </g>
      )}
    </svg>
  );
}

function Meter({ ball, running, onSwing }) {
  const arrow = useRef(null);
  const start = useRef(0);
  const done = useRef(false);
  const duration = SWEEP_MS[ball.kind];

  useEffect(() => {
    if (!running) return;
    done.current = false;
    start.current = performance.now();
    let frame;
    const tick = (now) => {
      const t = (now - start.current) / duration;
      if (t >= 1) {
        done.current = true;
        onSwing(null);
        return;
      }
      arrow.current.style.left = `${t * 100}%`;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [running]); // eslint-disable-line react-hooks/exhaustive-deps

  function swing() {
    if (!running || done.current) return;
    done.current = true;
    onSwing(Math.min(1, (performance.now() - start.current) / duration));
  }

  useEffect(() => {
    if (!running) return;
    const onKey = (event) => {
      if (event.code !== "Space" && event.key !== "Enter") return;
      event.preventDefault();
      swing();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="fg-meter">
      <div className="fg-meter-head">
        <span>{running ? "Swing when the arrow hits the red line" : "Timing"}</span>
        <small>{ball.kind === "spin" ? "Spin: more time" : ball.kind === "fast" ? "Pace: tight window" : "Medium pace"}</small>
      </div>
      <div className="fg-track" style={{ "--pure": `${PURE * 100}%`, "--window": `${ball.window * 100}%` }}>
        <i className="fg-solid" /><i className="fg-sweet" /><i className="fg-pure" />
        <b ref={arrow} className="fg-arrow" data-running={running} />
      </div>
      <div className="fg-meter-foot"><span>Early</span><span>Sweet / red = pure</span><span>Late</span></div>
      <button className="btn fg-swing" disabled={!running} onClick={swing}><Zap size={17} />Swing</button>
    </div>
  );
}

export default function FindTheGap({ initial: over, onNewRound }) {
  const [index, setIndex] = useState(0);
  const [aim, setAim] = useState(null);
  const [phase, setPhase] = useState("aim");
  const [results, setResults] = useState([]);
  const ball = over[index];
  const result = phase === "result" ? results[index] : null;
  const finished = results.length === BALLS && phase === "result" && index === BALLS - 1;
  const runs = results.reduce((sum, r) => sum + r.runs, 0);
  const wickets = results.filter((r) => r.out).length;

  function swing(timing) {
    setResults((previous) => [...previous, playShot(ball, aim, timing)]);
    setPhase("result");
  }

  function next() {
    setIndex(index + 1);
    setAim(null);
    setPhase("aim");
  }

  return (
    <>
      <header className="sg-heading">
        <div>
          <h2>Find the Gap</h2>
          <p>Six real IPL balls. Tap the field to aim, then swing on the red line. Pure timing clears the rope; a fielder in line can still stop or catch it.</p>
        </div>
        <strong className="sg-progress" role="status">{runs}/{wickets} · ball {Math.min(index + 1, BALLS)} of {BALLS}</strong>
      </header>
      <ol className="fg-balls" aria-label="This over">
        {over.map((_, i) => <li key={i} data-result={results[i] ? mark(results[i]) : undefined} aria-current={i === index ? "step" : undefined}>{results[i] ? mark(results[i]) : i + 1}</li>)}
      </ol>
      <div className="fg-board">
        <div className="fg-pitchside">
          <div className="fg-matchup">
            <span><Avatar player={ball.bowler} size={40} /><b>{ball.bowler.name}</b><small>{ball.bowler.style || "Bowler"}</small></span>
            <em>vs</em>
            <span><Avatar player={ball.batter} size={40} /><b>{ball.batter.name}</b><small>{ball.batter.hand === "L" ? "Left" : "Right"}-hand bat</small></span>
          </div>
          <small className="fg-context">IPL {ball.year} · {ball.match} · over {ball.over - 1}.{ball.ball}</small>
          <Field ball={ball} aim={aim} result={result} onAim={phase === "aim" ? setAim : null} />
        </div>
        <div className="fg-controls">
          {phase !== "result" ? (
            <>
              <p className="fg-step"><Crosshair size={16} />{aim === null ? "Tap a gap in the field to aim." : "Aim set. Tap again to change it."}</p>
              <Meter key={index} ball={ball} running={phase === "bowling"} onSwing={swing} />
              {phase === "aim" && <button className="btn btn-secondary" disabled={aim === null} onClick={() => setPhase("bowling")}>Face the ball</button>}
            </>
          ) : (
            <div className="fg-result" data-quality={result.quality} data-out={Boolean(result.out)} role="status">
              <strong className="fg-call">{result.out ? "OUT!" : result.runs === 6 ? "SIX!" : result.runs === 4 ? "FOUR!" : `${result.runs} ${result.runs === 1 ? "run" : "runs"}`}</strong>
              {result.runs >= 4 && !result.out && <ScoreBurst />}
              <p>{result.text}</p>
              <p className="fg-real"><span className="kicker">What really happened</span>{realOutcome(ball)}</p>
              {!finished && <button className="btn" onClick={next}>Next ball</button>}
            </div>
          )}
        </div>
      </div>
      {finished && (
        <section className="fg-summary" aria-label="Over summary">
          <div>
            <span className="kicker">Your over</span>
            <strong><StatNumber value={runs} />/{wickets}</strong>
          </div>
          <div>
            <span className="kicker">The real batters</span>
            <strong>{over.reduce((sum, b) => sum + b.runs, 0)}/{over.filter((b) => b.out).length}</strong>
          </div>
          <p>{runs > over.reduce((sum, b) => sum + b.runs, 0) ? "You out-batted the real thing!" : "The pros still have the edge. Go again?"}</p>
          <button className="btn" onClick={() => onNewRound()}><RotateCcw size={16} />New over</button>
        </section>
      )}
    </>
  );
}
