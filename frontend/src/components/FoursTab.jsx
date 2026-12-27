import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, HelpCircle, Shuffle } from "lucide-react";
import { getFoursPuzzle, submitFoursGuess } from "../api.js";
import { formatCountdown, msUntilNextPuzzle } from "../lib/guessPlayer.js";
import { activeFoursStreak, FOURS_STORAGE_KEY, foursShareText, loadFoursRecord, recordFoursResult, shuffleArray, splitPlayerName } from "../lib/fours.js";
import { pageLink } from "../lib/siteLinks.js";
import "./Fours.css";

function readRecord() {
  try { return loadFoursRecord(window.localStorage); } catch { return loadFoursRecord({ getItem: () => null }); }
}

const BUST_LETTERS = ["B", "U", "S", "T"];

export default function FoursTab() {
  const [puzzle, setPuzzle] = useState(null);
  const [record, setRecord] = useState(readRecord);
  const [order, setOrder] = useState([]);
  const [selected, setSelected] = useState([]);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null);
  const [error, setError] = useState(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const howRef = useRef(null);

  useEffect(() => {
    let current = true;
    setError(null);
    getFoursPuzzle()
      .then((data) => {
        if (!current) return;
        setPuzzle(data);
        setOrder(data.players);
      })
      .catch((err) => { if (current) setError(err.message); });
    return () => { current = false; };
  }, [loadAttempt]);

  useEffect(() => {
    try { window.localStorage.setItem(FOURS_STORAGE_KEY, JSON.stringify(record)); } catch { /* ignore */ }
  }, [record]);

  const saved = puzzle ? record.games[puzzle.day] : null;
  const game = saved?.finished || saved?.solvedGroups?.every((group) =>
    group.players.every((player) => puzzle.players.some(({ id }) => id === player.id))) ? saved : null;
  const solvedGroups = useMemo(() => game?.solvedGroups || [], [game]);
  const misses = game?.misses || 0;
  const finished = Boolean(game?.finished);

  useEffect(() => {
    if (!finished) return undefined;
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, [finished]);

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
    setBusy(true);
    setError(null);
    setToast(null);
    try {
      const res = await submitFoursGuess({
        day: puzzle.day,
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

      if (res.correct) {
        const nextSolved = [...solvedGroups, res.group];
        setRecord((prev) =>
          recordFoursResult(prev, puzzle.day, {
            solvedGroups: nextSolved,
            misses,
            history: nextHistory,
            won: res.finished,
            allGroups: res.groups || null,
          }),
        );
        setSelected([]);
      } else {
        if (res.one_away && !res.finished) setToast("One away!");
        setRecord((prev) =>
          recordFoursResult(prev, puzzle.day, {
            solvedGroups,
            misses: res.misses,
            history: nextHistory,
            won: false,
            allGroups: res.groups || null,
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

  async function share() {
    const text = foursShareText(puzzle.number, game, pageLink(window.location, "fours"));
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch { /* ignore */ }
  }

  const displayedGroups = finished && game?.allGroups ? game.allGroups : solvedGroups;
  const streak = activeFoursStreak(record, now);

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
        <p className="fours-subtitle">Make four groups of four.</p>

        {toast && <div className="fours-toast" role="status">{toast}</div>}
        {error && <div className="error-banner" role="alert">
          {error} {!puzzle && <button type="button" className="text-button" onClick={() => setLoadAttempt((value) => value + 1)}>Try again</button>}
        </div>}

        {displayedGroups.length > 0 && (
          <div className="fours-solved">
            {displayedGroups.map((group) => (
              <div key={group.id} className={`fours-group tier-${group.tier}`}>
                <div className="fours-group-title">{group.title}</div>
                <div className="fours-group-players">{group.players.map((p) => p.name).join(", ")}</div>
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

        {finished && (
          <div className="fours-done">
            <div>
              <strong>{game.won ? "Solved!" : "BUST — better luck tomorrow."}</strong>
              <div className="fours-bust-caption">Next puzzle in {formatCountdown(msUntilNextPuzzle(now))}</div>
            </div>
            <button type="button" className="fours-btn" onClick={share}>
              {copied ? <Check size={15} /> : <Copy size={15} />}{copied ? "Copied" : "Share"}
            </button>
          </div>
        )}

        <dl className="fours-record" aria-label="Your Fours record">
          <div><dt>Played</dt><dd>{record.played}</dd></div>
          <div><dt>Won</dt><dd>{record.played ? `${Math.round((record.won / record.played) * 100)}%` : "–"}</dd></div>
          <div><dt>Streak</dt><dd>{streak}</dd></div>
          <div><dt>Best</dt><dd>{record.best}</dd></div>
        </dl>

        <section className="fours-guide" ref={howRef} aria-labelledby="fours-how-head">
          <h3 id="fours-how-head">How to play</h3>
          <ul className="fours-guide-list">
            <li><strong>Find four groups of four:</strong> Select 4 players who share a cricket connection and tap <strong>Submit</strong>.</li>
            <li><strong>Four misses spell BUST:</strong> Every wrong guess lights up a letter in <strong>B U S T</strong>. Four misses ends today&apos;s puzzle.</li>
            <li><strong>One away:</strong> If 3 of your 4 selected players belong to the same group, you&apos;ll get a <em>&ldquo;One away!&rdquo;</em> hint.</li>
            <li><strong>Test-playing nations only:</strong> Every player is a men&apos;s international from one of the 12 Test nations, shown by common name.</li>
            <li><strong>Examples of connections:</strong> Played for the same club/franchise (e.g. Mumbai Indians, Yorkshire), same country &amp; role (e.g. Zimbabwe all-rounders), same bowling style (e.g. Right-arm fast), or birth decade.</li>
            <li><strong>One puzzle a day:</strong> A new board arrives at midnight India time (IST). Only today&apos;s puzzle can be played.</li>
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
