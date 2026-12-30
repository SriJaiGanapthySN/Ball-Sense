import { useEffect, useRef, useState } from "react";
import { Crosshair, History, RotateCcw, Share2, Shield, Target, Trophy, Volume2, VolumeX, Wind, Zap } from "lucide-react";
import {
  BALLS, chaseState, dealChase, dealOver, LENGTHS, LEVELS, mark, playShot, PURE, readShot, realOutcome, recordOver,
  shareText, SHOTS, spot, sweetWindow,
} from "../lib/findTheGap.js";
import { Avatar } from "./DreamPrimitives.jsx";
import { tone } from "./MatchAudio.jsx";
import { ScoreBurst } from "./StatMotion.jsx";
import "./FindTheGap.css";

const STORE = "ballsense-gap-v1";
const RUNUP_MS = 750;
const DELIVERY_MS = { fast: 950, medium: 1150, spin: 1400 };
const SHOT_ICONS = { defend: Shield, ground: Target, lofted: Wind };
const RELEASE_Y = -0.33;
const lerp = (a, b, p) => a + (b - a) * p;
const easeOut = (p) => 1 - (1 - p) ** 3;
const reduced = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

function loadStore() {
  try { return JSON.parse(window.localStorage.getItem(STORE)) || {}; } catch { return {}; }
}

/** Progress 0-1 over `duration` while `token` is set; restarts when the token changes. */
function useClock(token, duration, onEnd) {
  const [t, setT] = useState(0);
  const start = useRef(0);
  const end = useRef(onEnd);
  end.current = onEnd;
  useEffect(() => {
    if (token === null) return;
    setT(0);
    start.current = performance.now();
    let frame;
    const tick = (now) => {
      const p = Math.min(1, (now - start.current) / duration);
      setT(p);
      if (p < 1) frame = requestAnimationFrame(tick);
      else end.current();
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [token, duration]);
  return [t, () => Math.min(1, (performance.now() - start.current) / duration)];
}

function noise(context, start, duration, frequency, volume) {
  const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * duration), context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  const source = context.createBufferSource();
  const filter = context.createBiquadFilter();
  const gain = context.createGain();
  source.buffer = buffer;
  filter.type = "bandpass";
  filter.frequency.value = frequency;
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + (duration > 0.5 ? duration * 0.3 : 0.004));
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  source.connect(filter).connect(gain).connect(context.destination);
  source.start(start);
  source.stop(start + duration);
}

function useSound(enabled) {
  const audio = useRef(null);
  useEffect(() => () => audio.current?.close(), []);
  return (kind, call) => {
    if (!enabled || !window.AudioContext) return;
    const context = (audio.current ??= new window.AudioContext());
    context.resume();
    const now = context.currentTime;
    if (kind === "bat") {
      noise(context, now, 0.05, 2400, 0.5);
      tone(context, context.destination, 1650, now, 0.07, "triangle");
    } else if (kind === "crowd") {
      noise(context, now, 1.6, 850, 0.22);
    } else if (kind === "wicket") {
      tone(context, context.destination, 150, now, 0.4, "triangle");
      noise(context, now + 0.08, 1.1, 600, 0.14);
    }
    if (call && window.speechSynthesis) {
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(call), { rate: 1.08, lang: "en-IN" }));
    }
  };
}

function arcPath(from, to, side) {
  const [a, b] = side > 0 ? [from, to] : [-to, -from];
  const p1 = spot(a, 1), p2 = spot(b, 1);
  return `M0 0L${p1.x} ${p1.y}A1 1 0 ${b - a > 180 ? 1 : 0} 1 ${p2.x} ${p2.y}Z`;
}

