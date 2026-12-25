import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Check, Clock, Copy, HelpCircle, Loader2, X } from "lucide-react";
import PlayerSearchSelect from "./PlayerSearchSelect.jsx";
import { flagUrl } from "./countryFlags.js";
import { getGuessPuzzle, submitGuess } from "../api.js";
import { deductions, formatCountdown, GUESS_STORAGE_KEY, loadGuessRecord, msUntilNextPuzzle, puzzleDay, recordGuess, shareText } from "../lib/guessPlayer.js";
import { pageLink } from "../lib/siteLinks.js";

function readRecord() {
  try { return loadGuessRecord(window.localStorage); } catch { return loadGuessRecord({ getItem: () => null }); }
}

const NUMBER_TILES = [["age", "Age"], ["debut", "Debut"], ["matches", "Matches"], ["runs", "Runs"], ["wickets", "Wkts"]];

function range([low, high], format = (value) => value.toLocaleString()) {
  if (low == null && high == null) return "?";
  if (low != null && high != null) return low === high ? format(low) : `${format(low)} to ${format(high)}`;
  return low != null ? `${format(low)}+` : `under ${format(high + 1)}`;
}

function Over({ guesses, max, won }) {
  return (
    <ol className="over" aria-label={`${guesses.length} of ${max} guesses used`}>
      {Array.from({ length: max }, (_, index) => {
        const guess = guesses[index];
        const state = !guess ? "fresh" : guess.correct ? "hit" : "miss";
        return <li key={index} className={`ball ${state} ${won && guess?.correct ? "winner" : ""}`}><span>{index + 1}</span></li>;
      })}
    </ol>
  );
}

function FeedbackTiles({ feedback }) {
  if (!feedback) return <span className="tile-row muted">No career data for this player</span>;
  return (
    <span className="tile-row">
      <span className={`tile ${feedback.country.match ? "match" : "miss"}`} title="Country">
        {flagUrl(feedback.country.value, 40) && <img src={flagUrl(feedback.country.value, 40)} alt="" />}{feedback.country.value}
      </span>
      <span className={`tile ${feedback.role.match ? "match" : "miss"}`} title="Role">{feedback.role.value}</span>
      {NUMBER_TILES.filter(([key]) => feedback[key]).map(([key, label]) => {
        const { value, direction } = feedback[key];
        if (value == null) return null;
        const Icon = direction === "higher" ? ArrowUp : direction === "lower" ? ArrowDown : Check;
        return (
          <span key={key} className={`tile number ${direction === "same" ? "match" : direction}`} title={direction === "same" ? `${label}: exact` : `${label}: the answer is ${direction}`}>
            <small>{label}</small>{key === "debut" ? value : value?.toLocaleString()}<Icon size={13} />
          </span>
        );
      })}
    </span>
  );
}

