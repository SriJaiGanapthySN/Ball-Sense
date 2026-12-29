// Season engine: builds a league from a reference season (real usual XIs, the user's XI taking one slot), plays the
// fixtures and playoffs with a seeded engine, and reports the table, scorecards, awards and title odds.
import {
  calibrateEnv, enginePlayer, makeEnv, makeRng, oversText, playMatch, prepareTeam, realTargets,
} from "./dreamMatch.js";
import { orderXI, rulesFor, usualXI, validateXI } from "./dreamRules.js";
import { IPL, auctionPlayer } from "./iplGame.js";
import { NBAT, NBOWL } from "./dreamModel.js";

export const USER = "user";
const envs = new WeakMap();

/** League shape for a competition and team count. */
export function leagueFormat(model, n) {
  const test = model.format === "Test";
  if (model.kind === "national") return { schedule: "single", rounds: 1, playoff: test ? "final2" : "semis", points: test ? { win: 12, tie: 6, draw: 4 } : { win: 2, tie: 1, draw: 1 } };
  if (model.id === "wpl") return { schedule: "double", rounds: 2, playoff: "elim3", points: { win: 2, tie: 1, draw: 1 } };
  if (model.id === "bbl") return { schedule: "bbl8", rounds: 1, playoff: "page", points: { win: 2, tie: 1, draw: 1 } };
  return { schedule: n === 10 ? "ipl10" : "double", rounds: 2, playoff: "page", points: { win: 2, tie: 1, draw: 1 } };
}

/** The calibrated environment for a season: made once per model and year from the real teams. */
export function seasonEnv(model, year) {
  if (!envs.has(model)) envs.set(model, new Map());
  const cache = envs.get(model);
  if (!cache.has(year)) {
    const env = makeEnv(model, year);
    const rules = rulesFor(model);
    const real = model.season(year).teams.map((key) => prepareTeam(env, { id: key, name: key, players: usualXI(model, key, year, rules).map((card) => enginePlayer(card, model.players[card.pid])) }));
    calibrateEnv(env, real, realTargets(model, year));
    cache.set(year, env);
  }
  return cache.get(year);
}

function estimatedCard(pid, entry) {
  const bowling = entry.slot === "BOWL";
  return {
    id: `estimate:${pid}`, pid, player: entry, price: 0, counts: {}, pos: bowling ? 10 : 6,
    capacity: bowling ? 4 : 0, bowlOvers: bowling ? 4 : 0, level: bowling ? 1 : 0,
    idxBat: Array(3 * NBAT).fill(1), idxBowl: Array(3 * NBOWL).fill(1),
    rating: { ovr: entry.rating, bat: entry.rating, bowl: entry.rating },
  };
}

// Auction XIs follow the IPL playing rules only: 11 players, a keeper, at most 4 overseas. Part-timers bowl any overs the
// frontline bowlers cannot, so the engine needs nothing more; the team sheet shows bowling cover as advice.
const AUCTION_XI = { size: 11, home: "India", maxOverseas: 4, keepers: 1, batters: 0, options: 0, capacity: 0, cap: Infinity };

