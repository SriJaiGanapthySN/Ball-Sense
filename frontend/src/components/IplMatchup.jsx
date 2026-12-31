import { useState } from "react";
import { Check, Coins } from "lucide-react";
import { Avatar } from "./DreamPrimitives.jsx";
import leagues from "../../../data/leagues.json" with { type: "json" };
import { arenaPlayers, arenaTeams, defaultMatch, grounds, isSpinner } from "../lib/iplGame.js";
import { sharedSettings } from "../lib/gameShare.js";
import "./IplMatchup.css";

const clubsFor = (league) => Object.values(arenaTeams).filter((team) => team.league === league);

export function sharedMatch(search, choices) {
  const teams = Object.keys(arenaTeams);
  const settings = sharedSettings(search, { you: teams, computer: teams, venue: Object.keys(grounds), ...choices });
  const { you, computer, venue } = { ...defaultMatch, ...settings };
  if (you === computer || arenaTeams[you].league !== arenaTeams[computer].league) {
    return { match: defaultMatch, warning: "Invalid shared matchup. Using the default teams." };
  }
  return { ...settings, match: { you, computer, venue } };
}

export default function IplMatchup({ match, onChange, online = false }) {
  const { league, year } = arenaTeams[match.you];
  const clubs = clubsFor(league);
  function changeLeague(next) {
    if (next === league) return;
    const [you, computer] = clubsFor(next);
    onChange({ ...match, you: you.id, computer: computer.id });
  }

  function changeTeam(side, id) {
    const other = side === "you" ? "computer" : "you";
    onChange({ ...match, [side]: id, [other]: match[other] === id ? match[side] : match[other] });
  }

  return <div className="ipl-matchup">
    <div className="league-switch" role="group" aria-label="League">
      {Object.entries(leagues).map(([id, { label }]) => (
        <button type="button" key={id} title={label} aria-pressed={id === league} onClick={() => changeLeague(id)}>{id.toUpperCase()}</button>
      ))}
    </div>
    {["you", "computer"].map((side, index) => (
      <label key={side}>
        {online ? ["Home franchise", "Away franchise"][index] : ["Your franchise", "Opponent franchise"][index]}
        <select style={{ borderLeftColor: arenaTeams[match[side]].color }} value={match[side]} onChange={(event) => changeTeam(side, event.target.value)}>
          {clubs.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
        </select>
      </label>
    ))}
    <label>Stadium
      <select value={match.venue} onChange={(event) => onChange({ ...match, venue: event.target.value })}>
        {Object.entries(grounds).map(([id, ground]) => <option key={id} value={id}>{ground.name} / {ground.city}</option>)}
      </select>
    </label>
    <details>
      <summary>Playing XIs / {league.toUpperCase()} {year}</summary>
      {["you", "computer"].map((side) => {
        const team = arenaTeams[match[side]];
        return <p key={side}><b>{team.code}</b> {team.xi.map((pid) => arenaPlayers[pid].name).join(", ")}</p>;
      })}
    </details>
  </div>;
}

function PlayerCard({ pid, number }) {
  const player = arenaPlayers[pid];
  return <div className="ipl-player-card">
    {number && <em>{String(number).padStart(2, "0")}</em>}
    <Avatar key={pid} player={player} size={37} />
    <span><b>{player.name}</b><small>{player.role} / {player.hand}HB</small></span>
  </div>;
}

export function TossLineups({ context, teams, names }) {
  const winner = context.tossWinner;
  return <section className="ipl-team-sheet" aria-label="Playing XIs">
    <header>
      <span><Coins size={17} /> {context.coin} / Toss result</span>
      <h2>{teams[winner].name} won the toss and chose to {winner === context.battingFirst ? "bat" : "bowl"}</h2>
    </header>
    <div className="ipl-xis">
      {["you", "computer"].map((side) => {
        const team = teams[side];
        return <section key={side} style={{ "--club": team.color }} aria-label={`${team.name} playing XI`}>
          <h3>{team.name}<small>{names?.[side] || (side === "you" ? "You" : "Computer")} / {context.battingFirst === side ? "Batting first" : "Bowling first"}</small></h3>
          <div>{team.xi.map((pid, index) => <PlayerCard key={pid} pid={pid} number={index + 1} />)}</div>
        </section>;
      })}
    </div>
  </section>;
}

export function PlayerPicker({ selection, team, onConfirm, disabled }) {
  const { options, count, role, over } = selection;
  const bowling = role === "bowlers";
  const labels = bowling ? ["Bowler"] : count === 2 ? ["Striker", "Non-striker"] : ["Incoming batter"];
  const [ids, setIds] = useState(() => options.slice(0, count));
  function choose(index, pid) {
    setIds(ids.map((other, i) => i === index ? pid : other === pid ? ids[index] : other));
  }
  return <section className="ipl-selection" aria-label="Select players" style={{ "--club": team.color }}>
    <span className="eyebrow">{team.name} / Over {over}</span>
    <h2>{bowling ? "Choose your bowler" : count === 2 ? "Choose your openers" : "Send in the next batter"}</h2>
    <div className="ipl-picks">
      {labels.map((label, index) => <div key={label}>
        <PlayerCard pid={ids[index]} />
        <label>{label}
          <select value={ids[index]} disabled={disabled} onChange={(e) => choose(index, e.target.value)}>
            {options.map((pid) => <option key={pid} value={pid}>{arenaPlayers[pid].name} / {bowling ? (isSpinner(pid) ? 'Spin' : 'Pace') : `${arenaPlayers[pid].hand}HB`}</option>)}
          </select>
        </label>
      </div>)}
    </div>
    <button type="button" className="btn" disabled={disabled} onClick={() => onConfirm(ids)}>
      <Check size={17} />{bowling ? "Confirm bowler" : count === 2 ? "Confirm openers" : "Confirm batter"}
    </button>
  </section>;
}
