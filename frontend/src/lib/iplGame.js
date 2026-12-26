import catalog from "../../../data/ipl_game.json" with { type: "json" };
import { teamColor } from "./dreamTeams.js";
import { changesStrike } from "./cricketPresentation.js";

export const IPL = catalog;
export const franchises = Object.fromEntries(Object.entries(IPL.teams).map(([id, team]) => [
  id, { ...team, id, color: teamColor({ id: "ipl" }, id, team.name) },
]));

export const grounds = {
  mumbai: { name: "Wankhede", city: "Mumbai", trim: "#38bcff", seats: ["#154475", "#207bb5", "#47a9d9"] },
  kolkata: { name: "Eden Gardens", city: "Kolkata", trim: "#d2a4ff", seats: ["#522e7e", "#865fb9", "#e3b54e"] },
  chennai: { name: "Chepauk", city: "Chennai", trim: "#ffcb44", seats: ["#163c68", "#e99528", "#f8ce48"] },
  bengaluru: { name: "M. Chinnaswamy", city: "Bengaluru", trim: "#ff5860", seats: ["#79192f", "#c13941", "#294978"] },
  ahmedabad: { name: "Narendra Modi Stadium", city: "Ahmedabad", trim: "#ff8e46", seats: ["#16489b", "#e46c21", "#ffab59"] },
  dharamshala: { name: "HPCA Stadium", city: "Dharamshala", trim: "#68daca", seats: ["#ea8556", "#24a4bf", "#ffbd41"] },
};

export const defaultMatch = { you: "mi", computer: "csk", venue: "mumbai" };

export function matchTeams(match) {
  return { you: franchises[match.you], computer: franchises[match.computer] };
}

// Both games count every delivery, including Hand Cricket's four plus one no-ball.
// In a chase one opener is still in; the other end starts after the scenario's dismissals.
export function inningsPlayers(batting, fielding, deliveries, { startBalls = 0, startWickets = 0, wicketLimit = 10, totalBalls = 120 } = {}) {
  const batters = [];
  const bowlers = [];
  let wickets = startWickets;
  function enter(index) {
    const line = { name: IPL.players[batting.xi[index]].name, runs: 0, balls: 0, fours: 0, sixes: 0 };
    batters.push(line);
    return line;
  }
  const overBowler = (balls) => IPL.players[fielding.bowlers[Math.floor(balls / 6) % fielding.bowlers.length]].name;
  let striker = enter(0);
  let partner = enter(wickets + 1);
  for (const ball of deliveries) {
    const name = overBowler(ball.ball - 1);
    let bowler = bowlers.find((line) => line.name === name);
    if (!bowler) {
      bowler = { name, balls: 0, runs: 0, wickets: 0 };
      bowlers.push(bowler);
    }
    bowler.balls++;
    bowler.runs += ball.runs;
    striker.balls++;
    striker.runs += ball.batRuns;
    if (ball.batRuns === 4) striker.fours++;
    if (ball.batRuns === 6) striker.sixes++;
    if (ball.wicket) {
      striker.out = ball.dismissal;
      if (ball.dismissal !== "runout") bowler.wickets++;
      wickets++;
      if (wickets >= wicketLimit || ball.ball >= totalBalls) break;
      striker = enter(wickets + 1);
    }
    if (changesStrike(ball)) [striker, partner] = [partner, striker];
  }
  return { striker, partner, bowler: overBowler(startBalls + deliveries.length), batters, bowlers };
}

export function handPlayers(context, teams, side, round, limits, pending = false) {
  const balls = context.history.filter((ball) => ball.batting === side && (ball.superOver || 0) === round);
  if (pending) balls.pop();
  return inningsPlayers(teams[side], teams[side === "you" ? "computer" : "you"], balls, {
    totalBalls: limits.balls, wicketLimit: limits.wickets,
  });
}
