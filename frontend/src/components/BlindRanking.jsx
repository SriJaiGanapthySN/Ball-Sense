import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, EyeOff, Lock, Plus, RotateCcw, Shuffle, Trophy, X } from "lucide-react";
import { ROLE_LABEL } from "../lib/dreamFormat.js";
import { clubs, lockRank, RANK_COUNT, rankingResult, STATS } from "../lib/statGames.js";
import { Avatar, TeamChip } from "./DreamPrimitives.jsx";
import { ScoreBurst, StatBar, StatNumber } from "./StatMotion.jsx";
import "./BlindRanking.css";

const IPL = { id: "ipl" };

function PlayerCard({ player, number }) {
  return (
    <article className="br-card" aria-live="polite" aria-atomic="true">
      <span className="br-card-label" key={number}>Player {number} / {RANK_COUNT}</span>
      <div className="br-portrait" key={player.id}>
        <Avatar player={player} size={134} eager />
      </div>
      <div className="br-identity">
        <h3 title={player.full}>{player.name}</h3>
        <span>{player.country} / {ROLE_LABEL[player.role]}</span>
        <small>IPL {player.first}{player.last !== player.first && ` - ${player.last}`}</small>
      </div>
      <div className="br-clubs" aria-label="IPL franchises">
        {clubs.filter((club) => club.fits(player)).map((club) => (
          <TeamChip key={club.id} model={IPL} teamKey={club.id} code={club.label} name={club.name} size={21} />
        ))}
      </div>
      <span className="br-hidden"><EyeOff size={14} /> Stat hidden <b aria-hidden="true">?</b></span>
    </article>
  );
}

function RoundResults({ places, stat, onReplay, onChoose }) {
  const [order, setOrder] = useState("Actual order");
  const heading = useRef(null);
  const body = useRef(null);
  const previous = useRef(null);
  const { rows, score, maxScore } = rankingResult(places, stat);
  const ordered = order === "Your order" ? rows.slice().sort((a, b) => a.picked - b.picked) : rows;
  const exact = rows.filter((row) => row.points === 10).length;
  const close = rows.filter((row) => row.points === 5).length;

  useEffect(() => { heading.current.focus(); }, []);

  function reorder(label) {
    if (order === label) return;
    previous.current = new Map(Array.from(body.current.rows, (row) => [row, row.getBoundingClientRect().top]));
    setOrder(label);
  }

  useLayoutEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reduced.matches || !body.current.animate) return;
    const layout = Array.from(body.current.rows, (row) => ({ row, box: row.getBoundingClientRect() }));
    // On the first reveal reconstruct the guessed order, including rows with wrapped names.
    let top = layout[0].box.top;
    const moves = [];
    for (const { row, box } of layout.sort((a, b) => a.row.dataset.picked - b.row.dataset.picked)) {
      const distance = (previous.current?.get(row) ?? top) - box.top;
      top += box.height;
      if (Math.abs(distance) < 1) continue;
      moves.push(row.animate([
        { transform: `translateY(${distance}px)`, backgroundColor: "#193626" },
        { transform: "translateY(0)", backgroundColor: "transparent" },
      ], { duration: 690, delay: previous.current ? 0 : 620, easing: "cubic-bezier(.22,.8,.22,1)", fill: "backwards" }));
    }
    const stop = () => moves.forEach((move) => move.cancel());
    reduced.addEventListener("change", stop);
    return () => { stop(); reduced.removeEventListener("change", stop); };
  }, [order]);

  return (
    <>
      <div className="br-recap">
        <div className="br-gauge" aria-label={`${score} out of ${maxScore}`} role="img">
          <svg viewBox="0 0 108 108" aria-hidden="true">
            <circle cx="54" cy="54" r="48" />
            <circle cx="54" cy="54" r="48" pathLength="100" strokeDasharray="100" strokeDashoffset={100 - 100 * score / maxScore} />
          </svg>
          <strong><StatNumber value={score} duration={1350} /></strong><small>/ {maxScore}</small>
          {score > 0 && <ScoreBurst />}
        </div>
        <div>
          <span className="kicker"><Trophy size={15} /> {score === maxScore ? "Perfect order" : "Round complete"}</span>
          <h2 ref={heading} tabIndex={-1}>IPL {STATS[stat].toLowerCase()} revealed</h2>
          <p><b>Exact:</b> {exact} &times; 10 pts &middot; <b>One away:</b> {close} &times; 5 pts</p>
        </div>
        <div className="br-replay">
          <button className="btn" onClick={onReplay}><RotateCcw size={16} />Play again</button>
          <button className="text-button" onClick={onChoose}>Choose a stat</button>
        </div>
      </div>
      <div className="br-order segmented-control" role="group" aria-label="Sort results">
        {["Actual order", "Your order"].map((label) => (
          <button key={label} aria-pressed={order === label} className={order === label ? "selected" : ""}
            onClick={() => reorder(label)}>{label}</button>
        ))}
      </div>
      <table className="sg-results" aria-label={`IPL ${STATS[stat]} ranking`}>
        <thead><tr><th>Rank</th><th>Player</th><th>{STATS[stat]}</th><th>Your rank</th><th>Pts</th></tr></thead>
        <tbody ref={body}>{ordered.map(({ player, rank, picked, points }) => (
          <tr key={player.id} data-rank={rank} data-picked={picked} style={{ "--step": picked - 1 }}>
            <td>#{rank}</td>
            <th scope="row">
              <span className="br-result-player">{player.name}</span>
              <StatBar value={player[stat]} maximum={rows[0].player[stat]} />
            </th>
            <td><StatNumber value={player[stat]} delay={(picked - 1) * 42} /></td>
            <td>#{picked}</td>
            <td><span className="br-points" data-points={points}>{points ? `+${points}` : "0"}</span></td>
          </tr>
        ))}</tbody>
      </table>
    </>
  );
}

