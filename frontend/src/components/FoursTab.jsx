import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, HelpCircle, Shuffle } from "lucide-react";
import { getFoursPuzzle, submitFoursGuess } from "../api.js";
import { emptyFoursRecord, FOURS_STORAGE_KEY, foursShareText, guessKey, loadFoursRecord, recordFoursResult, shuffleArray, splitPlayerName } from "../lib/fours.js";
import { pageLink } from "../lib/siteLinks.js";
import GameShare from "./GameShare.jsx";
import "./Fours.css";

const levels = {
  easy: "Team and role clues plus one stats milestone.",
  classic: "A mix of franchises, roles, stats and playing styles.",
  hard: "One finals connection and one stats milestone on every board.",
  expert: "Finals, stats and subtle traits. No club or country-role groups.",
};
const levelKey = `${FOURS_STORAGE_KEY}-level`;

const BUST_LETTERS = ["B", "U", "S", "T"];

export default function FoursTab() {
  const [challenge, setChallenge] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.has("round") ? { round: Number(params.get("round")), level: params.get("level") } : null;
  });
  const [difficulty, setDifficulty] = useState(() => {
    try {
      const saved = localStorage.getItem(levelKey);
      if (Object.hasOwn(levels, saved)) return saved;
      return localStorage.getItem(FOURS_STORAGE_KEY) ? "classic" : "hard";
    } catch { return "hard"; }
  });
  function choose(level) {
    if (challenge) window.history.replaceState(window.history.state, "", pageLink(window.location, "fours"));
    setChallenge(null);
    setDifficulty(level);
  }
  const resume = () => choose(difficulty);
  if (challenge && (!Number.isSafeInteger(challenge.round) || challenge.round < 1 || !Object.hasOwn(levels, challenge.level))) {
    return <div className="error-banner" role="alert">Invalid Fours challenge. <button className="text-button" onClick={resume}>Open my puzzles</button></div>;
  }
  return <FoursRound key={challenge ? "challenge" : difficulty} difficulty={challenge?.level ?? difficulty} setDifficulty={choose}
    sharedRound={challenge?.round} onResume={resume} />;
}

