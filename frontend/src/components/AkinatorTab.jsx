import { useEffect, useState } from "react";
import { Brain, RotateCcw, Undo2 } from "lucide-react";
import { getAkinatorPlayers } from "../api.js";
import { nextQuestion } from "../lib/akinator.js";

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
  const { players, won } = history.at(-1);
  const question = !won && nextQuestion(players, history.map((step) => step.text));
  const guess = players[0];
  function answer(value) {
    if (!question) setHistory([...history, { players: value ? [guess] : players.slice(1), won: value }]);
    else setHistory([...history, { text: question.text, players: value == null ? players : players.filter((player) => question.matches.has(player) === value) }]);
  }
  return <section className="card" style={{ maxWidth: 680, margin: 'auto', display: 'grid', gap: 20 }}>
    <span className="game-label"><Brain /> Test nations · IPL · BBL · SA20</span>
    <div aria-live="polite">
      <p>{history.length === 1 ? 'Think of a cricketer.' : `${history.length - 1} answers · ${players.length} remaining`}</p>
      {!question && guess?.photo && <img key={guess.photo} src={guess.photo} alt="" width="100" onError={(event) => { event.currentTarget.hidden = true; }} />}
      <h2>{won ? `Got it! ${guess.name}` : question ? question.text : guess ? `Is it ${guess.name}?` : 'No match left. I missed this one.'}</h2>
    </div>
    {!won && guess && <div className="segmented-control">
      <button onClick={() => answer(true)}>Yes</button><button onClick={() => answer(false)}>No</button>
      {question && <button onClick={() => answer(null)}>Unsure</button>}
    </div>}
    {history.length > 1 && <div>
      <button className="text-button" onClick={() => setHistory(history.slice(0, -1))}><Undo2 size={16} /> Undo</button>
      <button className="text-button" onClick={() => setHistory(history.slice(0, 1))}><RotateCcw size={16} /> Play again</button>
    </div>}
  </section>;
}