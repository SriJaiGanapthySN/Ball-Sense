import { useCallback, useEffect, useRef, useState } from "react";
import { Check, EyeOff, Lock, Plus, RotateCcw, Shuffle, Trophy, X } from "lucide-react";
import { int, ROLE_LABEL } from "../lib/dreamFormat.js";
import { clubs, lockRank, RANK_COUNT, rankingResult, STATS } from "../lib/statGames.js";
import { Avatar, TeamChip } from "./DreamPrimitives.jsx";
import "./BlindRanking.css";

const IPL = { id: "ipl" };

function PlayerCard({ player, number }) {
  return (
    <article className="br-card" aria-live="polite" aria-atomic="true">
      <span className="br-card-label">Player {number} / {RANK_COUNT}</span>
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
      <span className="br-hidden"><EyeOff size={14} /> Stat hidden</span>
    </article>
  );
}

function RoundResults({ places, stat, onReplay, onChoose }) {
  const [order, setOrder] = useState("Actual order");
  const heading = useRef(null);
  const { rows, score } = rankingResult(places, stat);
  const ordered = order === "Your order" ? rows.slice().sort((a, b) => a.picked - b.picked) : rows;
  const exact = rows.filter((row) => row.points === 10).length;
  const close = rows.filter((row) => row.points === 5).length;

  useEffect(() => { heading.current.focus(); }, []);

  return (
    <>
      <div className="br-recap">
        <div className="br-gauge" aria-label={`${score} out of 100`} role="img">
          <svg viewBox="0 0 108 108" aria-hidden="true">
            <circle cx="54" cy="54" r="48" />
            <circle cx="54" cy="54" r="48" pathLength="100" strokeDasharray="100" strokeDashoffset={100 - score} />
          </svg>
          <strong>{score}</strong><small>/ 100</small>
        </div>
        <div>
          <span className="kicker"><Trophy size={15} /> {score === 100 ? "Perfect order" : "Round complete"}</span>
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
            onClick={() => setOrder(label)}>{label}</button>
        ))}
      </div>
      <table className="sg-results" aria-label={`IPL ${STATS[stat]} ranking`}>
        <thead><tr><th>Rank</th><th>Player</th><th>{STATS[stat]}</th><th>Your rank</th><th>Pts</th></tr></thead>
        <tbody key={order}>{ordered.map(({ player, rank, picked, points }, i) => (
          <tr key={player.id} style={{ "--step": i }}>
            <td>#{rank}</td>
            <th scope="row"><span className="br-result-player"><Avatar player={player} size={28} />{player.name}</span></th>
            <td>{int(player[stat])}</td>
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
  const count = places.filter(Boolean).length;
  const finished = count === RANK_COUNT;
  const last = deck[count - 1];
  const place = useCallback((slot) => setPlaces((current) => lockRank(current, deck, slot)), [deck]);

  useEffect(() => {
    if (!active || finished) return;
    function onKey(event) {
      if (event.repeat || event.defaultPrevented || event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;
      if (!/^[0-9]$/.test(event.key) || event.target.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(event.target.tagName) || document.querySelector("dialog[open]")) return;
      event.preventDefault();
      place((Number(event.key) || RANK_COUNT) - 1);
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
            <p>Highest at #1. Each pick locks. All ten stats are revealed at the end.</p>
            <button className="br-new" onClick={() => picker.current.showModal()} aria-haspopup="dialog" title="Choose a stat or get a surprise">
              <Shuffle size={16} />New round
            </button>
          </header>
          <div className="br-board">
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
                    aria-label={`Rank ${i + 1}: ${picked ? picked.name : "open"}`} aria-keyshortcuts={String((i + 1) % 10)} onClick={() => place(i)}>
                    <strong>{i + 1}</strong>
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
                <small><kbd>1</kbd> - <kbd>9</kbd> or <kbd>0</kbd> for #10</small>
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