export default function BlindRanking({ initial: { stat, deck }, active, onNewRound }) {
  const [places, setPlaces] = useState(() => Array(RANK_COUNT).fill(null));
  const picker = useRef(null);
  const board = useRef(null);
  const count = places.filter(Boolean).length;
  const finished = count === RANK_COUNT;
  const last = deck[count - 1];
  const place = useCallback((slot) => setPlaces((current) => lockRank(current, deck, slot)), [deck]);

  useLayoutEffect(() => {
    if (!last || finished || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ball = board.current.querySelector(".br-ball");
    const card = board.current.querySelector(".br-card").getBoundingClientRect();
    const rank = board.current.querySelector(".br-latest strong").getBoundingClientRect();
    ball.style.setProperty("--dx", `${card.left + card.width / 2 - rank.left - rank.width / 2}px`);
    ball.style.setProperty("--dy", `${card.bottom - 30 - rank.top - rank.height / 2}px`);
  }, [last, finished]);

  useEffect(() => {
    if (!active || finished) return;
    function onKey(event) {
      if (event.repeat || event.defaultPrevented || event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;
      const rank = Number(event.key);
      if (!Number.isInteger(rank) || rank < 1 || rank > RANK_COUNT) return;
      if (event.target.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(event.target.tagName) || document.querySelector("dialog[open]")) return;
      event.preventDefault();
      place(rank - 1);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, finished, place]);

  function start(category) {
    picker.current.close();
    onNewRound(category);
    window.scrollTo({ top: 0, left: 0 });
  }

  return (
    <>
      {finished ? (
        <RoundResults places={places} stat={stat} onReplay={() => start(stat)} onChoose={() => picker.current.showModal()} />
      ) : (
        <>
          <header className="br-header">
            <h2>Rank by IPL <em>{STATS[stat].toLowerCase()}</em></h2>
            <p>Highest at #1. Each pick locks. Stats are revealed after all {RANK_COUNT} picks.</p>
            <button className="br-new" onClick={() => picker.current.showModal()} aria-haspopup="dialog" title="Choose a stat or get a surprise">
              <Shuffle size={16} />New round
            </button>
          </header>
          <div className="br-board" ref={board}>
            <PlayerCard player={deck[count]} number={count + 1} />
            <div className="br-choices">
              <div className="br-track">
                <strong>{count} / {RANK_COUNT} locked</strong>
                <div role="progressbar" aria-label="Ranks locked" aria-valuemin={0} aria-valuemax={RANK_COUNT} aria-valuenow={count}>
                  {places.map((_, i) => <i key={i} data-filled={i < count} />)}
                </div>
              </div>
              <div className="sg-ranks" role="group" aria-label="Choose a rank">
                {places.map((picked, i) => (
                  <button key={i} type="button" disabled={!!picked} className={picked && picked === last ? "br-latest" : ""}
                    aria-label={`Rank ${i + 1}: ${picked ? picked.name : "open"}`} aria-keyshortcuts={String(i + 1)} onClick={() => place(i)}>
                    <strong>{i + 1}{picked && picked === last && <i className="br-ball" aria-hidden="true" />}</strong>
                    {picked ? (
                      <><Avatar player={picked} size={30} /><span>{picked.name}</span><Lock size={14} /></>
                    ) : (
                      <><span>{i === 0 ? "Highest" : i === RANK_COUNT - 1 ? "Lowest" : "Place here"}</span><Plus size={17} /></>
                    )}
                  </button>
                ))}
              </div>
              <div className="br-feedback" role="status">
                {last ? <span key={last.id}><Check size={15} />{last.name} locked at #{places.indexOf(last) + 1}</span> : "Pick an open rank to begin."}
                <small>Press <kbd>1</kbd> - <kbd>{RANK_COUNT}</kbd> to rank</small>
              </div>
            </div>
          </div>
        </>
      )}
      <dialog className="br-picker" ref={picker} aria-labelledby="br-pick-title"
        onKeyDown={(event) => { if (event.key === "Escape") event.currentTarget.close(); }}
        onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
        <div>
          <button className="square-button" aria-label="Close stat picker" onClick={() => picker.current.close()}><X size={16} /></button>
          <span className="kicker">New round</span>
          <h2 id="br-pick-title">What will you rank?</h2>
          {count > 0 && !finished && <p>Starting a new round clears your {count} locked {count === 1 ? "pick" : "picks"}.</p>}
          <button className="btn" onClick={() => start()}><Shuffle size={16} />Surprise me</button>
          <div className="br-stats">
            {Object.entries(STATS).map(([key, label]) => (
              <button key={key} onClick={() => start(key)}>{label}</button>
            ))}
          </div>
        </div>
      </dialog>
    </>
  );
}
