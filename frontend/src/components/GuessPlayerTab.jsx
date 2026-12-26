import { useEffect, useMemo, useRef, useState } from "react";
import { getGuessPlayers, getGuessPuzzle, submitGuess } from "../api.js";
import { currentStreak, findPlayers, formatCountdown, GUESS_STORAGE_KEY, initials, loadGuessRecord, msUntilNextPuzzle, puzzleDay, recordGuess, shareText } from "../lib/guessPlayer.js";
import { pageLink } from "../lib/siteLinks.js";
import "./GuessPlayer.css";

function readRecord() {
  try { return loadGuessRecord(window.localStorage); } catch { return loadGuessRecord({ getItem: () => null }); }
}

const ARROWS = { up: "↑", down: "↓" };
const STATE_WORDS = { hit: "match", near: "close", miss: "miss" };

const EXAMPLE = {
  name: "Example guess", country: "England", correct: false,
  tiles: [
    { clue: "country", label: "Country", value: "England", state: "hit" },
    { clue: "role", label: "Role", value: "All-rounder", state: "near" },
    { clue: "bats", label: "Bats", value: "Right", state: "hit" },
    { clue: "bowls", label: "Bowls", value: "Right-arm fast-medium", state: "near", note: "Both pace" },
    { clue: "age", label: "Age", value: 24, state: "miss", arrow: "up" },
    { clue: "clubs", label: "Clubs", value: ["Surrey", "Rajasthan Royals"], shared: ["Rajasthan Royals"], state: "near" },
  ],
};

function Portrait({ name, photo, className }) {
  const [broken, setBroken] = useState(false);
  return (
    <span className={className}>
      {photo && !broken ? <img src={photo} alt="" loading="lazy" onError={() => setBroken(true)} /> : <span className="gtp-initials">{initials(name)}</span>}
    </span>
  );
}

function TileValue({ tile }) {
  if (tile.clue === "clubs") {
    if (!tile.value?.length) return <span className="value">None</span>;
    return <span className="value">{tile.value.map((club) => <span key={club} className={tile.shared?.includes(club) ? "shared" : undefined}>{club}</span>)}</span>;
  }
  if (tile.clue === "age") return <span className="value">{tile.value}{tile.arrow ? ` ${ARROWS[tile.arrow]}` : ""}</span>;
  return <span className="value">{tile.value}</span>;
}

function Attempt({ guess, animate = true, example = false }) {
  return (
    <li className={`gtp-attempt ${guess.correct ? "solved" : ""} ${animate ? "flip" : ""}`}>
      <p className="gtp-guessed">
        {!example && <Portrait className="gtp-mug" name={guess.name} photo={guess.photo} />}
        <span className="gtp-who-is"><span>{guess.name}</span><span className="gtp-from">{guess.country}</span></span>
      </p>
      <ul className="gtp-tiles">
        {guess.tiles.map((tile) => (
          <li key={tile.clue} className={`gtp-tile ${tile.state}`} data-clue={tile.clue}>
            <span className="label">{tile.label}</span>
            <TileValue tile={tile} />
            {tile.note && <span className="note">{tile.note}</span>}
            <span className="gtp-vh">, {STATE_WORDS[tile.state]}</span>
          </li>
        ))}
      </ul>
    </li>
  );
}

function PlayerFinder({ players, exclude, placeholder, busy, onPick }) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const matches = useMemo(() => findPlayers(players, query, exclude), [players, query, exclude]);
  const showList = open && query.trim() !== "";

  function pick(player) {
    if (busy) return;
    setQuery("");
    setOpen(false);
    onPick(player);
  }

  function onKeyDown(event) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((index) => (matches.length ? (index + step + matches.length) % matches.length : 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (showList && matches[active]) pick(matches[active]);
    } else if (event.key === "Escape") {
      setOpen(false);
    }
  }

  return (
    <div className="gtp-add">
      <label className="gtp-vh" htmlFor="gtp-find">Guess a player</label>
      <input id="gtp-find" className="gtp-find" type="search" placeholder={placeholder} autoComplete="off" spellCheck={false}
        role="combobox" aria-expanded={showList} aria-controls="gtp-found" aria-autocomplete="list" aria-busy={busy}
        aria-activedescendant={showList && matches[active] ? `gtp-found-${active}` : undefined}
        value={query} onChange={(event) => { setQuery(event.target.value); setActive(0); setOpen(true); }}
        onKeyDown={onKeyDown} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} />
      {showList && (
        <ul className="gtp-found" id="gtp-found" role="listbox" aria-label="Players">
          {matches.length ? matches.map((player, index) => (
            <li key={player.id} id={`gtp-found-${index}`} role="option" aria-selected={index === active}
              onMouseDown={(event) => { event.preventDefault(); pick(player); }} onMouseEnter={() => setActive(index)}>
              <b>{player.name}</b><span className="gtp-dim">{player.country} · born {player.born}</span>
            </li>
          )) : <li className="none">No player by that name</li>}
        </ul>
      )}
    </div>
  );
}