export default function GuessPlayerTab() {
  const [puzzle, setPuzzle] = useState(null);
  const [record, setRecord] = useState(readRecord);
  const [guess, setGuess] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    getGuessPuzzle().then(setPuzzle).catch((failure) => setError(failure.message));
  }, []);

  const game = puzzle ? record.games[puzzle.day] : null;
  const guesses = game?.guesses || [];
  const known = useMemo(() => deductions(guesses), [guesses]);
  const inProgress = guesses.length > 0 && !game?.finished;
  const newPlayerReady = Boolean(puzzle) && puzzleDay(now) > puzzle.day;

  // At midnight India time the next player starts and loads by itself (retrying for a few minutes in case this clock
  // runs ahead of the server's). A game still being played is left alone so it can be finished; one finished after
  // midnight keeps its result on screen and offers "Play today's player" instead.
  useEffect(() => {
    if (!puzzle || inProgress || puzzleDay() > puzzle.day) return undefined;
    let timer;
    let retries = 10;
    const retry = () => { if (retries-- > 0) timer = window.setTimeout(load, 30000); };
    const load = () => getGuessPuzzle().then((next) => (next.day !== puzzle.day ? setPuzzle(next) : retry())).catch(retry);
    timer = window.setTimeout(load, msUntilNextPuzzle() + 1000);
    return () => window.clearTimeout(timer);
  }, [puzzle, inProgress]);

  useEffect(() => {
    if (!game?.finished) return undefined;
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, [game?.finished]);

  async function handleGuess(event) {
    event.preventDefault();
    if (!guess || busy || game?.finished) return;
    if (guesses.some((previous) => (previous.key || previous.name) === guess)) {
      setError("You've already tried that player.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await submitGuess({ day: puzzle.day, guess, attempt: guesses.length + 1 });
      const next = recordGuess(record, puzzle.day, guess, result);
      setRecord(next);
      try { window.localStorage.setItem(GUESS_STORAGE_KEY, JSON.stringify(next)); } catch { /* progress just won't persist */ }
      setGuess("");
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  function playToday() {
    setError(null);
    getGuessPuzzle().then(setPuzzle).catch((failure) => setError(failure.message));
  }

  async function share() {
    const text = shareText(puzzle.number, game, puzzle.max_guesses, pageLink(window.location, "guess"));
    // Phones get the share sheet (WhatsApp and friends); elsewhere the result is copied.
    if (navigator.share && window.matchMedia?.("(pointer: coarse)").matches) {
      try { await navigator.share({ text }); return; } catch (failure) { if (failure?.name === "AbortError") return; }
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch { /* clipboard blocked */ }
  }

  const answer = game?.answer;
  const countryFlag = flagUrl(answer?.country || known.country || "", 80);

  return (
    <div className={`guess-page ${game?.finished && game.won ? "celebrate" : ""}`}>
      <header className="guess-hero">
        <div>
          <span className="kicker">Daily game / No. {puzzle?.number ?? "--"}</span>
          <h2><em>Guess</em> the player</h2>
          <p>One current international a day, no clues. Every miss is scored against the mystery player and tells you which way to look.</p>
        </div>
        {puzzle && <Over guesses={guesses} max={puzzle.max_guesses} won={game?.won} />}
      </header>

      <div className="guess-layout">
        <div className="guess-main">
          <section className={`mystery-card ${answer ? "revealed" : ""} ${game?.finished ? (game.won ? "won" : "lost") : ""}`} aria-label="Mystery player">
            <div className="mystery-portrait">
              {answer?.image_url ? <img src={answer.image_url} alt={answer.player} /> : <span className="silhouette" aria-hidden="true">?</span>}
              {countryFlag && <img className="mystery-flag" src={countryFlag} alt="" />}
            </div>
            <div className="mystery-body">
              <span className="kicker">{answer ? (game.won ? `Out! Got it in ${guesses.length}` : "Not out. The answer was") : "Scouting report"}</span>
              <h3>{answer ? answer.player : guesses.length ? "Closing in" : "Unknown player"}</h3>
              <dl className="scouting">
                <div className={answer || known.country ? "known" : ""}><dt>Country</dt><dd>{answer?.country || known.country || (known.notCountries.length ? `Not ${known.notCountries.join(", ")}` : "?")}</dd></div>
                <div className={answer || known.role ? "known" : ""}><dt>Role</dt><dd>{answer?.role || known.role || (known.notRoles.length ? `Not ${known.notRoles.join(" or ")}` : "?")}</dd></div>
                <div><dt>Age</dt><dd>{answer ? (answer.age ?? "?") : range(known.age, String)}</dd></div>
                <div><dt>Debut</dt><dd>{answer ? answer.debut : range(known.debut, String)}</dd></div>
                <div><dt>Matches</dt><dd>{answer ? answer.matches : range(known.matches)}</dd></div>
                <div><dt>Runs</dt><dd>{answer ? answer.runs.toLocaleString() : range(known.runs)}</dd></div>
                <div><dt>Wickets</dt><dd>{answer ? answer.wickets : range(known.wickets)}</dd></div>
              </dl>
              {game?.finished && (
                <div className="mystery-actions">
                  <button className="pill-button primary" onClick={share}>{copied ? <Check size={15} /> : <Copy size={15} />}{copied ? "Copied" : "Share result"}</button>
                  {newPlayerReady
                    ? <button className="pill-button" onClick={playToday}><Clock size={15} />Play today's player</button>
                    : <span className="next-puzzle"><Clock size={15} />Next player in <strong>{formatCountdown(msUntilNextPuzzle(now))}</strong></span>}
                </div>
              )}
            </div>
            {game?.won && <span className="confetti" aria-hidden="true">{Array.from({ length: 14 }, (_, index) => <i key={index} style={{ "--i": index }} />)}</span>}
          </section>

          {!game?.finished && puzzle && (
            <form className="guess-form" onSubmit={handleGuess}>
              <PlayerSearchSelect label={`Your guess / ${puzzle.max_guesses - guesses.length} left`} value={guess} onChange={setGuess} activeOnly />
              <button className="pill-button primary" type="submit" disabled={!guess || busy}>{busy ? <Loader2 size={15} className="spin" /> : null}Bowl it</button>
            </form>
          )}
          {!puzzle && !error && <div className="skeleton-block" role="status" aria-label="Loading puzzle" />}
          {error && <div className="error-banner" role="alert">{error}</div>}

          {guesses.length > 0 && (
            <section className="guess-history" aria-label="Your guesses">
              <div className="guess-history-head"><span>Guess</span><span>Country / Role / Age / Debut / Matches / Runs / Wickets</span></div>
              <ol>
                {guesses.map((entry, index) => (
                  <li key={entry.name} className={entry.correct ? "hit" : "miss"} style={{ "--delay": `${index * 30}ms` }}>
                    <span className="guess-who">
                      <em>{index + 1}</em>
                      {entry.image ? <img src={entry.image} alt="" /> : <span className="guess-avatar">{entry.correct ? <Check size={14} /> : <X size={14} />}</span>}
                      <strong>{entry.name.replace(/\s*\([^)]*\)$/, "")}</strong>
                    </span>
                    {entry.correct ? <span className="tile-row"><span className="tile match wide"><Check size={14} />That's the one</span></span> : <FeedbackTiles feedback={entry.feedback} />}
                  </li>
                ))}
              </ol>
              <p className="tile-legend"><span className="tile match">Match</span><span className="tile miss">No match</span><span className="tile number higher">Answer is higher<ArrowUp size={12} /></span><span className="tile number lower">Answer is lower<ArrowDown size={12} /></span></p>
            </section>
          )}
        </div>

        <aside className="guess-aside">
          <section className="record-card" aria-label="Your record">
            <h3>Your record</h3>
            <dl>
              <div><dt>Played</dt><dd>{record.played}</dd></div>
              <div><dt>Win %</dt><dd>{record.played ? Math.round((record.won / record.played) * 100) : 0}</dd></div>
              <div><dt>Streak</dt><dd>{record.streak}</dd></div>
              <div><dt>Best</dt><dd>{record.best}</dd></div>
            </dl>
            <div className="distribution" aria-label="Guess distribution">
              {Array.from({ length: puzzle?.max_guesses || 8 }, (_, index) => index + 1).map((count) => {
                const value = record.distribution[count] || 0;
                const max = Math.max(1, ...Object.values(record.distribution));
                return <div key={count} className={game?.won && guesses.length === count ? "today" : ""}><span>{count}</span><i style={{ width: `${Math.max(8, (value / max) * 100)}%` }}>{value}</i></div>;
              })}
            </div>
          </section>
          <section className="how-card">
            <h3><HelpCircle size={16} />How it works</h3>
            <ul>
              <li>Every answer is a current international, so only active players are suggested. Eight balls, one over.</li>
              <li>Each miss scores your player against the mystery one: green matches, arrows point to the answer.</li>
              <li>A new player at 12:00 am India time (IST), the same for everyone. Figures cover ODIs and T20Is, 2003 to 2024.</li>
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
