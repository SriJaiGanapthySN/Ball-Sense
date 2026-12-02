// Ball-by-ball match engine shared by every competition: T20 and ODI innings with a bowling plan, and
// multi-day Tests with declarations, follow-ons and a time budget. Probabilities use the odds-ratio method:
// p(outcome) is proportional to base[phase][outcome] x batter index x bowler index, normalised.
import seedrandom from "seedrandom";
import { CONFIG, NBAT, NBOWL } from "./dreamModel.js";

const OUTCOME_RUNS = [0, 1, 2, 3, 4, 6];
const WIDE = 7;
const NOBALL = 8;
const LEVELS = [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.22, 1.36, 1.52, 1.72, 2];
// Aggression tilts outcome weights the way the What-If Lab does: runs scale with a^(runs/3), wickets with a^1.5.
const TILTS = LEVELS.map((a) => Float64Array.from([1, a ** (1 / 3), a ** (2 / 3), a, a ** (4 / 3), a ** 2, a ** 1.5, 1, 1]));
const NEUTRAL = LEVELS.indexOf(1);
const DISMISSALS = ["b", "ct", "lbw", "c&b", "st", "hit wicket"]; // order of league.dismissals
const RUN_OUT = 6;
const TEST_OVERS = 420; // five days at the ~85 overs a day real Tests manage, before weather
const AFFINITY_PRIOR = 60; // balls of league-typical phase usage mixed into each bowler's own phase history
// How strongly a chasing side tilts towards risk when the required rate is above par. 0.2 reproduces the real chasing-win
// share (IPL 54%, T20I 50%, ODI 52%); 0.55 overshoots to 55-59%.
const CHASE_K = { T20: 0.2, ODI: 0.2, Test: 0 };

let nextUid = 1;
const uids = new Map();
const uidOf = (id) => {
  if (!uids.has(id)) uids.set(id, nextUid++);
  return uids.get(id);
};

export const makeRng = (seed) => seedrandom(String(seed));
export const oversText = (balls) => `${Math.floor(balls / 6)}${balls % 6 ? `.${balls % 6}` : ""}`;

const slotRuns = (o) => (o < 6 ? OUTCOME_RUNS[o] : o > 6 ? 1 : 0); // wides and no-balls cost a run

/** Everything the engine needs about a league season: base slot rates and competition-wide constants. */
export function makeEnv(model, year) {
  const { league, phases, overs } = model.data;
  const bounds = phases.map(([, high]) => high);
  const slot = model.bases[year].Lw;
  const { lambda, maxOvers } = CONFIG[model.format];
  const env = {
    format: model.format, overs, maxOvers, lambda, year, slot, ro: league.runOut, lx: league.legBye, xr: league.byeRuns, dk: league.dismissals,
    tossBat: league.tossBat, cache: new Map(), phaseOfOver: (over) => (over < bounds[0] ? 0 : over < bounds[1] ? 1 : 2), chaseK: CHASE_K[model.format],
    planBlend: 0.5, mixBowl: model.mixBowl, wm: Float64Array.from(league.wicketsInHand.flat(2)), tune: { run: [1, 1, 1], wk: 1, lost: 1, fourth: 1 },
  };
  const legalShare = (p) => { let legal = 0; for (let o = 0; o < NBAT; o += 1) legal += slot[p * NBOWL + o]; return legal; };
  env.parRpo = [0, 1, 2].map((p) => {
    let runs = 0;
    for (let o = 0; o < NBOWL; o += 1) runs += slotRuns(o) * slot[p * NBOWL + o];
    return runs / legalShare(p) * 6;
  });
  // Net value of one legal ball for a bowler in a phase (orders the bowling plan).
  env.bowlValue = (idx, p) => {
    let runs = 0, wicket = 0;
    for (let o = 0; o < NBOWL; o += 1) {
      const q = slot[p * NBOWL + o] * idx[p * NBOWL + o];
      runs += slotRuns(o) * q;
      if (o === 6) wicket = q;
    }
    let legal = 0;
    for (let o = 0; o < NBAT; o += 1) legal += slot[p * NBOWL + o] * idx[p * NBOWL + o];
    return (lambda * wicket - runs) / legal;
  };
  return env;
}

/** An engine player from a model card. */
export function enginePlayer(card, player) {
  const w = card.counts.w;
  return {
    uid: uidOf(card.id), id: card.id, pid: card.pid, name: player.name, role: player.role, keeper: player.role === "WK",
    pos: card.pos || (player.role === "BOWL" ? 10 : 6), bat: card.idxBat, bowl: card.idxBowl, level: card.level, cap: card.capacity, overs: card.bowlOvers,
    phaseBalls: [0, 1, 2].map((p) => (w ? w.slice(p * NBOWL, (p + 1) * NBOWL).reduce((a, b) => a + b, 0) : 0)),
    ovr: card.rating.ovr, batRating: card.rating.bat, bowlRating: card.rating.bowl,
  };
}

