// Turns the raw per-phase outcome counts in lib/dream/<competition>.json into ratings, prices and the
// probability indices used by the match engine. One implementation for the Explorer, Builder and simulator.

export const OUT = ["0", "1", "2", "3", "4", "6", "W"];
export const BAT_RUNS = [0, 1, 2, 3, 4, 6, 0];
const BOWL_RUNS = [0, 1, 2, 3, 4, 6, 0, 1, 1]; // wides and no-balls cost one run each
export const NBAT = 7;
export const NBOWL = 9;
const PH = 3;
export const IMG_PREFIX = "https://img1.hscicdn.com/image/upload/f_auto,t_ds_square_w_320,q_50/lsci/db/PICTURES/CMS/";

// k1: shrinkage in balls towards the player's bucket (bat, bowl); k2: phase shrinkage towards the player's overall rate;
// lambda: runs a wicket is worth; qual: balls for a card to be rated (bat, bowl); maxOvers: per-bowler cap.
export const CONFIG = {
  T20: { k1: [120, 150], k2: [50, 70], lambda: 22, qual: [150, 120], maxOvers: 4, overs: 20 },
  ODI: { k1: [180, 220], k2: [80, 100], lambda: 30, qual: [300, 240], maxOvers: 10, overs: 50 },
  Test: { k1: [300, 400], k2: [120, 160], lambda: 40, qual: [600, 800], maxOvers: null, overs: null },
};

const flat = (rows) => Float64Array.from(rows.flat(Infinity));
const sum = (values) => values.reduce((total, value) => total + value, 0);
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const REGRESS = 3; // matches of "typical" workload mixed into every card's balls-per-match
const WICKET_BY_BUCKET = [1, 0.85, 0.6, 0.35]; // share of a wicket's value lost when a batter from each position group is out
const BAT_BUCKETS = 4;

// Noisy outcomes (dismissals) need far more balls than frequent ones before an individual's rate means anything.
const KM_BAT = [1, 1, 1.5, 3, 1, 0.8, 5];
const KM_BOWL = [1, 1, 1.5, 3, 1, 0.8, 5, 2, 3];

/** Shrinks observed counts towards the player's bucket. O: observed counts, E: counts a league-average player would have,
 * P: counts the bucket (batting-position group or bowler type) average would have, all [phase][outcome] flattened; n: balls
 * per phase, N: total balls. The player's overall deviation from the bucket (shrunk by k1) is applied to the bucket's own
 * phase profile, and each phase then leans on that profile by k2 balls. Returns indices relative to the league (1 = average). */
export function shrink(O, E, P, n, N, k1, k2, width) {
  const multiplier = width === NBAT ? KM_BAT : KM_BOWL;
  const idx = new Float64Array(PH * width);
  for (let o = 0; o < width; o += 1) {
    let observed = 0, prior = 0;
    for (let p = 0; p < PH; p += 1) {
      observed += O[p * width + o];
      prior += P[p * width + o];
    }
    const scale = N > 0 ? k1 * multiplier[o] / N : Infinity;
    const delta = prior > 0 && N > 0 ? (observed + scale * prior) / (prior * (1 + scale)) : 1;
    for (let p = 0; p < PH; p += 1) {
      const at = p * width + o;
      const weight = n[p] / (n[p] + k2 * multiplier[o]);
      idx[at] = E[at] > 0 ? (weight * O[at] + (1 - weight) * delta * P[at]) / E[at] : 1;
    }
  }
  return idx;
}

function part(width) {
  return {
    O: new Float64Array(PH * width), E: new Float64Array(PH * width), P: new Float64Array(PH * width), mE: new Float64Array(PH * width),
    n: new Float64Array(PH), N: 0,
  };
}

