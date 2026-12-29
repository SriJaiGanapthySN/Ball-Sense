import { useState } from "react";
import { ArrowDown, ArrowRight, ArrowUp, Check, Lock, Plus, RotateCcw } from "lucide-react";
import { int, ROLE_LABEL } from "../lib/dreamFormat.js";
import { findPlayers } from "../lib/guessPlayer.js";
import { bingoLines, dealBingo, dealHunt, playBingo, players, rankingResult, statDeck, STATS, through } from "../lib/statGames.js";
import { Avatar } from "./DreamPrimitives.jsx";
import "./StatGames.css";

function Heading({ title, progress, children }) {
  return (
    <header className="sg-heading">
      <div><h2>{title}</h2><p>{children}</p></div>
      <strong className="sg-progress" role="status">{progress}</strong>
    </header>
  );
}

function Player({ player, label, value }) {
  return (
    <article className="sg-player" aria-live="polite">
      <span className="kicker">{label}</span>
      <Avatar key={player.id} player={player} size={104} />
      <h3>{player.name}</h3>
      <span>{player.country} / {ROLE_LABEL[player.role]}</span>
      <small>IPL {player.first}{player.last !== player.first && ` - ${player.last}`}</small>
      {value !== undefined && <strong className="sg-value">{value === null ? "?" : int(value)}</strong>}
    </article>
  );
}

function BlindRanking({ initial: { stat, deck } }) {
  const [places, setPlaces] = useState(() => Array(10).fill(null));
  const count = places.filter(Boolean).length;
  if (count === places.length) {
    const { rows, score } = rankingResult(places, stat);
    return (
      <>
        <Heading title={`IPL ${STATS[stat].toLowerCase()} revealed`} progress={`${score} / 100`}>
          {rows.filter((row) => row.points === 10).length} exact ranks. Earn 10 points for an exact rank and 5 for one place away.
        </Heading>
        <table className="sg-results">
          <thead><tr><th>Rank</th><th>Player</th><th>{STATS[stat]}</th><th>Your rank</th><th>Pts</th></tr></thead>
          <tbody>{rows.map(({ player, rank, picked, points }) => (
            <tr key={player.id} className={picked === rank ? "sg-hit" : ""}>
              <td>{rank}</td><th scope="row">{player.name}</th><td>{int(player[stat])}</td><td>{picked}</td><td>{points}</td>
            </tr>
          ))}</tbody>
        </table>
      </>
    );
  }
  const player = deck[count];
  return (
    <>
      <Heading title={`Rank by IPL ${STATS[stat].toLowerCase()}`} progress={`${count} / 10 locked`}>
        No. 1 is highest. Choose an empty spot for each player. All ten numbers stay hidden until the last pick.
      </Heading>
      <div className="sg-board">
        <Player player={player} label={`Player ${count + 1} of 10`} />
        <div className="sg-ranks" role="group" aria-label="Choose a rank">
          {places.map((picked, i) => (
            <button key={i} type="button" disabled={!!picked}
              aria-label={`Rank ${i + 1}: ${picked ? picked.name : "open"}`}
              onClick={() => setPlaces(places.map((p, slot) => slot === i ? player : p))}>
              <strong>{i + 1}</strong><span>{picked?.name || "Place here"}</span>
              {picked ? <Lock size={14} /> : <Plus size={17} />}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

function HigherLower({ initial: { stat, deck } }) {
  const [index, setIndex] = useState(0);
  const [call, setCall] = useState(null);
  const left = deck[index], right = deck[index + 1];
  const revealed = call !== null;
  const correct = call === (right[stat] > left[stat]);
  const finished = revealed && (!correct || index === deck.length - 2);
  return (
    <>
      <Heading title={`IPL ${STATS[stat].toLowerCase()}`} progress={`Streak: ${index + Number(correct)}`}>
        Is {right.name}'s number higher or lower than {left.name}'s? A miss ends the streak.
      </Heading>
      <div className="sg-duel">
        <Player player={left} label="Benchmark" value={left[stat]} />
        <span className="sg-vs">vs</span>
        <Player player={right} label="Challenger" value={revealed ? right[stat] : null} />
      </div>
      {revealed ? (
        <div className="sg-actions">
          <strong role="status" className={correct ? "sg-hit" : "sg-miss"}>
            {correct ? (finished ? "Perfect streak!" : "Correct!") : "Streak over."} {right.name}: {int(right[stat])} vs {int(left[stat])}.
          </strong>
          {!finished && <button className="btn" onClick={() => { setIndex(index + 1); setCall(null); }}>Next pair <ArrowRight size={16} /></button>}
        </div>
      ) : (
        <div className="sg-actions">
          <button className="btn" onClick={() => setCall(true)}><ArrowUp size={17} />Higher</button>
          <button className="btn btn-secondary" onClick={() => setCall(false)}><ArrowDown size={17} />Lower</button>
        </div>
      )}
    </>
  );
}

function CricketBingo({ initial }) {
  const [card, setCard] = useState(initial);
  const { tiles, player, lives, message } = card;
  const lines = bingoLines(tiles);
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
            <strong>{lives} {lives === 1 ? "life" : "lives"}</strong>
            <strong>{lines.length} {lines.length === 1 ? "line" : "lines"}</strong>
          </div>
          <p className="sg-note" role="status">{message || "Complete a row, column or diagonal. Keep playing for the full card."}</p>
        </div>
        <div className="sg-grid" role="group" aria-label="Bingo card">
          {tiles.map((tile, i) => (
            <button type="button" key={tile.label} title={tile.name || tile.label}
              disabled={!player || !!tile.player} className={lines.some((line) => line.includes(i)) ? "sg-line" : ""}
              onClick={() => setCard(playBingo(card, i))}>
              {tile.player ? <Check size={15} /> : <small>{tile.name ? "Club" : "Stat"}</small>}
              <strong>{tile.label}</strong>
              {tile.player && <span>{tile.player.name}</span>}
            </button>
          ))}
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
      <div className="sg-clues">
        <div><span className="kicker">Played for</span><strong>{club.name}</strong></div>
        <div><span className="kicker">IPL milestone</span><strong>{target.label}</strong></div>
      </div>
      {attempt ? (
        <div className="sg-answer">
          <strong role="status" className={attempt.correct ? "sg-hit" : "sg-miss"}>
            {!attempt.player ? "Skipped." : `${attempt.correct ? "Correct!" : "Not a match."} ${attempt.player.name}: ${int(attempt.player[target.stat])} / ${club.fits(attempt.player) ? "played" : "did not play"} for ${club.label}.`}
          </strong>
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
  blind: [statDeck, BlindRanking], higherlower: [statDeck, HigherLower],
  bingo: [dealBingo, CricketBingo], stathunt: [dealHunt, StatHunt],
};

export default function StatGamesTab({ mode }) {
  const [deal, Game] = GAMES[mode];
  function start(round) {
    try { return { round, initial: deal() }; }
    catch (error) { return { round, error: error.message }; }
  }
  const [state, setState] = useState(() => start(0));
  const restart = () => setState(start(state.round + 1));
  if (state.error) return <div className="error-banner" role="alert">{state.error}<button className="text-button" onClick={restart}>Try again</button></div>;
  return (
    <section className="sg">
      <Game key={state.round} initial={state.initial} />
      <footer className="sg-footer">
        <span>IPL records through {through} / Cricsheet (ODC-BY)</span>
        <button className="btn btn-secondary" onClick={restart}><RotateCcw size={15} />New round</button>
      </footer>
    </section>
  );
}