/** Team = { id, name, players[11] in batting order }. Adds bowling quality per phase, the keeper and the bowling plan. */
export function prepareTeam(env, team) {
  team.bq = team.players.map((p) => {
    const byPhase = [0, 1, 2].map((phase) => env.bowlValue(p.bowl, phase));
    // Phase-specific estimates are noisy: lean on the all-phase average so the plan does not chase luck.
    const overall = (byPhase[0] + byPhase[1] + byPhase[2]) / 3;
    return byPhase.map((value) => env.planBlend * value + (1 - env.planBlend) * overall);
  });
  team.keeper = Math.max(0, team.players.findIndex((p) => p.keeper));
  if (env.overs) team.plan = planOvers(env, team, env.overs);
  return team;
}

function cumulative(env, bat, bowl, phase, level, wl, hard) {
  const key = ((((bat.uid * 65536 + bowl.uid) * 4 + phase) * 16 + level) * 4 + wl) * 2 + hard;
  let cum = env.cache.get(key);
  if (cum) return cum;
  cum = new Float64Array(NBOWL);
  const tilt = TILTS[level];
  const { run, wk, fourth } = env.tune;
  const f = hard ? fourth : 1; // a worn fourth-innings pitch: more wickets, slower runs
  let total = 0;
  for (let o = 0; o < NBOWL; o += 1) {
    let weight = env.slot[phase * NBOWL + o] * bowl.bowl[phase * NBOWL + o] * tilt[o];
    if (o < NBAT) weight *= bat.bat[phase * NBAT + o] * env.wm[(phase * 3 + wl) * NBAT + o] * (o === 6 ? wk * f : o > 0 ? run[phase] / Math.sqrt(f) : 1);
    total += weight;
    cum[o] = total;
  }
  for (let o = 0; o < NBOWL; o += 1) cum[o] /= total;
  env.cache.set(key, cum);
  return cum;
}

const freshStats = () => ({ balls: [0, 0, 0], runs: [0, 0, 0], legal: 0, wkts: 0, wktsPhase: [0, 0, 0], dots: 0, boundaries: 0, sixes: 0 });

/**
 * Tunes a league environment so that its real teams replay the real league: runs per over by phase and balls per wicket
 * land on `targets` { rr: [3], bpw }. Selection effects (usual XIs are the survivors) and the memoryless ball model move
 * these a few percent; this removes that shift without touching anyone's relative strength.
 */
export function calibrateEnv(env, teams, targets, { matches = 240, rounds = 5, seed = "calibrate" } = {}) {
  const keep = env.stats;
  env.tune = { run: [1, 1, 1], wk: 1, lost: 1, fourth: 1 };
  for (let round = 0; round < rounds; round += 1) {
    env.cache.clear();
    env.stats = freshStats();
    const rng = makeRng(`${seed}:${env.year}:${round}`);
    let draws = 0, chased = 0, decided = 0;
    for (let i = 0; i < matches; i += 1) {
      const a = Math.floor(rng() * teams.length);
      let b = Math.floor(rng() * (teams.length - 1));
      if (b >= a) b += 1;
      const result = playMatch(env, rng, [teams[a], teams[b]], {});
      if (result.draw) draws += 1;
      else if (!env.overs && result.winner !== null) { decided += 1; if (result.kind === "wickets") chased += 1; }
    }
    const sim = env.stats;
    for (let p = 0; p < 3; p += 1) {
      if (sim.balls[p] > 300 && targets.rr[p] > 0) env.tune.run[p] *= (targets.rr[p] / (sim.runs[p] / sim.balls[p] * 6)) ** 1.5;
    }
    if (sim.wkts > 20 && targets.bpw > 0) env.tune.wk *= (sim.legal / sim.wkts) / targets.bpw;
    if (!env.overs) {
      // Tests: lost time sets the draw share; a worn fourth-innings pitch sets how often chases succeed.
      if (targets.draw != null) env.tune.lost = Math.min(5, Math.max(0.1, env.tune.lost * ((targets.draw + 0.02) / (draws / matches + 0.02)) ** 0.8));
      if (targets.chase != null && decided > 20) env.tune.fourth = Math.min(4, Math.max(0.8, env.tune.fourth * ((chased / decided + 0.02) / (targets.chase + 0.02)) ** 0.8));
    }
  }
  env.cache.clear();
  env.stats = keep;
  return env;
}

