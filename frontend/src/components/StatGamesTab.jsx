import { useEffect, useState } from "react";
import { ArrowDown, ArrowRight, ArrowUp, Check, Heart, RotateCcw, Trophy, X } from "lucide-react";
import { int, ROLE_LABEL } from "../lib/dreamFormat.js";
import { findPlayers } from "../lib/guessPlayer.js";
import { bingoLines, dealBingo, dealHunt, playBingo, players, statDeck, STATS, through } from "../lib/statGames.js";
import { Avatar } from "./DreamPrimitives.jsx";
import BlindRanking from "./BlindRanking.jsx";
import { ScoreBurst, StatBar, StatNumber } from "./StatMotion.jsx";
import "./StatGames.css";

function Heading({ title, progress, children }) {
  return (
    <header className="sg-heading">
      <div><h2>{title}</h2><p>{children}</p></div>
      <strong key={progress} className="sg-progress" role="status">{progress}</strong>
    </header>
  );
}

function Player({ player, label, value, maximum, reveal, correct }) {
  return (
    <article className="sg-player" aria-live="polite">
      <span className="kicker">{label}</span>
      <Avatar key={player.id} player={player} size={104} />
      <h3 key={`name-${player.id}`}>{player.name}</h3>
      <span>{player.country} / {ROLE_LABEL[player.role]}</span>
      <small>IPL {player.first}{player.last !== player.first && ` - ${player.last}`}</small>
      {value !== undefined && (
        <div className="sg-stat">
          <strong key={`${player.id}-${value}`} className={`sg-value ${value === null ? "unknown" : reveal ? "revealed" : ""}`}>
            {value === null ? "?" : reveal ? <StatNumber value={value} /> : int(value)}
            {correct && <ScoreBurst />}
          </strong>
          {maximum && <StatBar value={value} maximum={maximum} />}
        </div>
      )}
    </article>
  );
}

const TIERS = [[50, "Hall of Fame"], [20, "Centurion"], [10, "Half-century form"], [6, "Set at the crease"],
  [3, "Finding the gaps"], [1, "Off the mark"], [0, "Golden duck"]];
const BEST_KEY = "ballsense-higher-lower-best";
const TRAIL = 10;

function StreakOver({ streak, perfect, run, label, onReplay }) {
  const [best] = useState(() => {
    try { return Number(window.localStorage.getItem(BEST_KEY)) || 0; } catch { return 0; }
  });
  const record = streak > best;
  useEffect(() => {
    if (!record) return;
    try { window.localStorage.setItem(BEST_KEY, String(streak)); } catch { /* storage unavailable */ }
  }, [record, streak]);
  const tier = TIERS.find(([minimum]) => streak >= minimum)[1];
  return (
    <section className="sg-over" data-perfect={perfect} data-record={record} aria-labelledby="sg-over-title">
      <span className="sg-stamp" aria-hidden="true">{perfect ? "Not out" : "Out!"}</span>
      <div className="sg-over-score">
        <span className="kicker">{perfect ? "Deck cleared" : "Final streak"}</span>
        <strong><StatNumber value={streak} duration={1100} delay={900} /></strong>
        <h3 id="sg-over-title">{tier}</h3>
        <p>{record ? <><Trophy size={15} />New personal best{best ? `, beating ${best}` : ""}</> : `Personal best: ${best}`}</p>
        {record && <ScoreBurst />}
      </div>
      <div className="sg-run">
        <span className="kicker">Your run / IPL {label}</span>
        <ol className="sg-trail">
          {run.length > TRAIL && <li className="sg-trail-more">+{run.length - TRAIL}</li>}
          {run.slice(-TRAIL).map(({ player, hit }, i) => (
            <li key={player.id} data-hit={hit} style={{ "--step": i }} title={player.name}>
              <Avatar player={player} size={42} />{hit ? <Check /> : <X />}
            </li>
          ))}
        </ol>
      </div>
      <button className="btn" onClick={onReplay}><RotateCcw size={16} />Play again</button>
    </section>
  );
}