function Field({ ball, stage, aim, preview, shot, result, swung, t, onAim, onPreview, onSwing }) {
  const svg = useRef(null);
  const length = LENGTHS[ball.length];
  const lineX = { "outside off": 0.03, "off stump": 0.015, middle: 0, "leg stump": -0.015 }[ball.line] * ball.side;
  const looking = preview ?? aim;
  const read = looking !== null && stage !== "flight" && stage !== "result" ? readShot(ball, looking, shot) : null;
  const flying = stage === "flight" || stage === "result";
  const p = stage === "result" ? 1 : stage === "flight" ? easeOut(t) : 0;
  const end = result?.path;

  function angleAt(event) {
    const point = svg.current.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const { x, y } = point.matrixTransform(svg.current.getScreenCTM().inverse());
    return Math.hypot(x, y) > 0.08 ? Math.atan2(x, -y) * 180 / Math.PI : null;
  }

  let ballAt = null, radius = 0.02, shadow = null;
  if (stage === "delivery") {
    const before = t <= PURE;
    const q = before ? t / PURE : (t - PURE) / (1 - PURE);
    const y = before ? lerp(RELEASE_Y, 0, q) : lerp(0, 0.15, q);
    const height = before ? Math.max(0, (length.y - y) / (length.y - RELEASE_Y)) : 0.25 + q * 0.3;
    ballAt = { x: lerp(lineX * 0.4, lineX, before ? q : 1), y };
    radius = 0.018 + height * 0.014;
  } else if (flying && end) {
    const ground = { x: lerp(0, end.x, p), y: lerp(0, end.y, p) };
    ballAt = ground;
    if (result.flight === "air") {
      const lift = Math.sin(Math.PI * Math.min(1, p)) * (result.runs === 6 ? 1.8 : 1.1);
      radius = 0.02 * (1 + lift);
      shadow = ground;
      ballAt = { x: ground.x, y: ground.y - lift * 0.06 };
    }
  }

  // The fielder involved runs at the ball; on a boundary the nearest deep fielder gives chase.
  const chaser = flying && end && (result.fielder || (result.runs >= 4 && ball.field.filter((f) => f.deep)
    .sort((a, b) => Math.hypot(a.x - end.x, a.y - end.y) - Math.hypot(b.x - end.x, b.y - end.y))[0]?.key));
  const position = (f) => {
    if (f.key === "bowler") {
      if (stage === "aim") return { x: 0, y: -0.62 };
      if (stage === "runup") return { x: 0.02 * ball.side, y: lerp(-0.62, RELEASE_Y - 0.03, t) };
      return { x: 0.02 * ball.side, y: RELEASE_Y + 0.04 };
    }
    if (f.key !== chaser || !end) return f;
    const reach = result.fielder ? Math.min(1, p * 1.15) : p * 0.45;
    return { x: lerp(f.x, end.x, reach), y: lerp(f.y, end.y, reach) };
  };
  const boundary = flying && result && !result.out && result.runs >= 4 && p > 0.8;

  return (
    <svg ref={svg} className="fg-field" viewBox="-1.12 -1.12 2.24 2.24" data-stage={stage} data-out={Boolean(result?.out && stage === "result")}
      role="img" aria-label={stage === "aim" ? "Field. Tap where you want to hit the ball." : stage === "delivery" ? "Tap to swing." : "Field"}
      onPointerMove={(e) => stage === "aim" && onPreview(angleAt(e))} onPointerLeave={() => onPreview(null)}
      onPointerDown={(e) => { if (stage === "delivery") { e.preventDefault(); onSwing(); } }}
      onClick={(e) => { const angle = stage === "aim" && angleAt(e); if (angle !== false && angle !== null) onAim(angle); }}>
      <defs>
        <radialGradient id="fg-grass" r="0.75">
          <stop offset="0" stopColor="#1f6a43" /><stop offset="1" stopColor="#0f3d27" />
        </radialGradient>
        <pattern id="fg-stripes" width="0.2" height="2.4" patternUnits="userSpaceOnUse">
          <rect width="0.1" height="2.4" fill="#ffffff" opacity="0.035" />
        </pattern>
      </defs>
      <circle r="1" fill="url(#fg-grass)" />
      <circle r="1" fill="url(#fg-stripes)" />
      <circle r="1" className="fg-rope" data-flash={boundary} />
      <circle r="0.56" className="fg-ring" />
      {stage !== "flight" && stage !== "result" && length.arcs.map(([from, to]) => (
        <path key={from} d={arcPath(from, to, ball.side)} className="fg-zone" />
      ))}
      <rect x="-0.055" y="-0.37" width="0.11" height="0.44" rx="0.012" className="fg-pitch" />
      <path d="M-0.045 -0.33h0.09M-0.045 0.03h0.09" className="fg-crease" />
      <g className="fg-stumps" data-broken={Boolean(result && ["bowled", "lbw"].includes(result.out) && flying)}>
        <rect x="-0.016" y="0.035" width="0.007" height="0.018" /><rect x="-0.0035" y="0.035" width="0.007" height="0.018" /><rect x="0.009" y="0.035" width="0.007" height="0.018" />
      </g>
      {stage === "delivery" && t > PURE * ((length.y - RELEASE_Y) / -RELEASE_Y) && <ellipse cx={lineX * 0.85} cy={length.y} rx="0.018" ry="0.009" className="fg-pitchmark" />}
      {looking !== null && !flying && (() => {
        const target = spot(looking, 0.97);
        return (
          <g className="fg-aim" data-tone={read?.tone} data-preview={aim === null}>
            <line x1="0" y1="0" x2={target.x} y2={target.y} />
            <circle cx={target.x} cy={target.y} r="0.045" />
          </g>
        );
      })()}
      {ball.field.map((f) => {
        const at = position(f);
        return (
          <g key={f.key} className="fg-fielder" data-deep={f.deep} data-role={f.key} data-active={f.key === chaser} transform={`translate(${at.x} ${at.y})`}>
            <circle r="0.036" /><title>{f.name}</title>
          </g>
        );
      })}
      <g className="fg-batter">
        <line x1="0" y1="0" x2="0" y2="-0.075" className="fg-bat" style={{ transform: `rotate(${swung !== null && stage !== "aim" && stage !== "runup" ? (aim ?? 0) : ball.side * 160}deg)` }} />
        <circle r="0.028" />
      </g>
      {shadow && <ellipse cx={shadow.x} cy={shadow.y} rx="0.02" ry="0.012" className="fg-shadow" />}
      {ballAt && <circle cx={ballAt.x} cy={ballAt.y} r={radius} className="fg-ball" />}
      {flying && end && <line x1="0" y1="0" x2={ballAt?.x ?? end.x} y2={ballAt?.y ?? end.y} className="fg-trail" data-out={Boolean(result.out)} />}
    </svg>
  );
}

