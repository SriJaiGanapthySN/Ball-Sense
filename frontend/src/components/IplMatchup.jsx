import { franchises, grounds, handPlayers, IPL } from "../lib/iplGame.js";
import "./IplMatchup.css";

export default function IplMatchup({ match, onChange, online = false }) {
  function changeTeam(side, id) {
    const other = side === "you" ? "computer" : "you";
    onChange({ ...match, [side]: id, [other]: match[other] === id ? match[side] : match[other] });
  }

  return <div className="ipl-matchup">
    {["you", "computer"].map((side, index) => (
      <label key={side}>
        {online ? ["Home franchise", "Away franchise"][index] : ["Your franchise", "Opponent franchise"][index]}
        <select style={{ borderLeftColor: franchises[match[side]].color }} value={match[side]} onChange={(event) => changeTeam(side, event.target.value)}>
          {Object.values(franchises).map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
        </select>
      </label>
    ))}
    <label>Stadium
      <select value={match.venue} onChange={(event) => onChange({ ...match, venue: event.target.value })}>
        {Object.entries(grounds).map(([id, ground]) => <option key={id} value={id}>{ground.name} / {ground.city}</option>)}
      </select>
    </label>
    <details>
      <summary>Playing XIs / IPL {IPL.year}</summary>
      {["you", "computer"].map((side) => {
        const team = franchises[match[side]];
        return <p key={side}><b>{team.code}</b> {team.xi.map((pid) => IPL.players[pid].name).join(", ")}</p>;
      })}
    </details>
  </div>;
}

export function HandPlayers({ context, teams, limits, pending }) {
  const { striker, partner, bowler } = handPlayers(context, teams, context.batting, context.superOver || 0, limits, pending);
  return <div className="ipl-at-crease" aria-label="At the crease">
    <span>On strike <b>{striker.name}* {striker.runs} ({striker.balls})</b></span>
    <span>Non-striker <b>{partner.name} {partner.runs} ({partner.balls})</b></span>
    <span>Bowling <b>{bowler}</b></span>
  </div>;
}