/** Real league figures for a season. Small seasons (a ~20-match league) borrow from the neighbouring seasons. */
export function realTargets(model, year) {
  const own = model.data.seasons[year]?.real;
  const years = own?.m >= 50 ? [year] : [year - 1, year, year + 1].filter((y) => model.data.seasons[y]?.real?.balls);
  const weight = years.map((y) => model.data.seasons[y].real.balls);
  const total = weight.reduce((a, b) => a + b, 0);
  const mean = (get) => years.reduce((t, y, i) => t + get(model.data.seasons[y].real) * weight[i], 0) / total;
  const targets = { rr: [0, 1, 2].map((p) => mean((r) => r.rr[p])), bpw: mean((r) => r.bpw) };
  if (!model.data.overs) {
    // Draws and chases are rare enough in one season that the surrounding years give a steadier target.
    const near = [year - 2, year - 1, year, year + 1, year + 2].filter((y) => model.data.seasons[y]?.real?.m);
    const matches = near.reduce((t, y) => t + model.data.seasons[y].real.m, 0);
    const share = (get) => near.reduce((t, y) => t + get(model.data.seasons[y].real) * model.data.seasons[y].real.m, 0) / matches;
    targets.draw = share((r) => r.draw);
    targets.chase = share((r) => r.chase ?? 0.3);
  }
  return targets;
}

function levelFor(aggression) {
  let best = NEUTRAL, gap = Infinity;
  for (let i = 0; i < LEVELS.length; i += 1) {
    const distance = Math.abs(LEVELS[i] - aggression);
    if (distance < gap) { gap = distance; best = i; }
  }
  return best;
}

// ---------------------------------------------------------------------------------------------
// Bowling
// ---------------------------------------------------------------------------------------------
/** Whole-over quotas that sum to `total`, proportional to `weights`, none above `cap`. */
export function allocateOvers(weights, total, cap, spare) {
  const quota = weights.map(() => 0);
  let remaining = total;
  let active = weights.map((w, i) => i).filter((i) => weights[i] > 0);
  for (let guard = 0; guard < weights.length && active.length && remaining > 0; guard += 1) {
    const sum = active.reduce((t, i) => t + weights[i], 0);
    const over = active.filter((i) => weights[i] / sum * remaining > cap);
    if (!over.length) {
      const shares = active.map((i) => weights[i] / sum * remaining);
      active.forEach((i, k) => { quota[i] = Math.floor(shares[k]); });
      let left = remaining - active.reduce((t, i) => t + quota[i], 0);
      const byFraction = active.map((i, k) => [i, shares[k] - Math.floor(shares[k])]).sort((a, b) => b[1] - a[1]);
      for (const [i] of byFraction) { if (left > 0 && quota[i] < cap) { quota[i] += 1; left -= 1; } }
      remaining = left;
      active = [];
      break;
    }
    for (const i of over) { quota[i] = cap; remaining -= cap; }
    active = active.filter((i) => !over.includes(i));
  }
  // Nobody natural left to bowl the rest: the best remaining options step up.
  for (const limit of [Math.min(2, cap), cap]) {
    for (const i of spare) if (remaining > 0 && quota[i] < limit) { remaining -= limit - quota[i]; quota[i] = limit; }
  }
  return quota;
}

/** Overs per (bowler, phase): each bowler's typical overs spread over the phases he really bowled in, with every phase
 * summing to its number of overs (iterative proportional fitting, then controlled rounding). */
export function allocatePhases(quota, affinity, phaseOvers) {
  const n = quota.length;
  const x = quota.map((q, i) => affinity[i].map((a) => q * a));
  for (let round = 0; round < 60; round += 1) {
    for (let p = 0; p < 3; p += 1) {
      const column = x.reduce((t, row) => t + row[p], 0);
      if (column > 0) for (let i = 0; i < n; i += 1) x[i][p] *= phaseOvers[p] / column;
    }
    for (let i = 0; i < n; i += 1) {
      const row = x[i][0] + x[i][1] + x[i][2];
      if (row > 0) for (let p = 0; p < 3; p += 1) x[i][p] *= quota[i] / row;
    }
  }
  const y = x.map((row) => row.map(Math.floor));
  const rowLeft = quota.map((q, i) => q - y[i].reduce((a, b) => a + b, 0));
  const colLeft = phaseOvers.map((count, p) => count - y.reduce((t, row) => t + row[p], 0));
  const cells = [];
  x.forEach((row, i) => row.forEach((value, p) => cells.push([i, p, value - Math.floor(value)])));
  cells.sort((a, b) => b[2] - a[2]);
  for (const [i, p] of cells) if (rowLeft[i] > 0 && colLeft[p] > 0) { y[i][p] += 1; rowLeft[i] -= 1; colLeft[p] -= 1; }
  for (let i = 0; i < n; i += 1) {
    for (let p = 0; p < 3 && rowLeft[i] > 0; p += 1) { const take = Math.min(rowLeft[i], colLeft[p]); y[i][p] += take; rowLeft[i] -= take; colLeft[p] -= take; }
  }
  return y;
}