function FoursRound({ difficulty, setDifficulty, sharedRound, onResume }) {
  const storageKey = difficulty === "classic" ? FOURS_STORAGE_KEY : `${FOURS_STORAGE_KEY}-${difficulty}`;
  const [puzzle, setPuzzle] = useState(null);
  const [record, setRecord] = useState(() => sharedRound ? emptyFoursRecord(sharedRound) : loadFoursRecord({ getItem: () => localStorage.getItem(storageKey) }));
  const [order, setOrder] = useState([]);
  const [selected, setSelected] = useState([]);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null);
  const [error, setError] = useState(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const howRef = useRef(null);

  useEffect(() => {
    let current = true;
    setError(null);
    getFoursPuzzle(record.round, difficulty)
      .then((data) => {
        if (!current) return;
        if (data.number !== record.round || data.difficulty !== difficulty) throw new Error("The Fours server needs an update. Please retry later.");
        setPuzzle(data);
        setOrder(data.players);
      })
      .catch((err) => { if (current) setError(err.message); });
    return () => { current = false; };
  }, [loadAttempt, record.round, difficulty]);

  useEffect(() => {
    if (sharedRound) return;
    try {
      localStorage.setItem(levelKey, difficulty);
      localStorage.setItem(storageKey, JSON.stringify(record));
    } catch { /* ignore */ }
  }, [record, storageKey, difficulty, sharedRound]);

  const saved = puzzle ? record.games[puzzle.number] : null;
  const savedGroups = saved?.finished && saved.allGroups ? saved.allGroups : saved?.solvedGroups;
  const sameBoard = savedGroups?.every((group) =>
    group.players.every((player) => puzzle.players.some(({ id }) => id === player.id)));
  const game = saved?.finished || sameBoard ? saved : null;
  const solvedGroups = useMemo(() => game?.solvedGroups || [], [game]);
  const misses = game?.misses || 0;
  const finished = Boolean(game?.finished);

  function nextPuzzle() {
    setPuzzle(null);
    setSelected([]);
    setToast(null);
    setRecord((prev) => ({ ...prev, round: prev.round + 1 }));
  }

  const solvedIds = useMemo(
    () => new Set(solvedGroups.flatMap((group) => group.players.map((pl) => pl.id))),
    [solvedGroups],
  );
  const remainingPlayers = useMemo(
    () => order.filter((pl) => !solvedIds.has(pl.id)),
    [order, solvedIds],
  );

  function toggle(id) {
    if (busy || finished) return;
    setToast(null);
    setSelected((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : prev.length < 4 ? [...prev, id] : prev));
  }

  async function handleSubmit() {
    if (!puzzle || selected.length !== 4 || busy || finished) return;
    const key = guessKey(selected);
    const guesses = game?.guesses || [];
    if (guesses.includes(key)) {
      setToast("Already attempted");
      return;
    }
    setBusy(true);
    setError(null);
    setToast(null);
    try {
      const res = await submitFoursGuess({
        number: puzzle.number,
        difficulty,
        guess: selected,
        solved: [...solvedIds],
        misses,
      });
      const playerTier = {};
      if (res.groups) {
        for (const grp of res.groups) {
          for (const pl of grp.players) playerTier[pl.id] = grp.tier;
        }
      }
      const nextHistory = [...(game?.history || []), selected.map((id) => (res.correct ? res.group.tier : (playerTier[id] ?? 0)))];
      const nextGuesses = [...guesses, key];

      if (res.correct) {
        const nextSolved = [...solvedGroups, res.group];
        setRecord((prev) =>
          recordFoursResult(prev, puzzle.number, {
            solvedGroups: nextSolved,
            misses,
            history: nextHistory,
            won: res.finished,
            allGroups: res.groups || null,
            guesses: nextGuesses,
          }),
        );
        setSelected([]);
      } else {
        if (res.one_away && !res.finished) setToast("One away!");
        setRecord((prev) =>
          recordFoursResult(prev, puzzle.number, {
            solvedGroups,
            misses: res.misses,
            history: nextHistory,
            won: false,
            allGroups: res.groups || null,
            guesses: nextGuesses,
          }),
        );
        if (res.finished) setSelected([]);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const displayedGroups = sameBoard ? savedGroups : [];
  const settings = { round: record.round, level: difficulty };

  return (
    <div className="fours">
      <div className="fours-wrap">
        <div className="fours-head">
          <h2 className="fours-title">
            Fours <span>#{puzzle?.number ?? "--"}</span>
          </h2>
          <button
            type="button"
            className="fours-how-btn"
            onClick={() => howRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}
          >
            <HelpCircle size={15} />How to play
          </button>
        </div>
        <div className="fours-levels" role="group" aria-label="Difficulty">
          {Object.keys(levels).map((level) => <button type="button" key={level} disabled={busy}
            aria-pressed={level === difficulty} onClick={() => setDifficulty(level)}>
            {level[0].toUpperCase() + level.slice(1)}
          </button>)}
        </div>
        <p className="fours-subtitle">{levels[difficulty]}</p>
        {sharedRound && <p className="fours-subtitle">Shared puzzle. Your saved round and streak are unchanged.</p>}

        {toast && <div className="fours-toast" role="status">{toast}</div>}
        {error && <div className="error-banner" role="alert">
          {error} {!puzzle && <button type="button" className="text-button" onClick={() => setLoadAttempt((value) => value + 1)}>Try again</button>}
        </div>}

        {finished && !sameBoard && <p className="fours-subtitle">This puzzle has changed. Your result still counts.</p>}
        {displayedGroups.length > 0 && (
          <div className="fours-solved">
            {displayedGroups.map((group) => (
              <div key={group.id} className={`fours-group tier-${group.tier}`}>
                <div className="fours-group-title">{group.title}</div>
                <div className="fours-group-players">{group.players.map((player) => group.values
                  ? `${player.name} (${group.values[player.id].toLocaleString()})` : player.name).join(", ")}</div>
              </div>
            ))}
          </div>
        )}

        {!puzzle && !error && <div className="skeleton-block" role="status" aria-label="Loading Fours" />}

        {puzzle && !finished && (
          <>
            <div className="fours-grid" role="group" aria-label="Cricket players">
              {remainingPlayers.map((player) => {
                const { first, last } = splitPlayerName(player.name);
                const isSelected = selected.includes(player.id);
                return (
                  <button
                    key={player.id}
                    type="button"
                    className={`fours-card ${isSelected ? "selected" : ""}`}
                    aria-pressed={isSelected}
                    onClick={() => toggle(player.id)}
                  >
                    {first && <span className="first">{first}</span>}
                    <span className="last">{last}</span>
                  </button>
                );
              })}
            </div>

            <div className="fours-bust" aria-label={`${misses} of 4 misses`}>
              <div className="fours-bust-boxes">
                {BUST_LETTERS.map((letter, idx) => (
                  <span key={letter} className={`fours-bust-box ${idx < misses ? "lit" : ""}`}>{letter}</span>
                ))}
              </div>
              <span className="fours-bust-caption">Four misses spell BUST</span>
            </div>

            <div className="fours-actions">
              <button type="button" className="fours-btn" onClick={() => setOrder((prev) => shuffleArray(prev))}>
                <Shuffle size={15} />Shuffle
              </button>
              <button type="button" className="fours-btn" disabled={!selected.length} onClick={() => setSelected([])}>
                Deselect all
              </button>
              <button type="button" className="fours-btn submit" disabled={selected.length !== 4 || busy} onClick={handleSubmit}>
                {busy ? "Checking..." : "Submit"}
              </button>
            </div>
          </>
        )}

        {!finished && <GameShare game="fours" settings={settings} />}
        {finished && (
          <div className="fours-done">
            <strong role="status">{game.won ? "Solved!" : "BUST"}</strong>
            <GameShare game="fours" result={solvedGroups.length} settings={settings}
              text={`${foursShareText(puzzle.number, game, undefined, difficulty)}\n${solvedGroups.length}/4 groups, ${misses} ${misses === 1 ? "miss" : "misses"}. Can you solve it?`} />
            {!sharedRound && <button type="button" className="fours-btn submit" onClick={nextPuzzle}>Next puzzle <ArrowRight size={15} /></button>}
          </div>
        )}

        {sharedRound ? <button type="button" className="fours-btn" onClick={onResume}>Back to my puzzles</button> : <dl className="fours-record" aria-label="Your Fours record">
          <div><dt>Played</dt><dd>{record.played}</dd></div>
          <div><dt>Won</dt><dd>{record.played ? `${Math.round((record.won / record.played) * 100)}%` : "–"}</dd></div>
          <div><dt>Streak</dt><dd>{record.streak}</dd></div>
          <div><dt>Best</dt><dd>{record.best}</dd></div>
        </dl>}

        <section className="fours-guide" ref={howRef} aria-labelledby="fours-how-head">
          <h3 id="fours-how-head">How to play</h3>
          <ul className="fours-guide-list">
            <li><strong>Find four groups of four:</strong> Select 4 players who share a cricket connection and tap <strong>Submit</strong>.</li>
            <li><strong>Four misses spell BUST:</strong> After four misses the answers are revealed. Play as many rounds as you like.</li>
            <li><strong>One away:</strong> If 3 of your 4 selected players belong to the same group, you&apos;ll get a <em>&ldquo;One away!&rdquo;</em> hint.</li>
            <li><strong>Test-playing nations only:</strong> Players are shown by common name. Zimbabwe players appear only on Expert.</li>
            <li><strong>Finals:</strong> Think home World Cup winners, CSK runners-up or World Test Championship winners. Only players in the final XI count.</li>
            <li><strong>Levels:</strong> Your round, record and streak are saved separately for each difficulty.</li>
            <li><strong>Stats:</strong> Each board includes a runs, wickets or matches milestone. Figures come from the Cricsheet archive and may not cover a full career.</li>
          </ul>
          <div className="fours-tiers" aria-label="Group colour tiers">
            <span className="fours-tier tier-0">Straightforward</span>
            <span className="fours-tier tier-1">Medium</span>
            <span className="fours-tier tier-2">Tricky</span>
            <span className="fours-tier tier-3">Hardest</span>
          </div>
        </section>
      </div>
    </div>
  );
}
