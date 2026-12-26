import { formatOvers, handInningsLimits } from "../lib/cricketGames.js";
import { deliveryLabel } from "../lib/cricketPresentation.js";
import { handPlayers } from "../lib/iplGame.js";
import "./ArenaScoreStrip.css";

export function OverBalls({ over, totalBalls }) {
  return <div className="strip-balls" aria-label="Latest over">
    {Array.from({ length: Math.min(6, totalBalls) }, (_, index) => {
      const ball = over[index];
      const label = ball ? deliveryLabel(ball) : "Not bowled";
      const tone = ball?.wicket ? "wicket" : ball?.runs >= 4 ? "boundary" : "";
      return <span key={index} className={`ball-token ${tone}${ball?.noBall ? " no-ball" : ""}`} title={label} aria-label={label}>
        {!ball ? "-" : ball.wicket ? "W" : ball.noBall ? "5nb" : ball.runs}
      </span>;
    })}
  </div>;
}

export function HandScoreStrip({ teams, context, phase }) {
  if (!["playing", "reveal", "inningsBreak", "superOverBreak", "finished"].includes(phase)) return null;
  const limits = handInningsLimits(context);
  // The 3D field holds its pre-delivery lineup through the animation. The score follows the committed ball.
  const players = handPlayers(context, teams, context.batting, context.superOver, limits);
  return <ArenaScoreStrip teams={teams} scoreboard={context} players={players} totalBalls={limits.balls} phase={phase} />;
}

export default function ArenaScoreStrip({ teams, scoreboard, players, totalBalls, phase }) {
  const { batting, scores, innings, target, superOver } = scoreboard;
  const opponent = batting === "you" ? "computer" : "you";
  const { runs, wickets, balls } = scores[batting];
  const left = totalBalls - balls;
  const chasing = innings === 2 && target != null;
  const needed = chasing ? Math.max(0, target - runs) : 0;
  const live = phase === "playing" || phase === "reveal";
  const rate = chasing && live && needed > 0 && left > 0 ? `RRR ${(needed * 6 / left).toFixed(2)}` : `CRR ${(balls ? runs * 6 / balls : 0).toFixed(2)}`;
  const message = phase === "reveal" ? "Ball in play"
    : phase === "finished" ? "Final score"
    : phase === "superOverBreak" ? "Scores level"
    : phase === "inningsBreak" ? `${teams[opponent].code} need ${target}`
    : chasing ? `Need ${needed} off ${left}` : `${left} ball${left === 1 ? "" : "s"} left`;

  return <section className="arena-strip" aria-label="Match score" style={{ "--bat-color": teams[batting].color, "--bowl-color": teams[opponent].color }}>
    <div className="strip-line">
      <div className="strip-total" aria-live="polite" aria-atomic="true">
        <div className="strip-sides" title={`${teams[batting].name} v ${teams[opponent].name}`}>
          <b>{teams[batting].code}</b><small>v {teams[opponent].code}</small>
        </div>
        <div className="strip-tally">
          <strong>{runs}/{wickets}</strong>
          <small>{totalBalls < 6 ? `${balls} / ${totalBalls} balls` : `${formatOvers(balls)} / ${totalBalls / 6} ov`}</small>
        </div>
      </div>
      <div className="strip-pair">
        {[players.striker, players.partner].map((player, index) => (
          <div key={player.pid} className={live && !index ? "on-strike" : ""}>
            <b title={player.name} aria-label={live ? `${index ? "Non-striker" : "On strike"}: ${player.name}` : undefined}>{live && !index && "* "}{player.name}</b>
            <small>{player.hand}HB</small>
            <span>{player.runs} ({player.balls})</span>
          </div>
        ))}
      </div>
      <div className="strip-demand">
        <strong>{message}</strong>
        <small>{superOver ? `SO ${superOver} / ` : ""}{chasing ? `Target ${target}` : `Innings ${innings}`} / {rate}</small>
      </div>
      <div className="strip-bowling">
        <b title={live ? `Bowler: ${players.bowler}` : undefined}>{live ? players.bowler : "Last over"}</b>
        <OverBalls over={players.over} totalBalls={totalBalls} />
      </div>
    </div>
  </section>;
}
