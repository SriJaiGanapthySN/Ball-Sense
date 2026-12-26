// XI rules: validation with structured errors, "usual XI" for real teams, one-person-one-team replacement,
// batting order and a cap-aware auto-pick. All limits live in rulesFor().
import leagues from "../../../data/leagues.json" with { type: "json" };

const CLUBS = { ...leagues, wpl: { home: "India", maxOverseas: 5 } };
const TOP_SEVEN = 7.5; // a "batter" bats in the top seven on average
// Total price cap per competition, calibrated so the best cap-legal XI wins roughly a third of simulated seasons
// (mean over the last five playable years: IPL 28%, WPL 38%, T20I 29%, ODI 29%, Test 35%). The spin draft does not
// use it (see draftRules in dreamDraft.js); it still bounds autoPick, which the engine tests use to build strong XIs.
export const CAPS = { ipl: 100, bbl: 100, sa20: 100, wpl: 72, t20i: 105, odi: 110, test: 100 };

export function rulesFor(model) {
  const club = CLUBS[model.id];
  return {
    size: 11, home: club?.home ?? null, maxOverseas: club?.maxOverseas ?? null, keepers: 1, batters: 6,
    options: model.format === "Test" ? 4 : 5, capacity: { T20: 20, ODI: 50, Test: 0 }[model.format], cap: CAPS[model.id],
  };
}

export const isOverseas = (card, rules) => rules.home != null && card.player.country !== rules.home;
export const isBatter = (card) => card.pos != null && card.pos <= TOP_SEVEN;

export function summarise(cards, rules) {
  return {
    count: cards.length, players: new Set(cards.map((c) => c.pid)).size, price: cards.reduce((t, c) => t + c.price, 0),
    overseas: rules.home ? cards.filter((c) => isOverseas(c, rules)).length : 0, keepers: cards.filter((c) => c.player.role === "WK").length,
    batters: cards.filter(isBatter).length, options: cards.filter((c) => c.level > 0).length, capacity: cards.reduce((t, c) => t + c.capacity, 0),
  };
}

/** Structured rule check: `checks` drive the chips in the builder, `errors` are plain sentences. */
export function validateXI(cards, rules) {
  const s = summarise(cards, rules);
  const checks = [
    { id: "size", label: "Players", value: s.count, limit: rules.size, ok: s.count === rules.size && s.players === s.count, text: `Pick exactly ${rules.size} different players.` },
    { id: "cap", label: "Cap", value: s.price, limit: rules.cap, ok: s.price <= rules.cap, text: `Total price ${s.price} is over the ${rules.cap} cap.` },
    { id: "keeper", label: "Keeper", value: s.keepers, limit: rules.keepers, ok: s.keepers >= rules.keepers, min: true, text: "Include a wicketkeeper." },
    { id: "batters", label: "Batters", value: s.batters, limit: rules.batters, ok: s.batters >= rules.batters, min: true, text: `Need at least ${rules.batters} players who bat in the top seven.` },
    { id: "bowling", label: "Bowlers", value: s.options, limit: rules.options, ok: s.options >= rules.options, min: true, text: `Need at least ${rules.options} bowling options.` },
  ];
  if (rules.maxOverseas != null) checks.push({ id: "overseas", label: "Overseas", value: s.overseas, limit: rules.maxOverseas, ok: s.overseas <= rules.maxOverseas, text: `At most ${rules.maxOverseas} overseas players.` });
  if (rules.capacity) checks.push({ id: "overs", label: "Overs", value: s.capacity, limit: rules.capacity, ok: s.capacity >= rules.capacity, min: true, text: `Your bowlers can cover only ${s.capacity} of ${rules.capacity} overs.` });
  const errors = checks.filter((check) => !check.ok).map((check) => check.text);
  return { ok: errors.length === 0, errors, checks, summary: s };
}

/** Default batting order: by average batting position, best OVR first on ties. */
export const orderXI = (cards) => cards.slice().sort((a, b) => (a.pos || 11) - (b.pos || 11) || b.rating.ovr - a.rating.ovr);

/** Adds a card without disturbing a hand-made batting order: before the first player who usually bats lower. */
export function insertCard(cards, card) {
  const at = cards.findIndex((c) => (c.pos || 11) > (card.pos || 11));
  return at < 0 ? [...cards, card] : [...cards.slice(0, at), card, ...cards.slice(at)];
}

