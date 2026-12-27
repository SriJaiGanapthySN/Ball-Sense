// Spin draft: every spin lands on a random team and season, you take one of its 15 most-used players, and after eleven
// spins the XI is complete. Picks are checked so a legal XI (keeper, batters, bowlers, overseas limit) stays reachable.
// The spins come by themselves and a pick is final; a team plays one season, then the next draft starts from scratch.
import { rulesFor, summarise } from "./dreamRules.js";

export const SQUAD_SIZE = 15;
const LABELS = ["Opener", "Opener", "No. 3", "No. 4", "No. 5", "Finisher", "No. 7", "Bowler", "Bowler", "Bowler", "Bowler"];

/** Batting-order names for the 11 slots (Tests have no finisher). */
export const slotLabels = (format) => LABELS.map((label, i) => (i === 5 && format === "Test" ? "No. 6" : label));

/** The XI rules without the salary cap: the random spins are what keeps the draft fair. */
export const draftRules = (model) => ({ ...rulesFor(model), cap: Infinity, maxOvers: model.cfg.maxOvers || 0 });

/** The 15 most-used players of a team in a season, as that season's cards. */
export const squadFor = (model, team, year) => model.roster(team, year).slice(0, SQUAD_SIZE).map((entry) => entry.card);

const pools = new WeakMap();

/** Every team-season that can come up: playable years in which a side fielded a full XI (built once per model). */
export function spinPool(model) {
  if (!pools.has(model)) {
    const pool = [];
    for (const year of model.playableYears) {
      for (const team of model.season(year).teams) if (model.roster(team, year).length >= 11) pool.push({ team, year });
    }
    pools.set(model, pool);
  }
  return pools.get(model);
}

/** The free slot nearest to where the player usually bats (a bowler who never bats goes to the tail); -1 when full. */
export function slotFor(slots, card) {
  const want = Math.min(slots.length - 1, Math.max(0, Math.round(card.pos || (card.player.role === "BOWL" ? 9.5 : 6)) - 1));
  let best = -1;
  slots.forEach((taken, i) => {
    if (!taken && (best < 0 || Math.abs(i - want) < Math.abs(best - want))) best = i;
  });
  return best;
}

/**
 * Why this card cannot be drafted now, or null when it can. Besides duplicates and the overseas limit, a pick must leave
 * enough places to find the keeper, batters and bowlers still missing: a keeper also bats, and at most two all-rounders
 * may fill a batting and a bowling place at once.
 */
export function pickProblem(xi, card, rules) {
  if (xi.some((c) => c.pid === card.pid)) return "Already in your XI";
  const s = summarise([...xi, card], rules);
  if (rules.maxOverseas != null && s.overseas > rules.maxOverseas) return `Overseas limit reached (${rules.maxOverseas})`;
  const keeper = Math.max(0, rules.keepers - s.keepers);
  const batters = Math.max(0, Math.max(0, rules.batters - s.batters) - keeper);
  const byOvers = rules.capacity && rules.maxOvers ? Math.ceil(Math.max(0, rules.capacity - s.capacity) / rules.maxOvers) : 0;
  const bowlers = Math.max(Math.max(0, rules.options - s.options), byOvers);
  const places = keeper + batters + bowlers - Math.min(2, batters, bowlers);
  if (places <= rules.size - xi.length - 1) return null;
  return keeper >= batters && keeper >= bowlers ? "No room left for a keeper" : bowlers >= batters ? "You would be short of bowlers" : "You would be short of batters";
}

/** A random team-season (not spun before in this draft) with at least one pick that keeps the XI completable. */
export function spin(model, xi, rules, used = new Set(), rng = Math.random) {
  const pool = spinPool(model).filter(({ team, year }) => !used.has(`${team}:${year}`));
  for (let tries = 0; tries < 300 && pool.length; tries += 1) {
    const { team, year } = pool[Math.floor(rng() * pool.length)];
    const squad = squadFor(model, team, year);
    if (squad.some((card) => !pickProblem(xi, card, rules))) return { team, year, squad };
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Draft state: plain data ({ slots: 11 card ids or null, picks, spin, used, captain, run, game, name }), so it can sit in
// React state. `run` is the season this XI played (it freezes the XI); `game` counts fresh drafts so screens can reset with
// it; `name` is the team's name ("" shows DEFAULT_NAME) and, unlike the players, is kept when the next draft starts.
// ---------------------------------------------------------------------------------------------
export const DEFAULT_NAME = "My XI";
export const emptyDraft = (game = 0, name = "") => ({ slots: Array(11).fill(null), picks: [], spin: null, used: [], respins: 2, nextRespin: 0, captain: null, run: null, game, name });

/** The drafted cards in batting order. */
export const draftCards = (model, draft) => draft.slots.map((id) => (id ? model.card(id) : null)).filter(Boolean);

export const isComplete = (draft) => draft.slots.every(Boolean);

/** The spin landed on this team-season: its squad is on the table. */
export const canRespin = draft => Boolean(draft.spin && draft.respins > 0 && draft.picks.length >= draft.nextRespin);

export function withSpin(draft, { team, year }) {
  const key = `${team}:${year}`;
  if (isComplete(draft) || draft.used.includes(key) || (draft.spin && !canRespin(draft))) return draft;
  const next = { ...draft, spin: { team, year }, used: [...draft.used, key] };
  if (draft.spin) {
    next.respins -= 1;
    next.nextRespin = draft.picks.length + 2;
  }
  return next;
}

/** Takes a card from the current squad into its usual batting slot. A pick is final. */
export function draftPlayer(draft, card) {
  const slot = slotFor(draft.slots, card);
  if (!draft.spin || slot < 0) return draft;
  return { ...draft, slots: draft.slots.map((id, i) => (i === slot ? card.id : id)), picks: [...draft.picks, { ...draft.spin, pid: card.pid }], spin: null, captain: null };
}

/** Swaps a batting slot with its neighbour (an empty neighbour just moves the player). A team that has played its season is frozen. */
export function moveSlot(draft, index, step) {
  const to = index + step;
  if (draft.run || to < 0 || to >= draft.slots.length) return draft;
  const slots = draft.slots.slice();
  [slots[index], slots[to]] = [slots[to], slots[index]];
  return { ...draft, slots };
}

export const REEL_LENGTH = 34;
export const REEL_LAND = 28;

/** The team-seasons a spin scrolls past: random ones, with the real result at REEL_LAND (where the reel stops). */
export function reelStrip(model, found, rng = Math.random) {
  const pool = spinPool(model);
  const items = Array.from({ length: REEL_LENGTH }, () => pool[Math.floor(rng() * pool.length)]);
  items[REEL_LAND] = { team: found.team, year: found.year };
  return items;
}

/** Everyone in the XI, most experienced captain first (ties: higher rating). The first is the suggestion. */
export function captainCandidates(model, cards) {
  return cards
    .map((card) => ({ card, matches: model.captained(card.pid) }))
    .sort((a, b) => b.matches - a.matches || b.card.rating.ovr - a.card.rating.ovr)
    .map((entry, i) => ({ ...entry, suggested: i === 0 }));
}