/** Limited overs: whole-over quotas follow what each bowler typically bowls and in which phases; overs are then
 * laid out so nobody bowls back to back. This keeps a simulated league's bowling mix equal to the real one. */
export function planOvers(env, team, overs) {
  const best = (i) => Math.max(...team.bq[i]);
  const order = team.players.map((_, i) => i).sort((a, b) => best(b) - best(a));
  const quota = allocateOvers(team.players.map((p) => p.overs), overs, env.maxOvers, order);
  const overList = [...Array(overs).keys()];
  const phaseOvers = [0, 1, 2].map((p) => overList.filter((o) => env.phaseOfOver(o) === p).length);
  const affinity = team.players.map((p) => {
    const total = p.phaseBalls.reduce((a, b) => a + b, 0);
    return p.phaseBalls.map((balls, k) => (balls + AFFINITY_PRIOR * env.mixBowl[k]) / (total + AFFINITY_PRIOR));
  });
  const left = allocatePhases(quota, affinity, phaseOvers);
  const plan = new Array(overs).fill(-1);
  let steps = 0;
  const place = (over, relaxed) => {
    if (over === overs) return true;
    if (++steps > 20000) return false;
    const phase = env.phaseOfOver(over);
    const options = order.filter((i) => left[i][phase] > 0 && (relaxed || plan[over - 1] !== i))
      .sort((a, b) => left[b][phase] - left[a][phase] || team.bq[b][phase] - team.bq[a][phase]);
    for (const i of options) {
      plan[over] = i;
      left[i][phase] -= 1;
      if (place(over + 1, relaxed)) return true;
      left[i][phase] += 1;
      plan[over] = -1;
    }
    return false;
  };
  if (!place(0, false)) {
    const fresh = allocatePhases(quota, affinity, phaseOvers);
    fresh.forEach((row, i) => { left[i] = row; });
    plan.fill(-1);
    steps = 0;
    place(0, true);
  }
  return plan;
}

/** Tests: the best fresh bowler each over (no back-to-back overs, part-timers only as relief). */
function testBowlerPicker(team, env) {
  const recent = team.players.map(() => []);
  let last = -1;
  return (over) => {
    if (over === 0) { recent.forEach((list) => { list.length = 0; }); last = -1; }
    const phase = env.phaseOfOver(over);
    let pick = -1, top = -Infinity;
    team.players.forEach((p, i) => {
      if (i === last || p.level === 0) return;
      const fatigue = recent[i].filter((o) => over - o <= 12).length;
      const score = team.bq[i][phase] - 0.012 * fatigue - (p.level < 1 ? 0.07 : 0);
      if (score > top) { top = score; pick = i; }
    });
    if (pick < 0) {
      team.players.forEach((_, i) => { if (i !== last && team.bq[i][phase] > top) { top = team.bq[i][phase]; pick = i; } });
    }
    recent[pick].push(over);
    last = pick;
    return pick;
  };
}

// ---------------------------------------------------------------------------------------------
// Innings
// ---------------------------------------------------------------------------------------------
function emptyInnings(bat, bowl, order) {
  return {
    bat, bowl, order, runs: 0, wkts: 0, balls: 0, extras: { wd: 0, nb: 0, lb: 0 }, batted: Math.min(2, order.length), end: "", target: null, fow: [],
    batRuns: new Int16Array(11), batBalls: new Int16Array(11), bat4: new Int8Array(11), bat6: new Int8Array(11),
    outKind: new Int8Array(11).fill(-1), outBowler: new Int8Array(11).fill(-1), outFielder: new Int8Array(11).fill(-1),
    bowlBalls: new Int16Array(11), bowlRuns: new Int16Array(11), bowlWkts: new Int8Array(11), bowlMaidens: new Int8Array(11),
    bowlWd: new Int8Array(11), bowlNb: new Int8Array(11), bowlDots: new Int16Array(11),
  };
}

function fielderFor(rng, bowlTeam, bowler, stumping) {
  if (stumping) return bowlTeam.keeper;
  const weights = bowlTeam.players.map((_, i) => (i === bowler ? 0 : i === bowlTeam.keeper ? 2.5 : 1));
  let pick = rng() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < weights.length; i += 1) { pick -= weights[i]; if (pick < 0) return i; }
  return weights.length - 1;
}