function Meter({ ball, aim, shot, level, stage, t, swingAt, quality }) {
  const half = sweetWindow(ball, aim ?? 0, shot, level);
  const live = stage === "delivery";
  return (
    <div className="fg-meter" data-live={live}>
      <div className="fg-track" style={{ "--pure": `${PURE * 100}%`, "--window": `${half * 100}%` }}>
        <i className="fg-solid" /><i className="fg-sweet" /><i className="fg-pure" />
        {live && <b className="fg-arrow" style={{ left: `${t * 100}%` }} />}
        {swingAt !== null && stage !== "aim" && <b className="fg-hit" data-quality={quality} style={{ left: `${swingAt * 100}%` }} />}
      </div>
      <div className="fg-meter-foot"><span>Early</span><span>Sweet · red = pure</span><span>Late</span></div>
    </div>
  );
}

export default function FindTheGap({ initial }) {
  const [store, setStore] = useState(loadStore);
  const [mode, setMode] = useState("practice");
  const [level, setLevel] = useState(() => (LEVELS[store.level] ? store.level : "normal"));
  const [sound, setSound] = useState(() => store.sound ?? true);
  const [over, setOver] = useState(initial);
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState([]);
  const [stage, setStage] = useState("aim");
  const [shot, setShot] = useState("ground");
  const [aim, setAim] = useState(null);
  const [preview, setPreview] = useState(null);
  const [swingAt, setSwingAt] = useState(null);
  const [shared, setShared] = useState("");
  const [bestBefore, setBestBefore] = useState(() => store.best || 0);
  const play = useSound(sound);
  const ball = over.balls[index];
  const result = stage === "flight" || stage === "result" ? results[index] : null;
  const runs = results.reduce((sum, r) => sum + r.runs, 0);
  const wickets = results.filter((r) => r.out).length;
  const chase = over.mode === "chase" ? over.chase : null;
  const state = chase ? chaseState(chase, results) : results.length === BALLS ? "done" : "on";
  const finished = stage === "result" && state !== "on";
  const deliveryMs = DELIVERY_MS[ball.kind] * LEVELS[level].speed;
  const flightMs = reduced() ? 250 : result?.runs === 6 ? 1150 : result?.out ? 950 : 800;

  function persist(patch) {
    setStore((previous) => {
      const next = { ...previous, ...patch };
      try { window.localStorage.setItem(STORE, JSON.stringify(next)); } catch { /* storage unavailable */ }
      return next;
    });
  }

  const [runupT] = useClock(stage === "runup" ? `r${index}` : null, reduced() ? 300 : RUNUP_MS, () => setStage("delivery"));
  const [deliveryT, elapsed] = useClock(stage === "delivery" ? `d${index}` : null, deliveryMs, () => resolve(null));
  const [flightT] = useClock(stage === "flight" ? `f${index}` : null, flightMs, landed);
  const t = stage === "runup" ? runupT : stage === "delivery" ? deliveryT : flightT;

  function resolve(timing) {
    if (stage !== "delivery") return;
    const outcome = playShot(ball, aim, timing, shot, level);
    setSwingAt(timing);
    setResults((previous) => (previous.length > index ? previous : [...previous, outcome]));
    setStage("flight");
    if (timing !== null && outcome.shot !== "defend") play("bat");
  }

  function landed() {
    const r = results[index];
    setStage("result");
    if (!r) return;
    if (r.out) play("wicket", r.out === "caught" ? "Caught!" : "Out!");
    else if (r.runs >= 4) play("crowd", r.runs === 6 ? "Six!" : "Four!");
  }

  useEffect(() => {
    if (!finished) return;
    persist(recordOver(store, { mode: over.mode, runs, wickets, marks: results.map(mark).join(" "), state, at: Date.now() }));
  }, [finished]); // eslint-disable-line react-hooks/exhaustive-deps

  function newOver(nextMode = mode) {
    setMode(nextMode);
    setOver(nextMode === "chase" ? dealChase() : dealOver());
    setIndex(0);
    setResults([]);
    setStage("aim");
    setAim(null);
    setSwingAt(null);
    setShared("");
    setBestBefore(store.best || 0);
  }

  function next() {
    setIndex(index + 1);
    setStage("aim");
    setAim(null);
    setSwingAt(null);
  }

  function commit(angle) {
    setAim(angle);
    setPreview(null);
    setStage("runup");
  }

  useEffect(() => {
    function onKey(event) {
      if (event.target.closest?.("input, textarea, select")) return;
      if (stage === "delivery" && (event.code === "Space" || event.key === "Enter")) {
        event.preventDefault();
        resolve(elapsed());
      } else if (stage === "aim" && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
        event.preventDefault();
        setPreview((current) => Math.max(-180, Math.min(180, (current ?? 0) + (event.key === "ArrowLeft" ? -6 : 6))));
      } else if (stage === "aim" && event.key === "Enter" && preview !== null) {
        event.preventDefault();
        commit(preview);
      } else if (stage === "result" && event.key === "Enter" && !finished) {
        event.preventDefault();
        next();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  async function share() {
    const text = shareText(over, results);
    try {
      if (navigator.share) await navigator.share({ text, url: window.location.href });
      else await navigator.clipboard.writeText(`${text}\n${window.location.href}`);
      setShared(navigator.share ? "Shared!" : "Copied to clipboard");
    } catch { /* share cancelled */ }
  }

  const left = BALLS - results.length;
  const need = chase ? Math.max(0, chase.need - runs) : 0;
  const read = (preview ?? aim) !== null ? readShot(ball, preview ?? aim, shot) : null;
  const realRuns = over.balls.slice(0, results.length).reduce((sum, b) => sum + b.runs, 0);
  const newBest = finished && over.mode === "practice" && runs > bestBefore;
  const ShotIcon = SHOT_ICONS[shot];

  return (
    <div className="fg" data-stage={stage}>
      <div className="fg-toolbar">
        <div className="segmented-control" role="group" aria-label="Game mode">
          {[["practice", "Practice over"], ["chase", "Last-over chase"]].map(([value, label]) => (
            <button key={value} aria-pressed={mode === value} className={mode === value ? "selected" : ""} onClick={() => newOver(value)}>{label}</button>
          ))}
        </div>
        <div className="segmented-control" role="group" aria-label="Difficulty">
          {Object.entries(LEVELS).map(([value, { label }]) => (
            <button key={value} aria-pressed={level === value} className={level === value ? "selected" : ""}
              onClick={() => { setLevel(value); persist({ level: value }); }}>{label}</button>
          ))}
        </div>
        <button className="square-button" aria-pressed={sound} aria-label={sound ? "Mute sounds" : "Turn sounds on"} title={sound ? "Mute" : "Sound on"}
          onClick={() => { setSound(!sound); persist({ sound: !sound }); }}>{sound ? <Volume2 size={17} /> : <VolumeX size={17} />}</button>
      </div>

      <header className="sg-heading fg-heading">
        <div>
          <h2>{chase ? <>{chase.bat} need <em>{chase.need}</em> off 6</> : "Find the Gap"}</h2>
          <p>{chase
            ? `IPL ${chase.year}, ${chase.match}. ${chase.wickets} ${chase.wickets === 1 ? "wicket" : "wickets"} in hand. The real batters faced these balls. Can you finish it?`
            : "Six real IPL balls. Read the length, pick a shot, tap a gap to aim, then swing as the ball arrives."}</p>
        </div>
        <strong className="sg-progress" role="status">
          {chase && state === "on" ? `${need} off ${left}` : `${runs}/${wickets}`} · ball {Math.min(index + 1, BALLS)}/{BALLS}
        </strong>
      </header>

      <ol className="fg-balls" aria-label="This over">
        {over.balls.map((_, i) => {
          const r = results[i];
          return <li key={i} data-result={r && (stage !== "flight" || i < index) ? mark(r) : undefined} aria-current={i === index ? "step" : undefined}>
            {r && (stage !== "flight" || i < index) ? mark(r) : i + 1}
          </li>;
        })}
      </ol>

      <div className="fg-board">
        <div className="fg-pitchside">
          <div className="fg-matchup">
            <span><Avatar player={ball.bowler} size={42} /><b>{ball.bowler.name}</b><small>{ball.bowler.style || "Bowler"}</small></span>
            <em>vs</em>
            <span><Avatar player={ball.batter} size={42} /><b>{ball.batter.name}</b><small>{ball.batter.hand === "L" ? "Left" : "Right"}-hand bat</small></span>
          </div>
          <small className="fg-context">IPL {ball.year} · {ball.match} · over {ball.over - 1}.{ball.ball}</small>
          <div className="fg-field-wrap">
            <Field ball={ball} stage={stage} aim={aim} preview={preview} shot={shot} result={result} swung={swingAt} t={t}
              onAim={commit} onPreview={setPreview} onSwing={() => resolve(elapsed())} />
            {stage === "delivery" && <span className="fg-swing-cue" aria-hidden="true">SWING!</span>}
            {stage === "runup" && <span className="fg-runup-cue" aria-hidden="true">{ball.bowler.name.split(" ").at(-1)} runs in…</span>}
          </div>
        </div>

        <div className="fg-controls">
          {stage !== "flight" && stage !== "result" ? (
            <>
              <div className="fg-read">
                <span className="fg-length" data-length={ball.length}>{LENGTHS[ball.length].label}</span>
                <span>{ball.line} · {ball.kind === "spin" ? "spin" : ball.kind === "fast" ? "pace" : "medium pace"}</span>
                <p>{LENGTHS[ball.length].tip} The green areas on the field are where it can be hit.</p>
              </div>
              <div className="fg-shots" role="radiogroup" aria-label="Shot">
                {Object.entries(SHOTS).map(([key, { label }]) => {
                  const Icon = SHOT_ICONS[key];
                  return (
                    <button key={key} role="radio" aria-checked={shot === key} disabled={stage !== "aim"} onClick={() => setShot(key)}>
                      <Icon size={17} />{label}
                    </button>
                  );
                })}
              </div>
              <p className="fg-hint" data-tone={read?.tone} role="status">
                {stage === "aim" && !read && <><Crosshair size={16} />Tap the field where you want to hit it. The bowler runs in straight away.</>}
                {read && <><ShotIcon size={16} />{read.text}</>}
              </p>
              <Meter ball={ball} aim={aim ?? preview} shot={shot} level={level} stage={stage} t={stage === "delivery" ? t : 0} swingAt={swingAt} />
              <button className="btn fg-swing" disabled={stage !== "delivery"} onClick={() => resolve(elapsed())}>
                <Zap size={18} />{stage === "delivery" ? "Swing!" : stage === "runup" ? "Get ready…" : "Swing"}
              </button>
              <small className="fg-keys">Tip: tap the field again (or press Space) to swing. Arrow keys + Enter aim from the keyboard.</small>
            </>
          ) : stage === "flight" ? (
            <>
              <Meter ball={ball} aim={aim} shot={shot} level={level} stage={stage} t={1} swingAt={swingAt} quality={results[index]?.quality} />
              <p className="fg-hint">…</p>
            </>
          ) : (
            <div className="fg-result" data-quality={result.quality} data-out={Boolean(result.out)} role="status">
              <strong className="fg-call">{result.out ? (result.out === "caught" ? "CAUGHT!" : result.out === "lbw" ? "LBW!" : "BOWLED!") : result.runs === 6 ? "SIX!" : result.runs === 4 ? "FOUR!" : `${result.runs} ${result.runs === 1 ? "run" : "runs"}`}</strong>
              {result.runs >= 4 && !result.out && <ScoreBurst />}
              <p className="fg-text">{result.text}</p>
              <p className="fg-why">{result.why}</p>
              <p className="fg-commentary">“{result.commentary}”</p>
              <Meter ball={ball} aim={aim} shot={shot} level={level} stage={stage} t={1} swingAt={swingAt} quality={result.quality} />
              <p className="fg-real"><span className="kicker">What really happened</span>{realOutcome(ball)}</p>
              {!finished && <button className="btn" onClick={next}>Next ball</button>}
            </div>
          )}
        </div>
      </div>

      {finished && (
        <section className="fg-summary" data-state={state} aria-label="Over summary">
          {(state === "won" || newBest) && <ScoreBurst />}
          <div className="fg-summary-score">
            <span className="kicker">{chase ? { won: "Chased it down!", lost: "Fell short", tied: "Scores level" }[state] : newBest ? "New personal best!" : "Your over"}</span>
            <strong>{runs}/{wickets}</strong>
            <small>{results.map(mark).join(" ")}</small>
          </div>
          <div>
            <span className="kicker">{chase ? "What really happened" : "The real batters"}</span>
            <strong className="fg-summary-real">{chase ? chase.result : `${realRuns}/${over.balls.slice(0, results.length).filter((b) => b.out).length}`}</strong>
            {!chase && <small>{runs > realRuns ? "You out-batted the real thing!" : runs === realRuns ? "Level with the pros." : "The pros still have the edge."}</small>}
          </div>
          <div className="fg-summary-actions">
            <button className="btn btn-secondary" onClick={share}><Share2 size={16} />{shared || "Share"}</button>
            <button className="btn" onClick={() => newOver()}><RotateCcw size={16} />{chase ? "New chase" : "New over"}</button>
          </div>
        </section>
      )}

      <footer className="fg-records">
        <span><Trophy size={15} />Best over: <b>{store.best || 0}</b></span>
        <span>Chases won: <b>{store.chasesWon || 0}/{store.chasesPlayed || 0}</b></span>
        {store.history?.length > 0 && (
          <span className="fg-history"><History size={15} />
            {store.history.map((entry) => (
              <i key={entry.at} data-state={entry.state} title={entry.mode === "chase" ? `Chase: ${entry.state}` : "Practice over"}>{entry.runs}/{entry.wickets}</i>
            ))}
          </span>
        )}
      </footer>
    </div>
  );
}