/**
 * A real franchise's "usual XI": most-used roster players, repaired to hold a keeper, enough batting and bowling.
 * `exclude` holds player ids taken by the user's XI (one person, one team).
 */
export function usualXI(model, team, year, rules, exclude = new Set()) {
  const roster = model.roster(team, year).filter((entry) => !exclude.has(entry.pid));
  const season = model.seasonCards(year).filter((card) => !exclude.has(card.pid));
  let xi = roster.slice(0, rules.size).map((entry) => entry.card);
  const bench = [...roster.slice(rules.size).map((entry) => entry.card), ...season.filter((card) => !roster.some((e) => e.pid === card.pid)).sort((a, b) => b.rating.ovr - a.rating.ovr)];
  while (xi.length < rules.size && bench.length) xi.push(bench.shift());
  const protectedRole = (card) => card.player.role === "WK";
  // Swaps the least-used player who does not already satisfy `keeps` for the first bench player who does.
  const repair = (satisfied, wants, keeps) => {
    for (let guard = 0; guard < 6 && !satisfied(xi); guard += 1) {
      const incoming = bench.find((card) => wants(card) && !xi.some((x) => x.pid === card.pid));
      const out = [...xi].reverse().find((card) => !keeps(card) && !protectedRole(card));
      if (!incoming || !out) return;
      xi = xi.map((card) => (card === out ? incoming : card));
    }
  };
  if (!xi.some(protectedRole)) {
    const keeper = bench.find((card) => protectedRole(card));
    if (keeper) xi = xi.map((card, i) => (i === xi.length - 1 ? keeper : card));
  }
  repair((list) => summarise(list, rules).batters >= rules.batters, isBatter, (card) => isBatter(card));
  repair((list) => summarise(list, rules).options >= rules.options, (card) => card.level > 0, (card) => card.level > 0 || isBatter(card));
  if (rules.capacity) repair((list) => summarise(list, rules).capacity >= rules.capacity, (card) => card.capacity > 0, (card) => card.capacity > 0 || isBatter(card));
  return orderXI(xi);
}

/**
 * Cap-aware auto-pick: steepest-ascent swaps on (total value - penalties), starting from the best value per credit.
 * Rule shortfalls and cap overshoot cost more than any card can earn, so a legal XI wins whenever one exists. `locked`
 * cards stay in. Cards with little data count for half their value.
 */
export function autoPick(pool, rules, { locked = [] } = {}) {
  const best = new Map();
  const worth = (card) => (card.limited ? Math.min(card.value, card.value / 2) : card.value);
  for (const card of pool) if (!best.has(card.pid) || worth(card) > worth(best.get(card.pid))) best.set(card.pid, card);
  const lockedPids = new Set(locked.map((c) => c.pid));
  const candidates = [...best.values()].filter((card) => !lockedPids.has(card.pid));
  const room = rules.size - locked.length;
  const shortfall = (xi) => {
    const s = summarise(xi, rules);
    return Math.max(0, rules.keepers - s.keepers) + Math.max(0, rules.batters - s.batters) + Math.max(0, rules.options - s.options)
      + (rules.capacity ? Math.ceil(Math.max(0, rules.capacity - s.capacity) / 4) : 0) + (rules.maxOverseas != null ? Math.max(0, s.overseas - rules.maxOverseas) : 0);
  };
  const score = (xi) => xi.reduce((t, c) => t + worth(c), 0) - 40 * shortfall(xi) - 6 * Math.max(0, summarise(xi, rules).price - rules.cap);
  // Start: best value per credit, filling the cap.
  let chosen = [...candidates].sort((a, b) => worth(b) / (b.price + 2) - worth(a) / (a.price + 2)).slice(0, room);
  let xi = [...locked, ...chosen];
  let current = score(xi);
  for (let step = 0; step < 80; step += 1) {
    let move = null;
    for (let out = locked.length; out < xi.length; out += 1) {
      for (const incoming of candidates) {
        if (xi.includes(incoming)) continue;
        const attempt = xi.slice();
        attempt[out] = incoming;
        const value = score(attempt);
        if (value > current + 1e-9 && (!move || value > move.value)) move = { attempt, value };
      }
    }
    if (!move) break;
    xi = move.attempt;
    current = move.value;
  }
  return orderXI(xi);
}