/**
 * One innings. params: { maxBalls, target, wickets = 10, plan | pick(over), aggression(state) -> number,
 * declare(state) -> boolean, phaseFixed, order }. Callbacks get { runs, wkts, balls, over }.
 */
export function playInnings(env, rng, batTeam, bowlTeam, params) {
  const order = params.order || batTeam.players.map((_, i) => i);
  const inn = emptyInnings(batTeam, bowlTeam, order);
  const maxWickets = params.wickets ?? 10;
  inn.target = params.target ?? null;
  let striker = 0, non = 1, next = 2, over = 0;
  const state = { runs: 0, wkts: 0, balls: 0, over: 0 };
  const sync = () => { state.runs = inn.runs; state.wkts = inn.wkts; state.balls = inn.balls; state.over = over; };
  const batterOf = (slot) => batTeam.players[order[slot]];
  const arrive = () => { next += 1; inn.batted = Math.max(inn.batted, next); return next - 1; };

  outer: while (inn.balls < params.maxBalls && inn.wkts < maxWickets) {
    const bowlerIdx = params.plan ? params.plan[over] : params.pick(over);
    const bowler = bowlTeam.players[bowlerIdx];
    const phase = params.phaseFixed ?? env.phaseOfOver(over);
    let legalInOver = 0, conceded = 0;
    while (legalInOver < 6 && inn.balls < params.maxBalls && inn.wkts < maxWickets) {
      let level = NEUTRAL;
      if (params.aggression) { sync(); level = levelFor(params.aggression(state)); }
      const cum = cumulative(env, batterOf(striker), bowler, phase, level, Math.min(2, Math.floor(inn.wkts / 3)), params.worn ? 1 : 0);
      const roll = rng();
      let o = 0;
      while (o < 8 && roll >= cum[o]) o += 1;
      if (o >= WIDE) {
        inn.runs += 1; conceded += 1; inn.bowlRuns[bowlerIdx] += 1;
        if (env.stats) env.stats.runs[phase] += 1;
        if (o === WIDE) { inn.extras.wd += 1; inn.bowlWd[bowlerIdx] += 1; } else { inn.extras.nb += 1; inn.bowlNb[bowlerIdx] += 1; }
        if (inn.target != null && inn.runs >= inn.target) { inn.end = "target"; break outer; }
        continue;
      }
      inn.balls += 1; legalInOver += 1;
      inn.bowlBalls[bowlerIdx] += 1;
      const sIdx = order[striker];
      inn.batBalls[sIdx] += 1;
      const tally = env.stats;
      if (tally) {
        tally.balls[phase] += 1; tally.legal += 1;
        if (tally.idx) for (let k = 0; k < 7; k += 1) { tally.idx.bat[phase * 7 + k] += batterOf(striker).bat[phase * 7 + k]; tally.idx.bowl[phase * 7 + k] += bowler.bowl[phase * 7 + k]; }
      }
      let swap = false;
      if (o === 6) {
        const roll2 = rng();
        let kind = 0, acc = env.dk[0];
        while (kind < env.dk.length - 1 && roll2 >= acc) { kind += 1; acc += env.dk[kind]; }
        const name = DISMISSALS[kind];
        inn.outKind[sIdx] = kind;
        inn.outBowler[sIdx] = bowlerIdx;
        inn.outFielder[sIdx] = name === "c&b" ? bowlerIdx : name === "ct" || name === "st" ? fielderFor(rng, bowlTeam, bowlerIdx, name === "st") : -1;
        inn.wkts += 1;
        inn.bowlWkts[bowlerIdx] += 1;
        inn.fow.push({ w: inn.wkts, runs: inn.runs, balls: inn.balls, bat: sIdx });
        if (tally) { tally.wkts += 1; tally.wktsPhase[phase] += 1; }
        if (inn.wkts < maxWickets) striker = arrive();
      } else {
        const runs = OUTCOME_RUNS[o];
        inn.runs += runs; inn.batRuns[sIdx] += runs;
        inn.bowlRuns[bowlerIdx] += runs; conceded += runs;
        if (runs === 4) inn.bat4[sIdx] += 1;
        if (runs === 6) inn.bat6[sIdx] += 1;
        if (runs === 0) inn.bowlDots[bowlerIdx] += 1;
        if (tally) { tally.runs[phase] += runs; if (runs === 0) tally.dots += 1; if (runs >= 4) tally.boundaries += 1; if (runs === 6) tally.sixes += 1; }
        swap = runs % 2 === 1;
        if (runs === 0 && rng() < env.lx[phase]) {
          const roll3 = rng();
          const extra = roll3 < env.xr[0] ? 1 : roll3 < env.xr[0] + env.xr[1] ? 2 : 4;
          inn.runs += extra; inn.extras.lb += extra;
          if (tally) tally.runs[phase] += extra;
          if (extra % 2 === 1) swap = true;
        }
        if (rng() < env.ro[phase]) {
          const strikerOut = rng() < 0.5;
          const outIdx = order[strikerOut ? striker : non];
          inn.outKind[outIdx] = RUN_OUT;
          inn.outBowler[outIdx] = bowlerIdx;
          inn.outFielder[outIdx] = fielderFor(rng, bowlTeam, -1, false);
          inn.wkts += 1;
          inn.fow.push({ w: inn.wkts, runs: inn.runs, balls: inn.balls, bat: outIdx });
          if (tally) { tally.wkts += 1; tally.wktsPhase[phase] += 1; }
          if (inn.wkts < maxWickets) { if (strikerOut) striker = arrive(); else non = arrive(); }
        }
        if (swap) [striker, non] = [non, striker];
      }
      if (inn.target != null && inn.runs >= inn.target) { inn.end = "target"; break outer; }
    }
    if (legalInOver === 6 && conceded === 0) inn.bowlMaidens[bowlerIdx] += 1;
    [striker, non] = [non, striker];
    over += 1;
    sync();
    if (params.declare && params.declare(state)) { inn.end = "declared"; break; }
  }
  if (!inn.end) inn.end = inn.wkts >= maxWickets ? "allout" : "overs";
  return inn;
}