export default function GuessPlayerTab() {
  const [puzzle, setPuzzle] = useState(null);
  const [players, setPlayers] = useState(null);
  const [record, setRecord] = useState(readRecord);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [copied, setCopied] = useState(false);
  const [party, setParty] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const howRef = useRef(null);

  useEffect(() => {
    let current = true;
    setError(null);
    Promise.all([getGuessPuzzle(), getGuessPlayers()])
      .then(([next, list]) => {
        if (!current) return;
        setPuzzle(next);
        setPlayers(list);
      })
      .catch((failure) => { if (current) setError(failure.message); });
    return () => { current = false; };
  }, [loadAttempt]);

  // Saved after every change; another tab playing the same game updates this one rather than racing it.
  useEffect(() => {
    try { window.localStorage.setItem(GUESS_STORAGE_KEY, JSON.stringify(record)); } catch { /* progress just won't persist */ }
  }, [record]);
  useEffect(() => {
    const sync = (event) => { if (event.key === GUESS_STORAGE_KEY) setRecord(readRecord()); };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  const game = puzzle ? record.games[puzzle.day] : null;
  const guesses = useMemo(() => game?.guesses || [], [game]);
  const guessedIds = useMemo(() => guesses.map((guess) => guess.id), [guesses]);
  const finished = Boolean(game?.finished);
  const inProgress = guesses.length > 0 && !finished;
  const today = puzzleDay(now);
  const newPlayerReady = Boolean(puzzle) && today > puzzle.day;
  const maxGuesses = puzzle?.max_guesses || 8;

  // At midnight India time the next player loads by itself (retrying for a few minutes in case this clock runs ahead
  // of the server's). A game still being played is left alone so it can be finished.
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
    if (!finished) return undefined;
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, [finished]);

  async function guessPlayer(player) {
    if (!puzzle || busy || finished) return;
    if (guessedIds.includes(player.id)) {
      setError("You've already tried that player.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const day = puzzle.day;
      const result = await submitGuess({ day, guesses: [...guessedIds, player.id] });
      setRecord((previous) => recordGuess(previous, day, result));
      if (result.correct) setParty(true);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  function playToday() {
    setError(null);
    setParty(false);
    getGuessPuzzle().then(setPuzzle).catch((failure) => setError(failure.message));
  }

  async function share() {
    const text = shareText(puzzle.number, game, maxGuesses, pageLink(window.location, "guess"));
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
  const streak = currentStreak(record, today);
  const most = Math.max(1, ...Object.values(record.distribution));

  return (
    <div className={`gtp ${party ? "party" : ""}`}>
      <div className="gtp-wrap">
        <header className="gtp-head">
          <p className="gtp-eyebrow"><span>Games</span></p>
          <h2 className="gtp-title">Guess the player</h2>
          <button type="button" className="gtp-how-link" onClick={() => howRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}>How to play</button>
        </header>

        <section className="gtp-stage gtp-marquee" aria-label="Today's puzzle">
          <div className="gtp-plate"><span className="gtp-tag">Puzzle</span><span className="gtp-num">{puzzle?.number ?? "–"}</span></div>
          <div className="gtp-used">
            <span className="gtp-tag">Guesses</span>
            <ol className="gtp-bulbs" aria-label={`${guesses.length} of ${maxGuesses} guesses used`}>
              {Array.from({ length: maxGuesses }, (_, index) => {
                const guess = guesses[index];
                return <li key={index} className={`gtp-bulb ${guess ? (guess.correct ? "win" : "red") : ""}`} style={{ "--n": index }} />;
              })}
            </ol>
          </div>
        </section>

        {!puzzle || !players ? (
          !error && <div className="gtp-loading" role="status" aria-label="Loading today's puzzle" />
        ) : !finished && newPlayerReady ? (
          <section className="gtp-stage gtp-done">
            <p className="gtp-verdict">Today's new player is ready</p>
            <div className="gtp-after">
              <button type="button" className="gtp-pill lit" onClick={playToday}>Play today's player</button>
            </div>
          </section>
        ) : !finished && (
          <PlayerFinder players={players} exclude={guessedIds} busy={busy} onPick={guessPlayer}
            placeholder={`Guess ${guesses.length + 1} of ${maxGuesses}`} />
        )}
        {error && <p className="gtp-error" role="alert">
          {error} {!puzzle && <button type="button" className="gtp-how-link" onClick={() => setLoadAttempt((value) => value + 1)}>Try again</button>}
        </p>}

        {finished && (
          <section className={`gtp-stage gtp-done ${game.won ? "won" : "lost"}`} aria-live="polite">
            {answer && (
              <div className="gtp-reveal">
                <Portrait className="gtp-face" name={answer.name} photo={answer.photo} />
                <div className="gtp-who">
                  <p className="gtp-verdict">{game.won ? `Got him in ${guesses.length}` : "Out of guesses. It was"}</p>
                  <p className="gtp-name">{answer.name}</p>
                  <p className="gtp-dim">{[answer.country, answer.role, answer.age != null ? `${answer.age} years old` : null].filter(Boolean).join(" · ")}</p>
                </div>
              </div>
            )}
            <div className="gtp-after">
              <button type="button" className="gtp-pill" onClick={share}>{copied ? "Copied" : "Share"}</button>
              {newPlayerReady
                ? <button type="button" className="gtp-pill lit" onClick={playToday}>Play today's player</button>
                : <p className="gtp-dim">Next player in <strong>{formatCountdown(msUntilNextPuzzle(now))}</strong></p>}
            </div>
          </section>
        )}

        <ol className="gtp-tries" aria-label="Your guesses">
          {[...guesses].reverse().map((guess) => <Attempt key={guess.id} guess={guess} />)}
        </ol>

        <section className="gtp-stage gtp-mine" aria-labelledby="gtp-record-head">
          <h2 id="gtp-record-head">Your record</h2>
          <p className="gtp-kept">Kept in this browser, on this device.</p>
          <dl className="gtp-record">
            <div><dt>Played</dt><dd>{record.played}</dd></div>
            <div><dt>Won</dt><dd>{record.played ? `${Math.round((record.won / record.played) * 100)}%` : "–"}</dd></div>
            <div><dt>Streak</dt><dd>{streak}</dd></div>
            <div><dt>Best streak</dt><dd>{record.best}</dd></div>
          </dl>
          <h3 className="gtp-spread-head">Guesses to win</h3>
          <ol className="gtp-spread">
            {Array.from({ length: maxGuesses }, (_, index) => index + 1).map((count) => {
              const value = record.distribution[count] || 0;
              const isToday = game?.won && guesses.length === count;
              return (
                <li key={count} className={isToday ? "today" : value ? "some" : ""}>
                  <span className="n">{count}</span>
                  <span className="bar"><span className="fill" style={{ "--w": value / most }} />{value}</span>
                </li>
              );
            })}
          </ol>
        </section>

        <section className="gtp-how" ref={howRef} aria-labelledby="gtp-how-head">
          <h2 id="gtp-how-head">How to play</h2>
          <ol className="gtp-tries gtp-example" aria-label="An example guess"><Attempt guess={EXAMPLE} animate={false} example /></ol>
          <ul className="gtp-key">
            <li><span className="gtp-swatch hit" aria-hidden="true" />Same country and batting hand.</li>
            <li><span className="gtp-swatch near" aria-hidden="true" />Close: he's a specialist rather than an all-rounder, bowls pace but not right-arm fast-medium, and plays for Rajasthan Royals but not Surrey.</li>
            <li><span className="gtp-swatch" aria-hidden="true" />Off: he's older than 24, as the arrow shows.</li>
          </ul>
          <div className="gtp-faq">
            <div>
              <h3>How do you play Guess the player?</h3>
              <p>Type a men's international cricketer's name and pick him from the list. Each guess shows six clues about him: country, role, batting hand, bowling, age and clubs, each marked against the day's player. Use them to narrow it down. You have {maxGuesses} guesses.</p>
            </div>
            <div>
              <h3>What do the colours mean?</h3>
              <p>Green is a match. Amber is close: a role that shares a skill (an all-rounder beside a batter or a bowler, a wicketkeeper beside a batter), the same kind of bowling (both pace or both spin, whichever arm), or at least one club in common, with the clubs you share lit green and the rest struck out. An unlit tile is a miss. Age is green only for the same age; otherwise the arrow points to the day's player: ↑ means he's older than your guess, ↓ younger.</p>
            </div>
            <div>
              <h3>Who can the answer be?</h3>
              <p>A current men's international from one of the twelve Test nations: Afghanistan, Australia, Bangladesh, England, India, Ireland, New Zealand, Pakistan, South Africa, Sri Lanka, West Indies and Zimbabwe. He has played at least 25 internationals since 2018 and one in the past year or so. You can guess any of more than a thousand men who have played for those nations since 2018, and each one shows his clues.</p>
            </div>
            <div>
              <h3>When is there a new player?</h3>
              <p>Every day at midnight India time (IST). Everyone gets the same player on the same date.</p>
            </div>
            <div>
              <h3>How do streaks work?</h3>
              <p>Your streak counts the days in a row you've found the player. Miss a day, or run out of guesses, and it goes back to nought. Your record stays in this browser, so it won't follow you to another phone or computer.</p>
            </div>
            <div>
              <h3>Where do the clues come from?</h3>
              <p>Cricsheet's records of every men's Test, ODI and T20 international since 2018 (Wikipedia's for Afghanistan, whose matches Cricsheet holds back), and ESPNcricinfo's player profiles for batting hand, bowling style and age. Role comes from how often a player bats and bowls for his side: a bowler bowls a fair share of the overs, a batter averages over 22 and an all-rounder does both. Bowling shows only for players who bowl, so a batter who sends down the odd over shows as not bowling. Clubs are the last four club sides he has played for.</p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