function HigherLower({ initial: { stat, deck }, active, onNewRound }) {
  const [index, setIndex] = useState(0);
  const [call, setCall] = useState(null);
  const left = deck[index], right = deck[index + 1];
  const revealed = call !== null;
  const higher = right[stat] > left[stat];
  const correct = call === higher;
  const finished = revealed && (!correct || index === deck.length - 2);
  const maximum = revealed ? Math.max(left[stat], right[stat]) : null;

  useEffect(() => {
    if (!active || !correct || finished) return;
    const timer = window.setTimeout(() => {
      setIndex((current) => current + 1);
      setCall(null);
    }, 1300);
    return () => window.clearTimeout(timer);
  }, [active, correct, finished]);

  return (
    <>
      <Heading title={`IPL ${STATS[stat].toLowerCase()}`} progress={`Streak: ${index + Number(correct)}`}>
        Is {right.name}'s number higher or lower than {left.name}'s? A miss ends the streak.
      </Heading>
      <div className="sg-duel" data-verdict={!revealed ? undefined : correct ? "hit" : "miss"}>
        <Player player={left} label="Benchmark" value={left[stat]} maximum={maximum} />
        <span className="sg-vs" aria-hidden="true">{!revealed ? "vs" : higher ? <ArrowUp /> : <ArrowDown />}</span>
        <Player player={right} label="Challenger" value={revealed ? right[stat] : null} maximum={maximum} reveal={revealed} correct={correct} />
      </div>
      {revealed ? (
        <div className="sg-actions">
          <strong role="status" className={correct ? "sg-hit" : "sg-miss"}>
            {correct ? (finished ? "Perfect streak!" : "Correct!") : "Streak over."} {right.name} is {higher ? "higher" : "lower"} by {int(Math.abs(right[stat] - left[stat]))}.
          </strong>
        </div>
      ) : (
        <div className="sg-actions">
          <button className="btn" onClick={() => setCall(true)}><ArrowUp size={17} />Higher</button>
          <button className="btn btn-secondary" onClick={() => setCall(false)}><ArrowDown size={17} />Lower</button>
        </div>
      )}
      {finished && (
        <StreakOver streak={index + Number(correct)} perfect={correct} label={STATS[stat].toLowerCase()} onReplay={() => onNewRound()}
          run={deck.slice(1, index + 2).map((player, i) => ({ player, hit: i < index || correct }))} />
      )}
    </>
  );
}

