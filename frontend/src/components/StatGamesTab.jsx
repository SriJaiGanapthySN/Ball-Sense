import { useEffect, useState } from "react";
import { ArrowDown, ArrowRight, ArrowUp, Check, Heart, Link2, Play, RotateCcw, Share2, Trophy, Users, X } from "lucide-react";
import useGameRoom from "../hooks/useGameRoom.js";
import { int, ROLE_LABEL } from "../lib/dreamFormat.js";
import { findPlayers } from "../lib/guessPlayer.js";
import { inviteCode, readRoomSession } from "../lib/handMultiplayer.js";
import { bingoPreview, pageLink } from "../lib/siteLinks.js";
import { bingoLines, bingoRound, bingoShare, bingoTile, dealHunt, playBingo, playerById, players, statDeck, STATS, through } from "../lib/statGames.js";
import { Avatar } from "./DreamPrimitives.jsx";
import StatRanking from "./StatRanking.jsx";
import FindTheGap from "./FindTheGap.jsx";
import { dealOver } from "../lib/findTheGap.js";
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

function BingoShare({ seed, board, lines, room }) {
  const { url, text } = bingoShare(window.location, { seed, board, lines, room });
  const subject = room ? "invite" : board ? "score" : "card";
  const [notice, setNotice] = useState("");
  const [manual, setManual] = useState("");
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 2500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  async function share(linkOnly) {
    setManual("");
    setNotice("");
    if (!linkOnly && navigator.share) {
      try {
        await navigator.share({ text });
        return;
      } catch (error) {
        if (error.name === "AbortError") return;
        // If the share sheet is blocked, the clipboard can still be available.
      }
    }
    const value = linkOnly ? url : text;
    try {
      await navigator.clipboard.writeText(value);
      setNotice(linkOnly ? "Link copied" : "Message and link copied");
    } catch {
      setManual(value);
    }
  }

  return (
    <div className="sg-share">
      <button type="button" className="btn" onClick={() => share(false)}><Share2 size={16} />Share {subject}</button>
      <button type="button" className="btn btn-secondary" onClick={() => share(true)}>
        <Link2 size={16} />Copy {subject} link
      </button>
      {notice && <small role="status">{notice}</small>}
      {manual && <label role="alert">Clipboard unavailable. Select and copy below.
        <textarea readOnly rows={manual === url ? 2 : 8} value={manual} onFocus={(event) => event.target.select()} />
      </label>}
    </div>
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
        {initial.target !== null && <strong>Score to {initial.target === 16 ? "match" : "beat"}: {initial.target}/16. </strong>}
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
          <BingoShare key={`share-${last?.player.id}`} seed={initial.seed} board={last && tiles.map((tile) => !!tile.player)} lines={lines} />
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

const BINGO_ROOM_KEY = "ballsense-bingo-room-v1";

function Rivals({ room }) {
  return (
    <ul className="sg-rivals" aria-label="Rivals">
      {Object.entries(room.players).filter(([seat]) => seat !== room.seat).map(([seat, rival]) => (
        <li key={seat} data-done={Boolean(rival.done)}>
          <span className="sg-mini" aria-hidden="true">{(rival.board || []).map((on, i) => <i key={i} data-on={on} />)}</span>
          <span>
            <strong>{rival.name}</strong>
            <small>{rival.filled ?? 0} / 16 / {rival.lives ?? 0} {rival.lives === 1 ? "life" : "lives"}{!rival.connected && " / offline"}</small>
          </span>
        </li>
      ))}
    </ul>
  );
}

function BingoOnline() {
  const { room, session, connection, error, busy, send, leave, create, join, reconnect } = useGameRoom("bingo");
  const [name, setName] = useState("");
  const [code, setCode] = useState(() => inviteCode(window.location.search));
  const [pending, setPending] = useState(null);
  useEffect(() => setPending(null), [error]);

  if (!session) {
    return (
      <>
        <Heading title="Bingo race" progress="2-4 players">
          Everyone gets the same card and the same players, in the same order. Each one fits at least one of your open tiles. First to complete a line wins.
        </Heading>
        <div className="sg-room-entry">
          <label>Your name
            <input value={name} maxLength={24} autoComplete="nickname" onChange={(event) => setName(event.target.value)} />
          </label>
          <button className="btn" disabled={busy || !name.trim()} onClick={() => create({ name })}><Users size={16} />Create room</button>
          <label>Room code
            <input value={code} maxLength={6} placeholder="ABC234" autoCapitalize="characters"
              onChange={(event) => setCode(event.target.value.toUpperCase())}
              onKeyDown={(event) => { if (event.key === "Enter" && name.trim() && code.length === 6) join(code, { name }); }} />
          </label>
          <button className="btn btn-secondary" disabled={busy || !name.trim() || code.length !== 6} onClick={() => join(code, { name })}>Join room</button>
        </div>
        {error && <p className="sg-miss" role="alert">{error}</p>}
      </>
    );
  }

  if (!room) {
    return (
      <div className="sg-room-entry" role="status">
        <p>{error || (connection === "reconnecting" ? "Reconnecting to the room..." : "Connecting to the room...")}</p>
        {connection === "offline" && <button className="btn" onClick={reconnect}>Reconnect</button>}
        <button className="text-button" onClick={leave}>Leave room</button>
      </div>
    );
  }

  const names = (seats) => seats.map((seat) => room.players[seat]?.name).filter(Boolean).join(" & ");

  if (room.phase !== "race") {
    const finished = room.phase === "finished";
    const won = room.winners.includes(room.seat);
    const ready = Object.keys(room.players).length >= 2 && Object.values(room.players).every((player) => player.connected);
    const title = !finished ? "Waiting room" : won ? (room.winners.length > 1 ? "Shared win!" : "You win!")
      : room.winners.length ? `${names(room.winners)} ${room.winners.length > 1 ? "win" : "wins"}` : "Race over";
    return (
      <>
        <Heading title={title} progress={`Room ${room.code}`}>
          {finished ? "A line wins outright. If nobody makes one, the fullest card wins." : "Share the code or link. The host starts when 2-4 players are connected."}
        </Heading>
        <div className="sg-room" data-won={won}>
          {won && <ScoreBurst />}
          <ul className="sg-room-players">
            {Object.entries(room.players).map(([seat, player]) => (
              <li key={seat} data-connected={player.connected} data-winner={room.winners.includes(seat)}>
                <i aria-hidden="true" />
                <strong>{player.name}</strong>
                {seat === room.host && <small>Host</small>}
                {seat === room.seat && <small>You</small>}
                {finished && player.filled !== undefined && <b>{player.lines ? `${player.lines} ${player.lines === 1 ? "line" : "lines"}` : `${player.filled} / 16`}</b>}
              </li>
            ))}
          </ul>
          <div className="sg-room-actions">
            {finished && room.card && <BingoShare board={room.card.tiles} lines={room.card.lines} />}
            <BingoShare room={room.code} />
            {room.seat === room.host
              ? <button className="btn" disabled={!ready} onClick={() => send("START")}><Play size={16} />{finished ? "Rematch" : "Start race"}</button>
              : <span>Waiting for the host to start.</span>}
            <button className="text-button" onClick={leave}>Leave room</button>
          </div>
        </div>
        {error && <p className="sg-miss" role="alert">{error}</p>}
      </>
    );
  }

  const { card } = room;
  const tiles = room.tiles.map(bingoTile);
  const current = card.current && playerById(card.current);
  const last = card.last && { clue: tiles[card.last.tile], player: playerById(card.last.pid) };
  return (
    <>
      <Heading title={current ? "Race to a line" : "Card finished"} progress={`${card.tiles.filter(Boolean).length} / 16 filled`}>
        Same card and players for everyone. First line wins. Three misses and you are out. Rivals only see how full your card is.
      </Heading>
      <div className="sg-board sg-bingo">
        <div className="sg-side">
          {current ? <Player player={current} label="Find my tile" /> : <p className="sg-note">Waiting for the others to finish.</p>}
          <div className="sg-counter" role="status">
            <strong className="sg-lives">
              {[1, 2, 3].map((n) => <Heart key={n} size={16} fill="currentColor" data-lost={n > card.lives} aria-hidden="true" />)}
              {card.lives} {card.lives === 1 ? "life" : "lives"}
            </strong>
            <strong>{card.lines.length} {card.lines.length === 1 ? "line" : "lines"}</strong>
          </div>
          <p className="sg-note" role="status" key={card.last?.pid}>
            {!last ? "Tap the tile this player fits." : card.last.hit ? `${last.player.name} claimed ${last.clue.label}.` : `Miss! ${last.player.name} does not fit ${last.clue.label}.`}
          </p>
          <Rivals room={room} />
          <button className="text-button" onClick={leave}>Leave race</button>
        </div>
        <div className="sg-grid" role="group" aria-label="Bingo card">
          {tiles.map((tile, i) => {
            const owner = card.tiles[i] && playerById(card.tiles[i]);
            return (
              <button type="button" key={tile.label} title={tile.name || tile.label} disabled={!current || Boolean(owner) || pending === card.current}
                className={card.lines.some((line) => line.includes(i)) ? "sg-line" : ""}
                onClick={() => { if (send("PLACE", { tile: i, pid: card.current })) setPending(card.current); }}>
                {owner ? <Check size={15} /> : <small>{tile.name ? "Club" : "Stat"}</small>}
                <strong>{tile.label}</strong>
                {owner && <span>{owner.name}</span>}
                {card.last?.tile === i && !card.last.hit && <X className="sg-wrong" key={card.last.pid} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      </div>
      {error && <p className="sg-miss" role="alert">{error}</p>}
    </>
  );
}

function hasBingoRoom() {
  const preview = bingoPreview(window.location.pathname);
  if (preview !== undefined) return preview === "race";
  try { return Boolean(inviteCode(window.location.search) || readRoomSession(window.sessionStorage, BINGO_ROOM_KEY)); } catch { return false; }
}

const GAMES = {
  blind: [(stat) => statDeck(Math.random, stat), StatRanking], higherlower: [statDeck, HigherLower],
  bingo: [bingoRound, CricketBingo], stathunt: [dealHunt, StatHunt], gap: [() => dealOver(), FindTheGap],
};

export default function StatGamesTab({ mode, active }) {
  const [deal, Game] = GAMES[mode];
  function start(round, option) {
    try { return { round, initial: deal(option) }; }
    catch (error) { return { round, error: error.message }; }
  }
  const [state, setState] = useState(() => start(0, mode === "bingo" ? window.location : undefined));
  const [online, setOnline] = useState(() => mode === "bingo" && hasBingoRoom());
  function restart(stat) {
    if (mode === "bingo") window.history.replaceState(window.history.state, "", pageLink(window.location, "bingo"));
    setState(start(state.round + 1, stat));
  }
  if (state.error) return <div className="error-banner" role="alert">{state.error}<button className="text-button" onClick={() => restart()}>Try again</button></div>;
  return (
    <section className={`sg sg-${mode}`}>
      {mode === "bingo" && (
        <div className="segmented-control sg-modes" role="group" aria-label="Bingo mode">
          {[["Solo", false], ["Online race", true]].map(([label, value]) => (
            <button key={label} aria-pressed={online === value} className={online === value ? "selected" : ""} onClick={() => setOnline(value)}>{label}</button>
          ))}
        </div>
      )}
      {online ? <BingoOnline /> : <Game key={state.round} initial={state.initial} active={active} onNewRound={restart} />}
      <footer className="sg-footer">
        <span>IPL records through {through} / Cricsheet (ODC-BY)</span>
        {!["blind", "gap"].includes(mode) && !online && <button className="btn btn-secondary" onClick={() => restart()}><RotateCcw size={15} />New round</button>}
      </footer>
    </section>
  );
}
