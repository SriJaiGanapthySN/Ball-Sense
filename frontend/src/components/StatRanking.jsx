import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, Eye, RotateCcw, Shuffle, Trophy, X } from "lucide-react";
import { ROLE_LABEL } from "../lib/dreamFormat.js";
import { clubs, placeRank, RANK_COUNT, rankingResult, STATS } from "../lib/statGames.js";
import { scoreSquares } from "../lib/gameShare.js";
import { Avatar, TeamChip } from "./DreamPrimitives.jsx";
import GameShare from "./GameShare.jsx";
import { ScoreBurst, StatBar, StatNumber } from "./StatMotion.jsx";
import "./StatRanking.css";

const IPL = { id: "ipl" };

function PlayerChip({ player, rank, selected, onSelect }) {
  return (
    <button type="button" className="br-chip" aria-pressed={selected} data-placed={rank >= 0} onClick={onSelect}
      aria-label={`${player.name}${rank >= 0 ? `, ranked ${rank + 1}` : ""}`}>
      <Avatar player={player} size={58} eager />
      <span className="br-chip-name" title={player.full}>{player.name}</span>
      <small>{player.country} / {ROLE_LABEL[player.role]}</small>
      <small>IPL {player.first}{player.last !== player.first && ` - ${player.last}`}</small>
      <span className="br-clubs" aria-hidden="true">
        {clubs.filter((club) => club.fits(player)).map((club) => (
          <TeamChip key={club.id} model={IPL} teamKey={club.id} code={club.label} name={club.name} size={17} />
        ))}
      </span>
      {rank >= 0 && <b className="br-chip-rank" aria-hidden="true">#{rank + 1}</b>}
    </button>
  );
}

function RoundResults({ places, stat, seed, onReplay, onChoose }) {
  const [order, setOrder] = useState("Actual order");
  const heading = useRef(null);
  const body = useRef(null);
  const previous = useRef(null);
  const { rows, score, maxScore } = rankingResult(places, stat);
  const ordered = order === "Your order" ? rows.slice().sort((a, b) => a.picked - b.picked) : rows;
  const exact = rows.filter((row) => row.points === 10).length;
  const close = rows.filter((row) => row.points === 5).length;
  const squares = scoreSquares(rows.map(({ points }) => points === 5 ? "gold" : points === 10));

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
      <GameShare game="blind" settings={{ seed, stat }} result={score}
        text={`Ballsense Stat Ranking: ${score}/${maxScore} on IPL ${STATS[stat].toLowerCase()}\n${squares}\nCan you get the perfect order?`} />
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

export default function StatRanking({ initial: { stat, deck, seed }, active, onNewRound }) {
  const round = deck.slice(0, RANK_COUNT);
  const [places, setPlaces] = useState(() => Array(RANK_COUNT).fill(null));
  const [selected, setSelected] = useState(() => round[0]);
  const [revealed, setRevealed] = useState(false);
  const picker = useRef(null);
  const count = places.filter(Boolean).length;

  function place(slot) {
    const occupant = places[slot];
    if (!selected) {
      if (occupant) setSelected(occupant);
      return;
    }
    const next = placeRank(places, selected, slot);
    setPlaces(next);
    // A bumped player is picked up next; otherwise the next unranked player is, so six taps fill the board.
    setSelected(occupant && !next.includes(occupant) ? occupant : round.find((player) => !next.includes(player)) || null);
  }

  useEffect(() => {
    if (!active || revealed) return;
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
  });

  function start(category) {
    picker.current.close();
    onNewRound(category);
    window.scrollTo({ top: 0, left: 0 });
  }

  return (
    <>
      {revealed ? (
        <RoundResults places={places} stat={stat} seed={seed} onReplay={() => start()} onChoose={() => picker.current.showModal()} />
      ) : (
        <>
          <header className="br-header">
            <h2>Rank by IPL <em>{STATS[stat].toLowerCase()}</em></h2>
            <p>Tap a player, then a rank. Highest at #1. Move anyone you like until you reveal.</p>
            <button className="br-new" onClick={() => picker.current.showModal()} aria-haspopup="dialog" title="Choose a stat or get a surprise">
              <Shuffle size={16} />New round
            </button>
          </header>
          <div className="br-board">
            <div className="br-pool" role="group" aria-label="Players to rank">
              {round.map((player) => (
                <PlayerChip key={player.id} player={player} rank={places.indexOf(player)} selected={selected === player}
                  onSelect={() => setSelected(selected === player ? null : player)} />
              ))}
            </div>
            <div className="br-choices">
              <div className="sg-ranks" role="group" aria-label="Ranks">
                {places.map((picked, i) => (
                  <button key={i} type="button" data-filled={Boolean(picked)} className={picked && picked === selected ? "br-selected" : ""}
                    aria-label={`Rank ${i + 1}: ${picked ? picked.name : "open"}`} aria-keyshortcuts={String(i + 1)} onClick={() => place(i)}>
                    <strong>{i + 1}</strong>
                    {picked
                      ? <><Avatar player={picked} size={30} /><span>{picked.name}</span></>
                      : <span>{i === 0 ? "Highest" : i === RANK_COUNT - 1 ? "Lowest" : "Open"}</span>}
                  </button>
                ))}
              </div>
              <div className="br-feedback" role="status">
                <span key={selected?.id}>
                  {selected ? <>Place <b>{selected.name}</b></> : count === RANK_COUNT ? <><Check size={15} />All six ranked</> : "Tap a player to move"}
                </span>
                <small>Press <kbd>1</kbd> - <kbd>{RANK_COUNT}</kbd> to rank</small>
              </div>
              <button className="btn br-reveal" disabled={count < RANK_COUNT} onClick={() => setRevealed(true)}>
                <Eye size={16} />Reveal the order
              </button>
            </div>
          </div>
          <GameShare game="blind" settings={{ seed, stat }} />
        </>
      )}
      <dialog className="br-picker" ref={picker} aria-labelledby="br-pick-title"
        onKeyDown={(event) => { if (event.key === "Escape") event.currentTarget.close(); }}
        onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
        <div>
          <button className="square-button" aria-label="Close stat picker" onClick={() => picker.current.close()}><X size={16} /></button>
          <span className="kicker">New round</span>
          <h2 id="br-pick-title">What will you rank?</h2>
          {count > 0 && !revealed && <p>Starting a new round clears your {count} ranked {count === 1 ? "player" : "players"}.</p>}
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