function addCounts(target, counts, league, bucket, width, factor) {
  for (let p = 0; p < PH; p += 1) {
    let balls = 0;
    for (let o = 0; o < width; o += 1) balls += counts[p * width + o];
    target.n[p] += balls;
    target.N += balls;
    for (let o = 0; o < width; o += 1) {
      const at = p * width + o;
      target.O[at] += counts[at];
      target.E[at] += balls * league[at];
      target.P[at] += balls * bucket[at];
      if (factor) target.mE[at] += balls * league[at] * factor[at];
    }
  }
}

// Shrinkage forgives the one-off failures of players who were quickly dropped, so the league's average player would
// no longer reproduce the league's totals. This scales indices back so that ball-weighted averages equal 1.
const CALIBRATION_LIMITS = [0.8, 1.25];
function drift(tally, width) {
  const [implied, observed] = tally;
  return Float64Array.from(implied, (value, i) => (observed[i] > 0 && value > 0 ? clamp(value / observed[i], ...CALIBRATION_LIMITS) : 1));
}

const mix = (n, fallback) => {
  const total = sum(n);
  return total > 0 ? Array.from(n, (value) => value / total) : fallback;
};

function normalisePhases(counts, width) {
  const out = new Float64Array(PH * width);
  for (let p = 0; p < PH; p += 1) {
    const total = sum(Array.from(counts.slice(p * width, (p + 1) * width))) || 1;
    for (let o = 0; o < width; o += 1) out[p * width + o] = counts[p * width + o] / total;
  }
  return out;
}

function fieldIndex(names) {
  return Object.fromEntries(names.map((name, i) => [name, i]));
}

const ratio = (a, b) => (b > 0 ? a / b : null);

export const imgUrl = (suffix) => (suffix ? (/^https?:/.test(suffix) ? suffix : IMG_PREFIX + suffix) : null);

/** Batting line from the raw stat array (fields: inns,no,runs,balls,hs,hsno,fours,sixes,fifties,hundreds,ducks). */
export function battingLine(stats) {
  if (!stats) return null;
  const outs = stats.inns - stats.no;
  return { ...stats, outs, avg: ratio(stats.runs, outs), sr: stats.balls ? stats.runs / stats.balls * 100 : null, bpb: ratio(stats.balls, stats.fours + stats.sixes) };
}

export function formatOvers(balls) {
  return `${Math.floor(balls / 6)}${balls % 6 ? `.${balls % 6}` : ""}`;
}

export function bowlingLine(stats, counts) {
  if (!stats) return null;
  return {
    ...stats, overs: formatOvers(stats.balls), econ: stats.balls ? stats.runs / (stats.balls / 6) : null,
    avg: ratio(stats.runs, stats.wkts), sr: ratio(stats.balls, stats.wkts), best: stats.wkts || stats.bbw ? `${stats.bbw}/${stats.bbr}` : "-",
    dots: counts ? Array.from({ length: PH }, (_, p) => counts[p * NBOWL]).reduce((a, b) => a + b, 0) : null,
    wides: counts ? Array.from({ length: PH }, (_, p) => counts[p * NBOWL + 7]).reduce((a, b) => a + b, 0) : null,
    noballs: counts ? Array.from({ length: PH }, (_, p) => counts[p * NBOWL + 8]).reduce((a, b) => a + b, 0) : null,
  };
}

/** Runs, balls, outs and boundaries per phase from the outcome counts (approximate: ignores no-ball deliveries). */
export function phaseSplits(card) {
  const rows = [];
  for (let p = 0; p < PH; p += 1) {
    const bat = card.counts.b, bowl = card.counts.w;
    const batBalls = bat ? Array.from({ length: NBAT }, (_, o) => bat[p * NBAT + o]).reduce((a, b) => a + b, 0) : 0;
    const batRuns = bat ? BAT_RUNS.reduce((total, runs, o) => total + runs * bat[p * NBAT + o], 0) : 0;
    const bowlBalls = bowl ? Array.from({ length: 7 }, (_, o) => bowl[p * NBOWL + o]).reduce((a, b) => a + b, 0) : 0;
    const bowlRuns = bowl ? BOWL_RUNS.reduce((total, runs, o) => total + runs * bowl[p * NBOWL + o], 0) : 0;
    rows.push({
      phase: p, batBalls, batRuns, batOuts: bat ? bat[p * NBAT + 6] : 0, batSr: ratio(batRuns, batBalls) == null ? null : batRuns / batBalls * 100,
      bowlBalls, bowlRuns, bowlWkts: bowl ? bowl[p * NBOWL + 6] : 0, econ: bowlBalls ? bowlRuns / (bowlBalls / 6) : null,
    });
  }
  return rows;
}