/** Every auction team's XIs from the server's team sheets: [{ from (matches played before it), cards, captain }]. */
function auctionLineups(model, year, auction) {
  const keys = model.season(year).teams;
  if (model.id !== "ipl" || !IPL.auctions[year] || !keys.includes(auction.seat)) throw new Error("This auction requires a supported IPL season.");
  const owner = new Map();
  for (const key of keys) {
    for (const pid of Object.keys(auction.squads[key] || {})) {
      if (owner.has(pid)) throw new Error("An auction player is missing or already belongs to another franchise.");
      owner.set(pid, key);
    }
  }
  const cards = new Map();
  const cardOf = (pid) => {
    if (cards.has(pid)) return cards.get(pid);
    const entry = auctionPlayer(auction, pid);
    const card = entry?.slot && (entry.year === null ? estimatedCard(pid, entry) : model.card(`${pid}:${entry.year}`));
    if (!card) throw new Error("An auction player is missing or already belongs to another franchise.");
    const adjust = (values, width, rating, direction) => {
      const edge = Math.max(-0.14, Math.min(0.14, (rating - 50) * 0.0028)) * direction;
      return values.map((value, index) => {
        const outcome = index % width;
        if (outcome === 6) return value * (1 - edge);
        if (outcome === 4 || outcome === 5) return value * (1 + edge);
        return value;
      });
    };
    // The auction pool decides who keeps wicket, as the server's XI rules do.
    const keeper = entry.slot === "WK" || entry.role === "WK";
    const role = keeper ? "WK" : card.player.role === "WK" ? "BAT" : card.player.role;
    const built = { ...card, id: `auction:${card.id}`, player: { ...card.player, name: entry.name, country: entry.country, role },
      idxBat: adjust(card.idxBat, NBAT, card.rating.bat ?? entry.rating, 1),
      idxBowl: adjust(card.idxBowl, NBOWL, card.rating.bowl ?? entry.rating, -1) };
    cards.set(pid, built);
    return built;
  };
  const lineups = {};
  for (const key of keys) {
    const sheets = auction.sheets?.[key] || [];
    if (sheets[0]?.from !== 0) throw new Error(`Missing XI for ${model.teamCode(key)}.`);
    // The server already charged auction prices. Historical spin-card prices do not apply.
    lineups[key] = sheets.map(({ from, xi, captain }) => {
      if (xi.some((pid) => owner.get(pid) !== key)) throw new Error(`${model.teamCode(key)} named a player from another squad.`);
      const chosen = xi.map(cardOf);
      const verdict = validateXI(chosen, AUCTION_XI);
      if (!verdict.ok) throw new Error(`${model.teamCode(key)}: ${verdict.errors.join(" ")}`);
      if (!xi.includes(captain)) throw new Error(`Missing captain for ${model.teamCode(key)}.`);
      return { from, cards: orderXI(chosen), captain };
    });
  }
  return lineups;
}

/**
 * League for a reference season. `user` = { cards, slot (team key to replace), name, captain (player id, optional) } or null
 * for the real league. The captain only gets a "(c)" in scorecards and tables: he does not change how the XI plays.
 * One person, one team: anyone in the user's XI is replaced in the real sides by the next most-used player.
 * Auction teams can change their XI during the season: `team.later` lists [{ from, team }] for later team sheets.
 */
export function buildLeague(model, year, user = null, auction = null) {
  const rules = rulesFor(model);
  const lineups = auction && auctionLineups(model, year, auction);
  const env = seasonEnv(model, year);
  const taken = new Set(user ? user.cards.map((card) => card.pid) : []);
  const teams = model.season(year).teams.map((key) => {
    const isUser = user && key === user.slot;
    const make = (cards, captainId) => {
      const players = cards.map((card) => enginePlayer(card, card.player));
      const captain = players.find((player) => player.pid === captainId);
      if (captain) captain.name = `${captain.name} (c)`;
      return prepareTeam(env, {
        id: isUser ? USER : key, key, name: isUser ? user.name : model.teamName(key, year), code: isUser ? (user.code || "XI") : model.teamCode(key), user: !!isUser || key === auction?.seat,
        players, captain: captain?.name,
      });
    };
    if (lineups) {
      const [first, ...later] = lineups[key].map(({ from, cards, captain }) => ({ from, team: make(cards, captain) }));
      first.team.later = later;
      return first.team;
    }
    return make(isUser ? user.cards : usualXI(model, key, year, rules, taken), isUser ? user.captain : null);
  });
  return { model, year, env, teams, format: leagueFormat(model, teams.length), rules };
}