const HOW = { b: "b", lbw: "lbw b", "hit wicket": "hit wicket b" };

/** Rich scorecard object for the UI. */
export function scorecard(inn) {
  const batters = [];
  const didNotBat = [];
  inn.order.forEach((playerIdx, slot) => {
    const p = inn.bat.players[playerIdx];
    if (slot >= inn.batted) { didNotBat.push({ idx: playerIdx, name: p.name }); return; }
    const code = inn.outKind[playerIdx];
    let how = "not out";
    let kind = null;
    if (code >= 0) {
      kind = code === RUN_OUT ? "run out" : DISMISSALS[code];
      const bowler = inn.bowl.players[inn.outBowler[playerIdx]].name;
      const fielder = inn.outFielder[playerIdx] >= 0 ? inn.bowl.players[inn.outFielder[playerIdx]].name : "";
      how = kind === "ct" ? `c ${fielder} b ${bowler}` : kind === "st" ? `st ${fielder} b ${bowler}` : kind === "run out" ? `run out (${fielder})`
        : kind === "c&b" ? `c & b ${bowler}` : `${HOW[kind]} ${bowler}`;
    }
    batters.push({
      idx: playerIdx, pid: p.pid, name: p.name, runs: inn.batRuns[playerIdx], balls: inn.batBalls[playerIdx], fours: inn.bat4[playerIdx],
      sixes: inn.bat6[playerIdx], out: code >= 0, how, kind, sr: inn.batBalls[playerIdx] ? inn.batRuns[playerIdx] / inn.batBalls[playerIdx] * 100 : 0,
    });
  });
  const bowlers = [];
  inn.bowl.players.forEach((p, i) => {
    if (!inn.bowlBalls[i] && !inn.bowlWd[i] && !inn.bowlNb[i]) return;
    bowlers.push({
      idx: i, pid: p.pid, name: p.name, balls: inn.bowlBalls[i], overs: oversText(inn.bowlBalls[i]), maidens: inn.bowlMaidens[i], runs: inn.bowlRuns[i],
      wkts: inn.bowlWkts[i], wd: inn.bowlWd[i], nb: inn.bowlNb[i], dots: inn.bowlDots[i], econ: inn.bowlBalls[i] ? inn.bowlRuns[i] / (inn.bowlBalls[i] / 6) : 0,
    });
  });
  return {
    runs: inn.runs, wkts: inn.wkts, balls: inn.balls, overs: oversText(inn.balls), end: inn.end, target: inn.target, batters, didNotBat, bowlers,
    extras: { ...inn.extras, total: inn.extras.wd + inn.extras.nb + inn.extras.lb },
    fow: inn.fow.map((f) => ({ ...f, name: inn.bat.players[f.bat].name, overs: oversText(f.balls) })),
  };
}