function percentileScale(values) {
  const sorted = Float64Array.from(values).sort();
  const n = sorted.length;
  return (x) => {
    if (!n) return 50;
    let low = 0, high = n;
    while (low < high) { const mid = (low + high) >> 1; if (sorted[mid] < x) low = mid + 1; else high = mid; }
    const first = low;
    high = n;
    while (low < high) { const mid = (low + high) >> 1; if (sorted[mid] <= x) low = mid + 1; else high = mid; }
    const fraction = n > 1 ? ((first + low - 1) / 2) / (n - 1) : 0.5;
    return clamp(Math.round(1 + 98 * fraction), 1, 99);
  };
}

export const priceOf = (ovr) => Math.round(1 + 19 * ((clamp(ovr, 1, 99) - 1) / 98) ** 2.2);

const meter = (value, low, high) => Math.round(99 * clamp((value - low) / (high - low), 0, 1));

/**
 * @param {object} data parsed lib/dream/<competition>.json
 */
export function buildModel(data) {
  const cfg = CONFIG[data.format];
  const S = fieldIndex(data.fields.s), X = fieldIndex(data.fields.x), F = fieldIndex(data.fields.f);
  const years = Object.keys(data.seasons).map(Number).sort((a, b) => a - b);

  const bases = {};
  for (const year of years) {
    const base = data.seasons[year].base;
    bases[year] = { Lb: flat(base.lb), Lw: flat(base.lw), Pb: base.pb.map(flat), Pw: base.pw.map(flat) };
    bases[year].Ib = bases[year].Pb.map((bucket) => bucket.map((value, i) => value / bases[year].Lb[i]));
    bases[year].Iw = bases[year].Pw.map((bucket) => bucket.map((value, i) => value / bases[year].Lw[i]));
  }
  const poolBat = new Float64Array(PH * NBAT), poolBowl = new Float64Array(PH * NBOWL);
  // Typical balls per match for each role bucket: workloads are regressed towards these so one-match cards stay sane.
  const typical = { bat: [[0, 0], [0, 0], [0, 0], [0, 0]], bowl: [[0, 0], [0, 0]] };
  for (const raw of Object.values(data.cards)) {
    if (raw.b) {
      raw.b.forEach((count, i) => { poolBat[i] += count; });
      const slot = typical.bat[raw.k % BAT_BUCKETS];
      slot[0] += sum(raw.b);
      slot[1] += Math.max(raw.m, 1);
    }
    if (raw.w) {
      raw.w.forEach((count, i) => { poolBowl[i] += count; });
      const slot = typical.bowl[Math.floor(raw.k / BAT_BUCKETS)];
      slot[0] += sum(raw.w);
      slot[1] += Math.max(raw.m, 1);
    }
  }
  const typicalBat = typical.bat.map(([balls, matches]) => (matches ? balls / matches : 0));
  const typicalBowl = typical.bowl.map(([balls, matches]) => (matches ? balls / matches : 0));
  const refBat = normalisePhases(poolBat, NBAT), refBowl = normalisePhases(poolBowl, NBOWL);
  const phaseShare = (pool, width) => {
    const n = Array.from({ length: PH }, (_, p) => sum(Array.from(pool.slice(p * width, (p + 1) * width))));
    return mix(n, [0.3, 0.5, 0.2]);
  };
  const mixBat = phaseShare(poolBat, NBAT), mixBowl = phaseShare(poolBowl, NBOWL);

  const players = {};
  for (const [id, p] of Object.entries(data.players)) {
    // Cricsheet marks namesakes "Name (3)"; players are told apart by team and season, so the marker is noise on screen.
    const name = p.n.replace(/ \(\d+\)$/, "");
    players[id] = { id, name, full: p.f || name, country: p.c || "", role: p.r, hand: p.h || "", style: p.bs || "", img: imgUrl(p.img) };
  }

  const netBat = (idx, weights, scale = 1) => {
    let net = 0;
    for (let p = 0; p < PH; p += 1) {
      if (!weights[p]) continue;
      let total = 0, runs = 0, wicket = 0;
      for (let o = 0; o < NBAT; o += 1) {
        const q = refBat[p * NBAT + o] * (idx ? idx[p * NBAT + o] : 1);
        total += q;
        runs += BAT_RUNS[o] * q;
        if (o === 6) wicket = q;
      }
      net += weights[p] * (runs - cfg.lambda * scale * wicket) / total;
    }
    return net;
  };
  const netBowl = (idx, weights) => {
    let net = 0;
    for (let p = 0; p < PH; p += 1) {
      if (!weights[p]) continue;
      let legal = 0, runs = 0, wicket = 0;
      for (let o = 0; o < NBOWL; o += 1) {
        const q = refBowl[p * NBOWL + o] * (idx ? idx[p * NBOWL + o] : 1);
        runs += BOWL_RUNS[o] * q;
        if (o < NBAT) legal += q;
        if (o === 6) wicket = q;
      }
      net += weights[p] * (cfg.lambda * wicket - runs) / legal;
    }
    return net;
  };

  const traitsOf = (card) => {
    const traits = {};
    if (card.idxBat && card.bat) {
      const idx = card.idxBat;
      const rate = (o) => mixBat.reduce((total, weight, p) => total + weight * refBat[p * NBAT + o] * idx[p * NBAT + o], 0);
      const base = (o) => mixBat.reduce((total, weight, p) => total + weight * refBat[p * NBAT + o], 0);
      traits.power = meter((rate(4) + rate(5)) / (base(4) + base(5)), 0.6, 1.7);
      traits.consistency = meter(base(6) / rate(6), 0.6, 1.5);
      const runRate = (p) => BAT_RUNS.reduce((total, runs, o) => total + runs * refBat[p * NBAT + o] * idx[p * NBAT + o], 0) / BAT_RUNS.reduce((total, runs, o) => total + runs * refBat[p * NBAT + o], 0);
      traits.powerplay = meter(runRate(0), 0.7, 1.5);
      traits.death = meter(runRate(2), 0.7, 1.5);
    }
    if (card.idxBowl && card.bowl) {
      const idx = card.idxBowl;
      const wicket = mixBowl.reduce((total, weight, p) => total + weight * idx[p * NBOWL + 6], 0);
      const cost = (weights) => {
        let runs = 0, runs0 = 0;
        weights.forEach((weight, p) => {
          for (let o = 0; o < NBOWL; o += 1) { runs += weight * BOWL_RUNS[o] * refBowl[p * NBOWL + o] * idx[p * NBOWL + o]; runs0 += weight * BOWL_RUNS[o] * refBowl[p * NBOWL + o]; }
        });
        return runs0 / runs;
      };
      traits.economy = meter(cost(mixBowl), 0.7, 1.4);
      traits.wickets = meter(wicket, 0.5, 1.7);
    }
    return traits;
  };

  /** Builds a card from accumulated parts. mBat / mBowl are the league-drift factors for the card's season(s). */
  const finish = (id, pid, year, acc, mBat, mBowl) => {
    const card = {
      id, pid, year, m: acc.m, pm: acc.pm, pos: acc.pos || null, k: acc.k,
      bat: battingLine(acc.s), bowl: null, field: acc.f, counts: { b: acc.bat.N ? acc.batCounts : null, w: acc.bowl.N ? acc.bowlCounts : null },
      idxBat: null, idxBowl: null, ballsBat: acc.bat.N, ballsBowl: acc.bowl.N,
    };
    card.bowl = bowlingLine(acc.x, card.counts.w);
    const batMix = mix(acc.bat.n, mixBat), bowlMix = mix(acc.bowl.n, mixBowl);
    card.idxBat = indices(acc.bat.N ? acc.bat : acc.defaultBat, acc.bat.N, 0, NBAT, mBat);
    card.idxBowl = indices(acc.bowl.N ? acc.bowl : acc.defaultBowl, acc.bowl.N, 1, NBOWL, mBowl);
    card.rawBat = 100 * netBat(card.idxBat, mixBat);
    card.rawBowl = 100 * netBowl(card.idxBowl, mixBowl);
    // Value: runs above an average player in the same role, per match (workload regressed to the role's typical).
    // A dismissal costs less lower down the order, so the batting penalty scales with the batting bucket.
    const matches = Math.max(card.m, 1);
    const above = (list, net, idx, ownMix) => {
      const weight = sum(list.map((entry) => entry.w));
      return weight ? sum(list.map((entry) => entry.w * (net(idx, ownMix, entry.scale) - net(entry.idx, ownMix, entry.scale)))) / matches : 0;
    };
    card.valueBat = acc.bat.N ? above(acc.batBuckets, netBat, card.idxBat, batMix) : 0;
    card.valueBowl = acc.bowl.N ? above(acc.bowlBuckets, netBowl, card.idxBowl, bowlMix) : 0;
    card.value = card.valueBat + card.valueBowl;
    const workload = acc.x ? acc.x.balls / matches : 0;
    card.level = workload >= data.mainBalls ? 1 : workload >= data.mainBalls / 4 ? 0.5 : 0;
    card.bowlOvers = workload / 6; // typical overs per match: the engine shares overs out in this proportion
    // Overs a captain can give him: what he typically bowls, rounded up, within the per-bowler cap (used by the XI rules).
    card.capacity = cfg.maxOvers && card.level ? Math.min(cfg.maxOvers, Math.max(1, Math.ceil(workload / 6))) : 0;
    card.qualified = { bat: acc.bat.N >= cfg.qual[0], bowl: acc.bowl.N >= cfg.qual[1] };
    card.limited = !card.qualified.bat && !card.qualified.bowl;
    return card;
  };

  const emptyAcc = () => ({
    m: 0, pm: 0, pos: 0, k: 0, bat: part(NBAT), bowl: part(NBOWL), s: null, x: null, f: { ct: 0, st: 0, ro: 0 },
    batCounts: new Int32Array(PH * NBAT), bowlCounts: new Int32Array(PH * NBOWL), posWeight: 0, defaultBat: null, defaultBowl: null,
    batBuckets: [], bowlBuckets: [],
  });
  const defaultPart = (width, league, bucket, shares) => {
    const target = part(width);
    for (let p = 0; p < PH; p += 1) {
      for (let o = 0; o < width; o += 1) {
        target.E[p * width + o] = shares[p] * league[p * width + o];
        target.P[p * width + o] = shares[p] * bucket[p * width + o];
      }
    }
    return target;
  };

  const statsOf = (array, index) => (array ? Object.fromEntries(Object.entries(index).map(([name, at]) => [name, array[at]])) : null);

  /** Shrunk indices for one side of a card; `factor` (league drift) divides them back to ball-weighted mean 1. */
  const indices = (source, N, side, width, factor) => {
    const idx = shrink(source.O, source.E, source.P, source.n, N, cfg.k1[side], cfg.k2[side], width);
    return factor ? idx.map((value, i) => value / factor[i]) : idx;
  };

  /** Accumulates a raw season card into `acc` (season cards pass a fresh acc; careers reuse one across seasons). */
  const absorb = (acc, raw, year, drifts) => {
    const base = bases[year];
    const batBucket = raw.k % BAT_BUCKETS, bowlBucket = Math.floor(raw.k / BAT_BUCKETS);
    acc.m += raw.m;
    acc.pm += raw.pm || 0;
    if (raw.o) { acc.pos += raw.o * raw.m; acc.posWeight += raw.m; }
    if (raw.b) {
      addCounts(acc.bat, raw.b, base.Lb, base.Pb[batBucket], NBAT, drifts?.bat);
      raw.b.forEach((count, i) => { acc.batCounts[i] += count; });
      const matches = Math.max(raw.m, 1);
      acc.batBuckets.push({ w: matches * (sum(raw.b) + REGRESS * typicalBat[batBucket]) / (matches + REGRESS), idx: base.Ib[batBucket], scale: WICKET_BY_BUCKET[batBucket] });
    }
    if (raw.w) {
      addCounts(acc.bowl, raw.w, base.Lw, base.Pw[bowlBucket], NBOWL, drifts?.bowl);
      raw.w.forEach((count, i) => { acc.bowlCounts[i] += count; });
      const matches = Math.max(raw.m, 1);
      acc.bowlBuckets.push({ w: matches * (sum(raw.w) + REGRESS * typicalBowl[bowlBucket]) / (matches + REGRESS), idx: base.Iw[bowlBucket] });
    }
    if (raw.s) acc.s = mergeBat(acc.s, statsOf(raw.s, S));
    if (raw.x) acc.x = mergeBowl(acc.x, statsOf(raw.x, X));
    if (raw.f) { acc.f.ct += raw.f[F.ct]; acc.f.st += raw.f[F.st]; acc.f.ro += raw.f[F.ro]; }
    acc.k = raw.k;
    acc.defaultBat = acc.defaultBat || defaultPart(NBAT, base.Lb, base.Pb[batBucket], mixBat);
    acc.defaultBowl = acc.defaultBowl || defaultPart(NBOWL, base.Lw, base.Pw[bowlBucket], mixBowl);
  };

  // Pass 1: raw indices for every season card, to measure how far shrinkage drifts each season's league totals.
  const accs = new Map();
  const tallies = {};
  for (const [key, raw] of Object.entries(data.cards)) {
    const year = Number(key.split(":")[1]);
    const acc = emptyAcc();
    absorb(acc, raw, year);
    accs.set(key, acc);
    const tally = tallies[year] || (tallies[year] = { bat: [new Float64Array(PH * NBAT), new Float64Array(PH * NBAT)], bowl: [new Float64Array(PH * NBOWL), new Float64Array(PH * NBOWL)] });
    for (const [side, width, league, own] of [["bat", NBAT, bases[year].Lb, acc.bat], ["bowl", NBOWL, bases[year].Lw, acc.bowl]]) {
      if (!own.N) continue;
      const idx = shrink(own.O, own.E, own.P, own.n, own.N, cfg.k1[side === "bat" ? 0 : 1], cfg.k2[side === "bat" ? 0 : 1], width);
      for (let p = 0; p < PH; p += 1) {
        for (let o = 0; o < width; o += 1) {
          tally[side][0][p * width + o] += own.n[p] * league[p * width + o] * idx[p * width + o];
          tally[side][1][p * width + o] += own.O[p * width + o];
        }
      }
    }
  }
  const drifts = Object.fromEntries(Object.entries(tallies).map(([year, tally]) => [year, { bat: drift(tally.bat, NBAT), bowl: drift(tally.bowl, NBOWL) }]));

  const cards = new Map();
  const byPlayer = new Map();
  const bySeason = new Map();
  for (const [key, acc] of accs) {
    const [pid, year] = key.split(":");
    acc.pos = acc.posWeight ? acc.pos / acc.posWeight : 0;
    const card = finish(key, pid, Number(year), acc, drifts[year].bat, drifts[year].bowl);
    cards.set(key, card);
    if (!byPlayer.has(pid)) byPlayer.set(pid, []);
    byPlayer.get(pid).push(card);
    if (!bySeason.has(card.year)) bySeason.set(card.year, []);
    bySeason.get(card.year).push(card);
  }

  // Careers: sum the player's seasons (expected counts use each season's own league rates and drift).
  const careers = new Map();
  for (const [pid, list] of byPlayer) {
    const acc = emptyAcc();
    for (const season of list.sort((a, b) => a.year - b.year)) absorb(acc, data.cards[season.id], season.year, drifts[season.year]);
    acc.pos = acc.posWeight ? acc.pos / acc.posWeight : 0;
    const average = (own) => Float64Array.from(own.E, (expected, i) => (expected > 0 ? own.mE[i] / expected : 1));
    const career = finish(`${pid}:career`, pid, "career", acc, average(acc.bat), average(acc.bowl));
    career.seasons = list.length;
    careers.set(pid, career);
    cards.set(career.id, career);
  }

  // Ratings: percentile scales come from season cards so careers land on the same scale.
  const seasonCards = [...cards.values()].filter((card) => card.year !== "career");
  const batScale = percentileScale(seasonCards.filter((c) => c.qualified.bat).map((c) => c.rawBat));
  const bowlScale = percentileScale(seasonCards.filter((c) => c.qualified.bowl).map((c) => c.rawBowl));
  const ovrScale = percentileScale(seasonCards.filter((c) => !c.limited).map((c) => c.value));
  for (const card of cards.values()) {
    card.rating = { bat: batScale(card.rawBat), bowl: bowlScale(card.rawBowl), ovr: ovrScale(card.value) };
    card.price = priceOf(card.rating.ovr);
    card.traits = traitsOf(card);
    card.player = players[card.pid];
  }

  const teamName = (key, year) => {
    const team = data.teams[key];
    if (!team) return key;
    let name = team.n;
    for (const [from, value] of Object.entries(team.names).sort((a, b) => a[0] - b[0])) if (Number(from) <= year) name = value;
    return name;
  };
  const playableYears = years.filter((year) => data.seasons[year].ok);

  return {
    id: data.id, data, cfg, format: data.format, kind: data.kind, gender: data.gender, label: data.label, short: data.short,
    years, playableYears, players, cards, careers, byPlayer, bySeason, bases, refBat, refBowl, mixBat, mixBowl,
    teamName, season: (year) => data.seasons[year],
    teamKeys: Object.keys(data.teams),
    teamCode: (key) => data.teams[key]?.c || key.toUpperCase().slice(0, 3),
    /** Matches this player captained (IPL/WPL games, or Tests/ODIs/T20Is), from Wikipedia's captain lists. */
    captained: (pid) => data.captains?.[pid] || 0,
    card: (id) => cards.get(id) || null,
    seasonCards: (year) => bySeason.get(Number(year)) || [],
    playerCards: (pid) => (byPlayer.get(pid) || []).slice().sort((a, b) => a.year - b.year),
    roster: (team, year) => (data.rosters[`${team}:${year}`] || []).map(([pid, apps, pos]) => ({ pid, apps, pos: pos / 10, card: cards.get(`${pid}:${year}`) })).filter((entry) => entry.card),
  };
}

function mergeBat(a, b) {
  if (!a) return { ...b };
  const best = b.hs > a.hs || (b.hs === a.hs && b.hsno > a.hsno) ? b : a;
  const out = {};
  for (const key of Object.keys(a)) out[key] = a[key] + b[key];
  out.hs = best.hs;
  out.hsno = best.hsno;
  return out;
}

function mergeBowl(a, b) {
  if (!a) return { ...b };
  const best = b.bbw > a.bbw || (b.bbw === a.bbw && b.bbr < a.bbr) ? b : a;
  const out = {};
  for (const key of Object.keys(a)) out[key] = a[key] + b[key];
  out.bbw = best.bbw;
  out.bbr = best.bbr;
  return out;
}