const shuffle = (list, rng) => {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i -= 1) { const j = Math.floor(rng() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
};

/** Fixtures as rounds of matches in which nobody plays twice. 10-team IPL: two groups of five, as since 2022. */
export function buildFixtures(format, n, rng) {
  const fixtures = [];
  const all = [...Array(n).keys()];
  if (format.schedule === "ipl10") {
    const order = shuffle(all, rng);
    const groups = [order.slice(0, 5), order.slice(5)];
    for (const group of groups) for (let i = 0; i < 5; i += 1) for (let j = i + 1; j < 5; j += 1) fixtures.push([group[i], group[j]], [group[j], group[i]]);
    for (let i = 0; i < 5; i += 1) fixtures.push([groups[0][i], groups[1][i]], [groups[1][i], groups[0][i]]);
    for (let i = 0; i < 5; i += 1) for (let j = 0; j < 5; j += 1) if (i !== j) fixtures.push([groups[0][i], groups[1][j]]);
  } else {
    for (let i = 0; i < n; i += 1) for (let j = i + 1; j < n; j += 1) {
      fixtures.push([i, j]);
      if (format.rounds === 2) fixtures.push([j, i]);
    }
    if (format.schedule === "bbl8") {
      // Seven opponents, plus three return fixtures per team within two shuffled groups.
      const order = shuffle(all, rng);
      for (const group of [order.slice(0, 4), order.slice(4)]) {
        group.forEach((a, i) => group.slice(i + 1).forEach((b) => fixtures.push([a, b])));
      }
    }
  }
  const rounds = [];
  for (const [a, b] of shuffle(fixtures, rng)) {
    let round = rounds.find((r) => !r.busy.has(a) && !r.busy.has(b));
    if (!round) { round = { busy: new Set(), matches: [] }; rounds.push(round); }
    round.busy.add(a); round.busy.add(b); round.matches.push([a, b]);
  }
  return rounds.map((r) => r.matches);
}

/** League table from played league matches. Tests use WTC points and no net run rate. */
export function computeTable(matches, teams, format, overs) {
  const rows = teams.map((team, index) => ({ index, id: team.id, name: team.name, code: team.code, user: team.user, p: 0, w: 0, l: 0, t: 0, n: 0, pts: 0, rs: 0, of: 0, rc: 0, ob: 0, nrr: 0 }));
  for (const match of matches) {
    if (match.stage !== "League") continue;
    const [a, b] = [rows[match.a], rows[match.b]];
    a.p += 1; b.p += 1;
    if (match.winner === null) {
      const key = match.draw ? "n" : "t";
      a[key] += 1; b[key] += 1;
      const points = match.draw ? format.points.draw : format.points.tie;
      a.pts += points; b.pts += points;
    } else {
      const [win, lose] = match.winner === match.a ? [a, b] : [b, a];
      win.w += 1; lose.l += 1; win.pts += format.points.win;
    }
    if (overs && match.inns) {
      for (const inn of match.inns) {
        const bat = rows[inn.side], bowl = rows[inn.side === match.a ? match.b : match.a];
        const faced = inn.wkts >= 10 ? overs : inn.balls / 6;
        bat.rs += inn.runs; bat.of += faced; bowl.rc += inn.runs; bowl.ob += faced;
      }
    }
  }
  for (const row of rows) row.nrr = overs && row.of && row.ob ? row.rs / row.of - row.rc / row.ob : 0;
  return rows.sort((x, y) => y.pts - x.pts || y.w - x.w || y.nrr - x.nrr || x.index - y.index);
}

const emptyLine = () => ({
  m: 0, inns: 0, no: 0, runs: 0, balls: 0, fours: 0, sixes: 0, hs: 0, fifties: 0, hundreds: 0, ducks: 0,
  bowlBalls: 0, bowlRuns: 0, wkts: 0, maidens: 0, bestW: 0, bestR: 0, w3: 0, w5: 0, wides: 0, noballs: 0, ct: 0, st: 0, ro: 0, mom: 0, points: 0,
});

/** Count each selected player once per match, including those who didn't bat or bowl. */
function absorb(lines, result, teams, userOnly = false) {
  const players = teams.map((team, side) => {
    if (userOnly && !team.user) return null;
    return team.players.map(({ pid, name }, idx) => {
      const key = `${team.id}:${pid}`;
      let entry = lines.get(key);
      if (!entry) {
        entry = { key, pid, name, team: team.id, teamName: team.name, ...emptyLine() };
        lines.set(key, entry);
      }
      entry.m += 1;
      entry.points += result.points[side][idx];
      if (side === result.mom.side && idx === result.mom.idx) entry.mom += 1;
      return entry;
    });
  });
  result.innings.forEach((inn, k) => {
    const bat = players[result.sides[k]], bowl = players[1 - result.sides[k]];
    if (bat) inn.order.forEach((idx, slot) => {
      if (slot >= inn.batted) return;
      const entry = bat[idx];
      entry.inns += 1; entry.runs += inn.batRuns[idx]; entry.balls += inn.batBalls[idx]; entry.fours += inn.bat4[idx]; entry.sixes += inn.bat6[idx];
      if (inn.outKind[idx] < 0) entry.no += 1;
      if (inn.batRuns[idx] > entry.hs) entry.hs = inn.batRuns[idx];
      if (inn.batRuns[idx] >= 100) entry.hundreds += 1; else if (inn.batRuns[idx] >= 50) entry.fifties += 1;
      if (inn.batRuns[idx] === 0 && inn.outKind[idx] >= 0) entry.ducks += 1;
    });
    if (!bowl) return;
    bowl.forEach((entry, idx) => {
      if (!inn.bowlBalls[idx] && !inn.bowlWd[idx] && !inn.bowlNb[idx]) return;
      entry.bowlBalls += inn.bowlBalls[idx]; entry.bowlRuns += inn.bowlRuns[idx]; entry.wkts += inn.bowlWkts[idx]; entry.maidens += inn.bowlMaidens[idx];
      entry.wides += inn.bowlWd[idx]; entry.noballs += inn.bowlNb[idx];
      if (inn.bowlWkts[idx] > entry.bestW || (inn.bowlWkts[idx] === entry.bestW && inn.bowlRuns[idx] < entry.bestR)) { entry.bestW = inn.bowlWkts[idx]; entry.bestR = inn.bowlRuns[idx]; }
      if (inn.bowlWkts[idx] >= 3) entry.w3 += 1;
      if (inn.bowlWkts[idx] >= 5) entry.w5 += 1;
    });
    for (let i = 0; i < 11; i += 1) {
      const kind = inn.outKind[i], fielder = inn.outFielder[i];
      if (kind < 0 || fielder < 0) continue;
      const entry = bowl[fielder];
      if (kind === 1 || kind === 3) entry.ct += 1; else if (kind === 4) entry.st += 1; else if (kind === 6) entry.ro += 1;
    }
  });
}

/** Season awards and records from per-player lines. Minimum balls/overs scale with the format. */
export function awardsFrom(lines, overs) {
  const all = [...lines.values()];
  const top = (list, key, count = 5, ascending = false) => list.slice().sort((x, y) => (ascending ? key(x) - key(y) : key(y) - key(x)) || y.runs - x.runs).slice(0, count);
  const minBalls = overs ? overs * 3 : 300; // strike-rate qualification: half an innings' worth of balls
  const minBowl = overs ? overs * 1.5 : 300; // economy qualification: a quarter of the overs
  const economy = (e) => e.bowlRuns / (e.bowlBalls / 6);
  return {
    runs: top(all.filter((e) => e.runs), (e) => e.runs, 8), wickets: top(all.filter((e) => e.wkts), (e) => e.wkts * 1000 - e.bowlRuns / 1000, 8),
    mvp: top(all, (e) => e.points, 8), sixes: top(all.filter((e) => e.sixes), (e) => e.sixes), fours: top(all.filter((e) => e.fours), (e) => e.fours),
    strikeRate: top(all.filter((e) => e.balls >= minBalls), (e) => e.runs / e.balls, 5), economy: top(all.filter((e) => e.bowlBalls >= minBowl), economy, 5, true),
    catches: top(all.filter((e) => e.ct + e.st), (e) => e.ct + e.st), highScores: top(all.filter((e) => e.hs), (e) => e.hs),
    average: top(all.filter((e) => e.inns >= 3 && e.inns - e.no > 0 && e.runs >= 60), (e) => e.runs / (e.inns - e.no), 5),
  };
}

/**
 * Plays league fixtures and playoffs. Odds accumulate only the user's XI, without building scorecards.
 * Returns plain, structured-clone-safe data.
 */
export function simulateSeason(league, { seed = "ballsense", record = true, userTotals } = {}) {
  const { teams, env, format, year, model } = league;
  const n = teams.length;
  const fixtureRng = makeRng(`${seed}:${year}:fixtures`);
  const rounds = buildFixtures(format, n, fixtureRng);
  const matches = [];
  const lines = record ? new Map() : null;
  let counter = 0;

  const play = (a, b, stage, round) => {
    counter += 1;
    const rng = makeRng(`${seed}:${year}:${counter}`);
    // The team sheet in force: the last one picked before this match. Each match has its own seed, so a change only
    // alters the matches after it.
    const sides = [a, b].map((index) => (teams[index].later || []).reduce((team, sheet) => (sheet.from < counter ? sheet.team : team), teams[index]));
    const result = playMatch(env, rng, sides, { full: record });
    const sideIdx = [a, b];
    const winner = result.winner === null ? null : sideIdx[result.winner];
    const match = {
      id: counter, stage, round, a, b, winner, tie: !!result.tie, draw: !!result.draw, text: result.text, followOn: !!result.followOn,
      inns: result.innings.map((inn, k) => ({ side: sideIdx[result.sides[k]], runs: inn.runs, wkts: inn.wkts, balls: inn.balls, end: inn.end, target: inn.target })),
      mom: { team: sideIdx[result.mom.side], idx: result.mom.idx, name: result.mom.name, pid: result.mom.pid },
      toss: { team: sideIdx[result.toss.winner], decision: result.toss.decision },
    };
    if (record) {
      match.cards = result.cards.map((card, k) => ({ ...card, side: sideIdx[result.sides[k]] }));
      absorb(lines, result, sides);
    } else if (userTotals && (sides[0].user || sides[1].user)) {
      absorb(userTotals.lines, result, sides, true);
      userTotals.matches += 1;
      for (const inn of match.inns) if (teams[inn.side].user) userTotals.runs += inn.runs;
    }
    matches.push(match);
    return match;
  };

  rounds.forEach((pairs, r) => pairs.forEach(([a, b]) => play(a, b, "League", r + 1)));
  const table = computeTable(matches, teams, format, env.overs);
  const seeds = table.map((row) => row.index);
  // A drawn Test final goes to the side that finished higher in the league.
  const stage = (name, hi, lo) => {
    const match = play(hi, lo, name, 0);
    match.resolved = match.winner ?? hi;
    return { winner: match.resolved, loser: match.resolved === hi ? lo : hi, match };
  };
  let final;
  let semis = [];
  if (format.playoff === "page") {
    const q1 = stage("Qualifier 1", seeds[0], seeds[1]);
    const el = stage("Eliminator", seeds[2], seeds[3]);
    const q2 = stage("Qualifier 2", q1.loser, el.winner);
    final = stage("Final", q1.winner, q2.winner);
    semis = [q1, el, q2];
  } else if (format.playoff === "elim3") {
    const el = stage("Eliminator", seeds[1], seeds[2]);
    final = stage("Final", seeds[0], el.winner);
    semis = [el];
  } else if (format.playoff === "semis") {
    const s1 = stage("Semi-final 1", seeds[0], seeds[3]);
    const s2 = stage("Semi-final 2", seeds[1], seeds[2]);
    final = stage("Final", s1.winner, s2.winner);
    semis = [s1, s2];
  } else final = stage("Final", seeds[0], seeds[1]);

  const champion = final.winner, runnerUp = final.loser;
  const qualified = new Set([champion, runnerUp, ...semis.flatMap((s) => [s.winner, s.loser])]);
  const finish = teams.map((_, index) => {
    if (index === champion) return 1;
    if (index === runnerUp) return 2;
    return qualified.has(index) ? 3 : table.findIndex((row) => row.index === index) + 1;
  });
  const result = {
    seed, competition: model.id, year, format, teams: teams.map((t) => ({ id: t.id, name: t.name, code: t.code, user: t.user, key: t.key, captain: (t.later?.at(-1)?.team ?? t).captain })),
    rounds: rounds.length, matches, table, champion, runnerUp, finish, qualified: [...qualified], overs: env.overs,
  };
  if (record) {
    result.awards = awardsFrom(lines, env.overs);
    result.lines = [...lines.values()];
    result.records = recordsFrom(matches, teams);
  }
  return result;
}

/** Notable team and individual records from the matches. */
export function recordsFrom(matches, teams) {
  const innings = matches.flatMap((m) => m.inns.map((inn) => ({ ...inn, match: m.id, opponent: inn.side === m.a ? m.b : m.a })));
  const complete = innings.filter((inn) => inn.balls > 0);
  const highest = complete.slice().sort((x, y) => y.runs - x.runs)[0];
  const lowest = complete.filter((inn) => inn.wkts >= 10).sort((x, y) => x.runs - y.runs)[0];
  const margin = (m) => { const r = /^(\d+) runs$/.exec(m.text); return r ? Number(r[1]) : 0; };
  const biggestRuns = matches.slice().sort((x, y) => margin(y) - margin(x))[0];
  const name = (i) => teams[i].name;
  return {
    highest: highest && { team: name(highest.side), runs: highest.runs, wkts: highest.wkts, against: name(highest.opponent), match: highest.match },
    lowest: lowest && { team: name(lowest.side), runs: lowest.runs, against: name(lowest.opponent), match: lowest.match },
    biggestWin: biggestRuns && margin(biggestRuns) ? { team: name(biggestRuns.winner), text: biggestRuns.text, against: name(biggestRuns.winner === biggestRuns.a ? biggestRuns.b : biggestRuns.a), match: biggestRuns.id } : null,
  };
}

const ordinal = (n) => `${n}${["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : Math.min(n % 10, 4) % 4]}`;

/** One-line story of the user's season. */
export function seasonStory(result) {
  const me = result.teams.findIndex((t) => t.user);
  if (me < 0) return "";
  const pos = result.table.findIndex((row) => row.index === me) + 1;
  const row = result.table[pos - 1];
  const record = `${row.w}-${row.l}${row.t || row.n ? `-${row.t + row.n}` : ""}`;
  const parts = [`Finished ${ordinal(pos)} in the league (${record}${result.overs ? `, NRR ${row.nrr >= 0 ? "+" : ""}${row.nrr.toFixed(2)}` : ""}).`];
  const playoff = result.matches.filter((m) => m.stage !== "League" && (m.a === me || m.b === me));
  if (!playoff.length) parts.push("Missed the playoffs.");
  else {
    const last = playoff[playoff.length - 1];
    const won = (last.resolved ?? last.winner) === me;
    parts.push(result.champion === me ? "Won the title." : result.runnerUp === me ? `Lost the final to ${result.teams[result.champion].name}.` : `Out in the ${last.stage}${won ? "" : ` to ${result.teams[last.a === me ? last.b : last.a].name}`}.`);
  }
  return parts.join(" ");
}

/** Wilson score interval for a proportion. */
export function wilson(successes, trials, z = 1.96) {
  if (!trials) return [0, 0];
  const p = successes / trials;
  const denominator = 1 + z * z / trials;
  const centre = (p + z * z / (2 * trials)) / denominator;
  const half = z * Math.sqrt(p * (1 - p) / trials + z * z / (4 * trials * trials)) / denominator;
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

/** Title and playoff odds over many seasons (different seeds, same league). */
export function simulateOdds(league, { runs = 1000, seed = "odds", onProgress, shouldStop } = {}) {
  const n = league.teams.length;
  const tallies = league.teams.map(() => ({ titles: 0, finals: 0, playoffs: 0, points: 0, wins: 0, position: 0, finish: new Array(n).fill(0) }));
  const userTotals = { lines: new Map(), matches: 0, runs: 0 };
  let done = 0;
  for (let i = 0; i < runs; i += 1) {
    if (shouldStop?.()) break;
    const season = simulateSeason(league, { seed: `${seed}:${i}`, record: false, userTotals });
    season.table.forEach((row, rank) => {
      const t = tallies[row.index];
      t.points += row.pts; t.wins += row.w; t.position += rank + 1; t.finish[rank] += 1;
    });
    tallies[season.champion].titles += 1;
    tallies[season.runnerUp].finals += 1;
    season.qualified.forEach((index) => { tallies[index].playoffs += 1; });
    done += 1;
    if (onProgress && (i % 25 === 24 || i === runs - 1)) onProgress(done / runs);
  }
  if (!done) throw new Error("No seasons were simulated.");
  return {
    runs: done, seed,
    lines: [...userTotals.lines.values()], teamRuns: userTotals.runs, teamMatches: userTotals.matches,
    teams: league.teams.map((team, index) => {
      const t = tallies[index];
      return {
        id: team.id, name: team.name, code: team.code, user: team.user, titles: t.titles,
        titlePct: t.titles / done, titleCi: wilson(t.titles, done), finalPct: (t.finals + t.titles) / done, playoffPct: t.playoffs / done, playoffCi: wilson(t.playoffs, done),
        avgPoints: t.points / done, avgWins: t.wins / done, avgPosition: t.position / done, finish: t.finish.map((count) => count / done),
      };
    }),
  };
}

/** Average win share of team `id` against every other side over `matches` quick matches (builder strength meter). */
export function strengthOf(league, id, { matches = 300, seed = "strength" } = {}) {
  const me = league.teams.findIndex((t) => t.id === id);
  const others = league.teams.map((_, i) => i).filter((i) => i !== me);
  let wins = 0, played = 0, runs = 0, conceded = 0, innings = 0;
  for (let i = 0; i < matches; i += 1) {
    const other = others[i % others.length];
    const rng = makeRng(`${seed}:${i}`);
    const result = playMatch(league.env, rng, [league.teams[me], league.teams[other]], {});
    played += 1;
    if (result.winner === 0) wins += 1;
    else if (result.winner === null) wins += 0.5;
    result.innings.forEach((inn, k) => { if (result.sides[k] === 0) { runs += inn.runs; innings += 1; } else conceded += inn.runs; });
  }
  return { winPct: wins / played, avgScore: runs / Math.max(innings, 1), avgConceded: conceded / Math.max(innings, 1), matches: played, interval: wilson(wins, played) };
}

export { oversText };