/** Impact points for the player-of-the-match award, added per team side. */
function addPoints(points, inn, side) {
  const other = 1 - side;
  for (let i = 0; i < 11; i += 1) {
    const runs = inn.batRuns[i], balls = inn.batBalls[i];
    let value = runs + inn.bat4[i] * 0.5 + inn.bat6[i];
    if (balls >= 8) value += (runs / balls * 100 - 110) / 20;
    if (runs === 0 && inn.outKind[i] >= 0) value -= 2;
    points[side][i] += value;
    let bowling = inn.bowlWkts[i] * 22 + inn.bowlMaidens[i] * 4 + inn.bowlDots[i] * 0.25;
    if (inn.bowlBalls[i] >= 12) bowling += (8 - inn.bowlRuns[i] / (inn.bowlBalls[i] / 6)) * 1.5;
    points[other][i] += bowling;
    if (inn.outKind[i] >= 0 && inn.outFielder[i] >= 0) points[other][inn.outFielder[i]] += { 1: 7, 4: 6, 6: 8 }[inn.outKind[i]] || 0;
  }
}

function manOfTheMatch(points, side, teams) {
  let idx = 0;
  points[side].forEach((value, i) => { if (value > points[side][idx]) idx = i; });
  return { side, idx, name: teams[side].players[idx].name, pid: teams[side].players[idx].pid };
}

// ---------------------------------------------------------------------------------------------
// Matches
// ---------------------------------------------------------------------------------------------
function superOver(env, rng, teams, first) {
  const runs = [0, 0];
  let winner = null;
  for (let k = 0; k < 2; k += 1) {
    const side = k === 0 ? first : 1 - first;
    const bat = teams[side], bowl = teams[1 - side];
    const top = bat.players.map((_, i) => i).sort((a, b) => bat.players[b].batRating - bat.players[a].batRating).slice(0, 3);
    const bowlerIdx = bowl.players.map((_, i) => i).sort((a, b) => bowl.bq[b][2] - bowl.bq[a][2])[0];
    const order = [...top, ...bat.players.map((_, i) => i).filter((i) => !top.includes(i))];
    const inn = playInnings(env, rng, bat, bowl, { maxBalls: 6, wickets: 2, plan: [bowlerIdx], phaseFixed: 2, order, target: k === 1 ? runs[first] + 1 : null });
    runs[side] = inn.runs;
  }
  if (runs[0] !== runs[1]) winner = runs[0] > runs[1] ? 0 : 1;
  return { runs, winner };
}

/** Limited-overs match between two prepared teams. */
export function playLimited(env, rng, teams, { full = false, tossWinner } = {}) {
  const overs = env.overs;
  const toss = tossWinner ?? (rng() < 0.5 ? 0 : 1);
  const batFirst = rng() < env.tossBat ? toss : 1 - toss;
  const chasing = (target) => (state) => {
    const left = overs * 6 - state.balls;
    if (left <= 0) return 1;
    const required = (target - state.runs) * 6 / left;
    const par = env.parRpo[env.phaseOfOver(Math.floor(state.balls / 6))];
    const aggression = 1 + env.chaseK * (required / par - 1);
    return Math.min(2.2, Math.max(0.65, state.wkts >= 8 ? aggression * 0.85 : aggression));
  };
  const a = playInnings(env, rng, teams[batFirst], teams[1 - batFirst], { maxBalls: overs * 6, plan: teams[1 - batFirst].plan });
  const b = playInnings(env, rng, teams[1 - batFirst], teams[batFirst], { maxBalls: overs * 6, plan: teams[batFirst].plan, target: a.runs + 1, aggression: chasing(a.runs + 1) });
  const sides = [batFirst, 1 - batFirst];
  let winner, text;
  let tied = false;
  if (b.runs > a.runs) { winner = sides[1]; text = `${10 - b.wkts} wickets`; }
  else if (b.runs < a.runs) { winner = sides[0]; text = `${a.runs - b.runs} runs`; }
  else {
    tied = true;
    winner = null;
    for (let attempt = 0; attempt < 3 && winner === null; attempt += 1) winner = superOver(env, rng, teams, rng() < 0.5 ? 0 : 1).winner;
    if (winner === null) winner = rng() < 0.5 ? 0 : 1;
    text = "super over";
  }
  const points = [new Float64Array(11), new Float64Array(11)];
  addPoints(points, a, sides[0]);
  addPoints(points, b, sides[1]);
  const result = {
    winner, text, tie: tied, draw: false, toss: { winner: toss, decision: batFirst === toss ? "bat" : "field" }, batFirst, sides,
    mom: manOfTheMatch(points, winner, teams), innings: [a, b], points,
  };
  if (full) result.cards = [scorecard(a), scorecard(b)];
  return result;
}

/** Time lost to weather and light: often none, sometimes a lot. `scale` is tuned so draws match the real league. */
const lostOvers = (rng, scale) => (rng() < 0.45 ? 0 : Math.min(220, Math.round(-Math.log(1 - rng()) * 60 * scale)));

