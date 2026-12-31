import { useEffect, useState } from "react";
import { Brain, RotateCcw, Trophy, Undo2, UserRound } from "lucide-react";
import { getAkinatorPlayers } from "../api.js";
import { closeMatches, nextQuestion } from "../lib/akinator.js";
import GameShare from "./GameShare.jsx";
import "./Akinator.css";

function PlayerStats({ id }) {
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    import("../../../data/akinatorStats.json").then(({ default: stats }) => {
      setRows(Object.entries(stats[id] ?? {}));
    }).catch(() => setFailed(true));
  }, [id]);
  if (failed) return <p role="alert">Couldn't load player stats.</p>;
  if (!rows) return <p role="status">Loading stats...</p>;
  if (!rows.length) return <p>No match stats in the archive for this player.</p>;
  return <div>
    <table className="ak-stats">
      <caption>Recorded matches</caption>
      <thead><tr><th>Format</th><th>Matches</th><th>Runs</th><th>Wickets</th></tr></thead>
      <tbody>{rows.map(([format, line], index) => <tr key={format} style={{ animationDelay: `${index * 65}ms` }}>
        <th scope="row">{format}</th><td>{line.matches}</td><td>{line.runs.toLocaleString()}</td><td>{line.wickets}</td>
      </tr>)}</tbody>
    </table>
    <small>Cricsheet (ODC-BY) · Archive totals may not cover the full career.</small>
  </div>;
}

export default function AkinatorTab() {
  const [history, setHistory] = useState([]);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    getAkinatorPlayers().then((players) => {
      if (active) setHistory([{ players }]);
    }).catch((failure) => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, [retry]);
  if (error) return <div role="alert">{error} <button className="btn" onClick={() => { setError(""); setRetry(retry + 1); }}>Retry</button></div>;
  if (!history.length) return <p role="status">Loading players...</p>;
  const { players, won, retrying } = history.at(-1);
  const question = !won && nextQuestion(players, history.map((step) => step.text));
  const guess = players[0];
  function answer(value) {
    if (question) {
      const remaining = value == null ? players : players.filter((player) => question.matches.has(player) === value);
      setHistory([...history, { text: question.text, answer: value, players: remaining, retrying }]);
    } else if (!value && players.length === 1 && !retrying) {
      setHistory([...history, { players: closeMatches(history[0].players, history), retrying: true }]);
    } else {
      setHistory([...history, { players: value ? [guess] : players.slice(1), won: value, retrying }]);
    }
  }
  return <section className="ak-game">
    <span className="game-label">{won ? <Trophy /> : <Brain />} {won ? 'Player found' : 'Test nations · IPL · BBL · SA20'}</span>
    <div className="ak-track" aria-hidden="true"><span style={{ width: `${100 * (1 - players.length / history[0].players.length)}%` }} /></div>
    <div aria-live="polite">
      <div key={history.length} className={`ak-stage${won ? ' ak-won' : ''}`}>
        {question || !guess ? <div className="ak-ball" aria-hidden="true" /> : <div className="ak-portrait" aria-hidden="true">
          <UserRound size={54} />
          {guess.photo && <img src={guess.photo} alt="" onLoad={(event) => event.currentTarget.classList.add('loaded')} onError={(event) => { event.currentTarget.hidden = true; }} />}
        </div>}
        <p>{won ? `Guessed in ${history.length - 1} answers` : history.length === 1 ? 'Think of a cricketer.' : `${history.length - 1} question${history.length === 2 ? '' : 's'} answered`}</p>
        <h2>{won ? guess.name : question ? question.text : guess ? `Is it ${guess.name}?` : 'No match left. I missed this one.'}</h2>
        {won && <p>{guess.country} · {guess.role} · {guess.bats}-hand bat</p>}
      </div>
    </div>
    {won && <PlayerStats key={guess.id} id={guess.id} />}
    {!won && guess && <div className="segmented-control">
      <button onClick={() => answer(true)}>Yes</button><button onClick={() => answer(false)}>No</button>
      {question && <button onClick={() => answer(null)}>Unsure</button>}
    </div>}
    {history.length > 1 && <div>
      <button className="text-button" onClick={() => setHistory(history.slice(0, -1))}><Undo2 size={16} /> Undo</button>
      <button className="text-button" onClick={() => setHistory(history.slice(0, 1))}><RotateCcw size={16} /> Play again</button>
    </div>}
    <GameShare game="akinator" result={won ? "found" : !guess ? "stumped" : undefined}
      text={won || !guess ? `Ballsense Cricket Akinator: ${won ? "It guessed my player" : "I fooled it"} after ${history.length - 1} answers.\nCan you stump it?` : undefined} />
  </section>;
}