function CricketBingo({ initial }) {
  const [card, setCard] = useState(initial);
  const { tiles, player, lives, message, last } = card;
  const lines = bingoLines(tiles);
  const newLines = last ? lines.filter((line) => line.includes(last.index)) : [];
  const lastTile = last && tiles[last.index];
  const filled = tiles.filter((t) => t.player).length;
  return (
    <>
      <Heading title={player ? "Make a line" : lives ? "Full card!" : "Out of lives"} progress={`${filled} / 16 filled`}>
        Each player fits at least one open tile. Match a club or an IPL milestone. Three misses end the game.
      </Heading>
      <div className="sg-board sg-bingo">
        <div className="sg-side">
          {player && <Player player={player} label="Find my tile" />}
          <div className="sg-counter" role="status">
            <strong className="sg-lives">
              {[1, 2, 3].map((n) => <Heart key={n} size={16} fill="currentColor" data-lost={n > lives} aria-hidden="true" />)}
              {lives} {lives === 1 ? "life" : "lives"}
            </strong>
            <strong>{lines.length} {lines.length === 1 ? "line" : "lines"}</strong>
          </div>
          <p className="sg-note" role="status" key={last?.player.id}>
            {newLines.length > 0 && <strong className="sg-bingo-call">Bingo! +{newLines.length} {newLines.length === 1 ? "line" : "lines"}</strong>}
            {message || "Complete a row, column or diagonal. Keep playing for the full card."}
            {lastTile?.stat && <> Actual: <b><StatNumber value={last.player[lastTile.stat]} /> {STATS[lastTile.stat].toLowerCase()}</b>.</>}
          </p>
        </div>
        <div className="sg-grid" role="group" aria-label="Bingo card">
          {tiles.map((tile, i) => (
            <button type="button" key={tile.label} title={tile.name || tile.label}
              disabled={!player || !!tile.player} className={lines.some((line) => line.includes(i)) ? "sg-line" : ""}
              onClick={() => setCard({ ...playBingo(card, i), last: { index: i, player } })}>
              {tile.player ? <Check size={15} /> : <small>{tile.name ? "Club" : "Stat"}</small>}
              <strong>{tile.label}</strong>
              {tile.player && <span>{tile.player.name}</span>}
              {last?.index === i && !tile.player && <X className="sg-wrong" key={last.player.id} aria-hidden="true" />}
            </button>
          ))}
          {newLines.length > 0 && (
            <div className="sg-line-celebration" key={last.player.id} aria-hidden="true">
              <svg viewBox="0 0 4 4" preserveAspectRatio="none">
                {newLines.map(([from, , , to]) => (
                  <line key={`${from}-${to}`} pathLength="1" x1={from % 4 + 0.5} y1={Math.floor(from / 4) + 0.5}
                    x2={to % 4 + 0.5} y2={Math.floor(to / 4) + 0.5} />
                ))}
              </svg>
              <ScoreBurst />
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function StatHunt({ initial: questions }) {
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState([]);
  const [query, setQuery] = useState("");
  const { club, target, answers: valid } = questions[index];
  const matches = findPlayers(players, query);
  const attempt = answers[index];
  const shown = attempt && (attempt.player ?? valid[0]);
  const score = answers.filter((a) => a.correct).length;
  const finished = answers.length === questions.length;

  function pick(player) {
    setAnswers([...answers, { player, correct: valid.some((p) => p.id === player?.id) }]);
    setQuery("");
  }

  return (
    <>
      <Heading title={finished ? "Hunt complete" : `Question ${index + 1} of ${questions.length}`} progress={`${score} / ${questions.length} correct`}>
        Pick one player who fits both clues. The stat counts their whole IPL career, not just this club.
      </Heading>
      <div className="sg-innings" role="group" aria-label="Question progress">
        {questions.map((question, i) => (
          <span key={question.club.id} aria-current={i === index ? "step" : undefined} data-correct={answers[i]?.correct}>
            {!answers[i] ? i + 1 : answers[i].correct ? <Check size={16} aria-label="Correct" /> : <X size={16} aria-label="Miss" />}
          </span>
        ))}
      </div>
      <div className="sg-clues" key={index}>
        <div data-correct={attempt?.player ? club.fits(shown) : undefined}><span className="kicker">Played for</span><strong>{club.name}</strong></div>
        <div data-correct={attempt?.player ? target.fits(shown) : undefined}><span className="kicker">IPL milestone</span><strong>{target.label}</strong></div>
      </div>
      {attempt ? (
        <div className="sg-answer">
          <div className="sg-comparison" role="status">
            <strong className={attempt.correct ? "sg-hit" : "sg-miss"}>
              {!attempt.player ? "Skipped. Example:" : attempt.correct ? "Correct!" : "Not a match."} {shown.name} {club.fits(shown) ? "played" : "did not play"} for {club.label}.
            </strong>
            <div className="sg-stat-line">
              <strong><StatNumber value={shown[target.stat]} /> {STATS[target.stat].toLowerCase()}</strong>
              <span>Target: {int(target.minimum)}</span>
            </div>
            <StatBar value={shown[target.stat]} maximum={Math.max(target.minimum, shown[target.stat]) * 1.06} target={target.minimum} />
            {attempt.correct && <ScoreBurst />}
          </div>
          <details>
            <summary>Valid answers ({valid.length}): {valid.slice(0, 3).map((p) => p.name).join(", ")}{valid.length > 3 && "..."}</summary>
            <ul>{valid.map((p) => <li key={p.id}>{p.name} / {int(p[target.stat])}</li>)}</ul>
          </details>
          {!finished && <button className="btn" onClick={() => setIndex(index + 1)}>Next question <ArrowRight size={16} /></button>}
        </div>
      ) : (
        <div className="sg-search">
          <label>Search IPL players
            <input type="search" autoComplete="off" placeholder="Type a name, then select your answer" value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Enter" && matches.length === 1) pick(matches[0]); }} />
          </label>
          {query.trim() && !matches.length && <p role="status">No matching names. Try a surname.</p>}
          {matches.map((p) => <button type="button" key={p.id} className="sg-option" onClick={() => pick(p)}>
            <strong>{p.name}</strong><span>{p.full !== p.name && `${p.full} / `}{p.country}</span>
          </button>)}
          <button className="text-button" onClick={() => pick(null)}>Skip and reveal answers</button>
        </div>
      )}
    </>
  );
}

const GAMES = {
  blind: [(stat) => statDeck(Math.random, stat), BlindRanking], higherlower: [statDeck, HigherLower],
  bingo: [dealBingo, CricketBingo], stathunt: [dealHunt, StatHunt],
};

export default function StatGamesTab({ mode, active }) {
  const [deal, Game] = GAMES[mode];
  function start(round, stat) {
    try { return { round, initial: deal(stat) }; }
    catch (error) { return { round, error: error.message }; }
  }
  const [state, setState] = useState(() => start(0));
  const restart = (stat) => setState(start(state.round + 1, stat));
  if (state.error) return <div className="error-banner" role="alert">{state.error}<button className="text-button" onClick={() => restart()}>Try again</button></div>;
  return (
    <section className={`sg sg-${mode}`}>
      <Game key={state.round} initial={state.initial} active={active} onNewRound={restart} />
      <footer className="sg-footer">
        <span>IPL records through {through} / Cricsheet (ODC-BY)</span>
        {mode !== "blind" && <button className="btn btn-secondary" onClick={() => restart()}><RotateCcw size={15} />New round</button>}
      </footer>
    </section>
  );
}