/** Minimum lead worth declaring on, falling as time runs out (interpolated: overs left -> lead). */
const LEAD_BY_TIME = [[100, 130], [120, 220], [150, 360], [190, 520], [260, 700]];
function minLead(left) {
  if (left <= LEAD_BY_TIME[0][0]) return LEAD_BY_TIME[0][1];
  for (let i = 1; i < LEAD_BY_TIME.length; i += 1) {
    const [high, lead] = LEAD_BY_TIME[i];
    if (left <= high) {
      const [low, base] = LEAD_BY_TIME[i - 1];
      return base + (lead - base) * (left - low) / (high - low);
    }
  }
  return 700;
}

/** Test match: up to four innings inside a 450-over budget (less any lost time). */
export function playTest(env, rng, teams, { full = false, tossWinner } = {}) {
  const toss = tossWinner ?? (rng() < 0.5 ? 0 : 1);
  const first = rng() < env.tossBat ? toss : 1 - toss;
  const second = 1 - first;
  let budget = (TEST_OVERS - lostOvers(rng, env.tune.lost)) * 6;
  const pickers = teams.map((team) => testBowlerPicker(team, env));
  const totals = [0, 0];
  const innings = [];
  const sides = [];
  const bat = (side, params) => {
    const inn = playInnings(env, rng, teams[side], teams[1 - side], { maxBalls: budget, pick: pickers[1 - side], ...params });
    budget -= inn.balls;
    totals[side] += inn.runs;
    innings.push(inn);
    sides.push(side);
    return inn;
  };
  const left = (state) => (budget - state.balls) / 6;
  const bigScore = (state) => state.runs >= 560 && left(state) <= 330;
  let result = null;
  let followOn = false;

  bat(first, { declare: bigScore });
  if (budget > 0) bat(second, { declare: bigScore });
  if (budget > 0) {
    const lead = totals[first] - totals[second];
    followOn = lead >= 200 && budget / 6 >= 140 && rng() < (lead >= 300 ? 0.55 : 0.3);
    const third = followOn ? second : first;
    const ahead = totals[third] - totals[1 - third];
    // A side still behind with the clock running down bats to save the match.
    const saving = (state) => (ahead + state.runs < 0 && left(state) < 190 ? 0.65 : 1);
    const inn3 = bat(third, { declare: (state) => ahead + state.runs >= minLead(left(state)), aggression: saving });
    if (budget <= 0 || inn3.end === "overs") result = { winner: null, text: "draw", kind: "draw" };
    else {
      const target = totals[third] - totals[1 - third] + 1;
      if (target <= 0) result = { winner: 1 - third, text: `an innings and ${totals[1 - third] - totals[third]} runs`, kind: "innings" };
      else {
        // Chasing: coast when it is easy, go for it when it is within reach, otherwise play for the draw.
        const chase = (state) => {
          const to = left(state);
          if (to <= 0) return 1;
          const required = (target - state.runs) / to;
          const inHand = 10 - state.wkts;
          let aggression;
          if (required <= 2.6) aggression = 1.12;
          else if (required <= 3.8 && inHand >= 6) aggression = 1 + (required - 2.6) * 0.08;
          else if (required <= 4.4 && inHand >= 8 && to > 30) aggression = 1.05;
          else aggression = 0.6;
          return inHand <= 3 ? Math.min(aggression, 0.7) : aggression;
        };
        const inn4 = bat(1 - third, { target, aggression: chase, worn: true });
        if (inn4.end === "target") result = { winner: 1 - third, text: `${10 - inn4.wkts} wickets`, kind: "wickets" };
        else if (inn4.end === "allout") {
          result = inn4.runs === target - 1 ? { winner: null, text: "tied", kind: "tie" } : { winner: third, text: `${target - 1 - inn4.runs} runs`, kind: "runs" };
        } else result = { winner: null, text: "draw", kind: "draw" };
      }
    }
  } else result = { winner: null, text: "draw", kind: "draw" };

  const points = [new Float64Array(11), new Float64Array(11)];
  innings.forEach((inn, i) => addPoints(points, inn, sides[i]));
  const best = result.winner ?? (totals[0] >= totals[1] ? 0 : 1);
  const out = {
    winner: result.winner, text: result.text, kind: result.kind, tie: result.kind === "tie", draw: result.kind === "draw", toss: { winner: toss, decision: first === toss ? "bat" : "field" },
    batFirst: first, followOn, sides, innings, totals, mom: manOfTheMatch(points, best, teams), points,
  };
  if (full) out.cards = innings.map(scorecard);
  return out;
}

export const playMatch = (env, rng, teams, options) => (env.overs ? playLimited(env, rng, teams, options) : playTest(env, rng, teams, options));
