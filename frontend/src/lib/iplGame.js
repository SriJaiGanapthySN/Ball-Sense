import catalog from "../../../data/ipl_game.json" with { type: "json" };
import rosters from "../../../data/league_rosters.json" with { type: "json" };
import { teamColor } from "./dreamTeams.js";
import { changesStrike } from "./cricketPresentation.js";

export const IPL = catalog;
export function auctionPlayer(room, pid) {
  if (!room.mode || room.mode === "scratch") return IPL.players[pid];
  return room.carry?.[pid] ?? IPL.auctions[Math.min(room.year, IPL.year)].pool[pid];
}
export const arenaPlayers = { ...rosters.players, ...IPL.players };
const spinners = new Set([
  'Noor Ahmad', 'Axar Patel', 'Kuldeep Yadav', 'Rashid Khan', 'Sunil Narine', 'Varun Chakravarthy',
  'Digvesh Rathi', 'Aiden Markram', 'AM Ghazanfar', 'Yuzvendra Chahal', 'Krunal Pandya', 'Ravindra Jadeja',
  'Ravi Bishnoi', 'Shivang Kumar', 'Matthew Kuhnemann', 'Rishad Hossain', 'Rehan Ahmed', 'Adam Zampa',
  'Cooper Connolly', 'Joel Davies', 'Mitchell Swepson', 'Lloyd Pope', 'Matthew Short', 'Chris Green',
  'Tanveer Sangha', 'Shadab Khan', 'Simon Harmer', 'Akeal Hosein', 'George Linde', 'Keshav Maharaj',
  'Roston Chase', 'Bjorn Fortuin', 'Sikandar Raza', 'Mujeeb Ur Rahman', 'Senuran Muthusamy', 'Anukul Roy',
  'Suyash Sharma', 'Hassan Khan', 'Ben Manenti',
]);
export const isSpinner = pid => spinners.has(arenaPlayers[pid]?.name);
export const arenaTeams = Object.fromEntries(Object.entries({ ...IPL.teams, ...rosters.teams }).map(([id, team]) => {
  const league = team.league || "ipl";
  return [id, { ...team, id, league, year: league === "ipl" ? IPL.year : rosters.year, color: teamColor({ id: league }, id, team.name) }];
}));
export const franchises = Object.fromEntries(Object.keys(IPL.teams).map((id) => [id, arenaTeams[id]]));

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
  return { you: arenaTeams[match.you], computer: arenaTeams[match.computer] };
}

// Both games count every delivery, including Hand Cricket's four plus one no-ball.
// In a chase one opener is still in; the other end starts after the scenario's dismissals.
export function inningsPlayers(batting, fielding, deliveries, { startBalls = 0, startWickets = 0, startBatters = [], wicketLimit = 10, totalBalls = 120 } = {}) {
  const batters = [];
  const bowlers = [];
  let wickets = startWickets;
  function enter(index, { runs = 0, balls = 0 } = {}) {
    const pid = batting.xi[index];
    const line = { pid, name: arenaPlayers[pid].name, hand: arenaPlayers[pid].hand, runs, balls, fours: 0, sixes: 0 };
    batters.push(line);
    return line;
  }
  const overBowler = (balls) => fielding.bowlers[Math.floor(balls / 6) % fielding.bowlers.length];
  let striker = enter(0, startBatters[0]);
  let partner = enter(wickets + 1, startBatters[1]);
  for (const ball of deliveries) {
    const name = arenaPlayers[overBowler(ball.ball - 1)].name;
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
  const balls = startBalls + deliveries.length;
  const bowlerId = overBowler(balls);
  const over = deliveries.slice(-(balls % 6 || 6));
  return { striker, partner, bowler: arenaPlayers[bowlerId].name, bowlerId, batters, bowlers, over };
}

export function handSelection(context, teams, seat) {
  const { batting, scores, superOver } = context;
  const key = `${superOver}:${batting}`;
  const lineup = context.lineups[key] || { batters: [], bowlers: [] };
  const score = scores[batting];
  const bat = seat === batting;
  const role = bat ? "batters" : "bowlers";
  const used = lineup[role];
  const count = (bat ? 2 + score.wickets : 1 + Math.floor(score.balls / 6)) - used.length;
  if (count <= 0) return null;
  const options = bat ? teams[seat].xi.filter((pid) => !used.includes(pid))
    : teams[seat].bowlers.filter((pid) => pid !== used.at(-1));
  return { key, lineup, role, count, options, over: Math.floor(score.balls / 6) + 1 };
}

export function selectHandPlayers(context, selection, ids) {
  const { key, lineup, role, count, options } = selection;
  if (ids.length !== count || new Set(ids).size !== count || !ids.every((pid) => options.includes(pid))) {
    throw new Error("Select eligible, distinct players from your own XI.");
  }
  return { ...context.lineups, [key]: { ...lineup, [role]: [...lineup[role], ...ids] } };
}

export function handPlayers(context, teams, side, round, limits, pending = false) {
  const balls = context.history.filter((ball) => ball.batting === side && (ball.superOver || 0) === round);
  if (pending) balls.pop();
  const batting = teams[side], fielding = teams[side === "you" ? "computer" : "you"];
  const lineup = context.lineups[`${round}:${side}`];
  const order = lineup?.batters || [];
  const xi = [...order, ...batting.xi.filter((pid) => !order.includes(pid))];
  const orderBowling = lineup?.bowlers || [];
  const bowlers = [...orderBowling, ...fielding.bowlers.slice(orderBowling.length)];
  return inningsPlayers({ xi }, { bowlers }, balls, {
    totalBalls: limits.balls, wicketLimit: limits.wickets,
  });
}
