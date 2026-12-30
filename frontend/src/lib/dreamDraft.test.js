import assert from "node:assert/strict";
import test from "node:test";
import {
  captainCandidates, draftCards, draftPlayer, draftRules, emptyDraft, isComplete, moveSlot, pickProblem, REEL_LAND, REEL_LENGTH, reelStrip, slotFor, slotLabels, spin,
  spinPool, squadFor, SQUAD_SIZE, withSpin,
} from "./dreamDraft.js";
import { loadFixture } from "./dreamFixtures.js";
import { makeRng } from "./dreamMatch.js";
import { validateXI } from "./dreamRules.js";

const COMPETITIONS = ["ipl", "bbl", "sa20", "wpl", "t20i", "odi", "test"];

test("two replacement spins per XI with a full pick between them", () => {
  const deal = (draft, year) => withSpin(draft, { team: 'mi', year });
  const pick = draft => draftPlayer(draft, { id: draft.spin.year, pid: draft.spin.year, pos: 2 });
  let draft = deal(emptyDraft(), 2010);
  assert.equal(deal(draft, 2010), draft);
  draft = deal(draft, 2011);
  assert.equal(draft.respins, 1);
  assert.equal(draft.picks.length, 0);
  assert.equal(deal(draft, 2012), draft);
  draft = deal(pick(draft), 2012);
  assert.equal(deal(draft, 2013), draft);
  draft = deal(pick(draft), 2013);
  draft = deal(draft, 2014);
  assert.equal(draft.respins, 0);
  assert.equal(draft.used.length, 5);
  draft = deal(pick(deal(pick(draft), 2015)), 2016);
  assert.equal(deal(draft, 2017), draft);
  assert.equal(emptyDraft().respins, 2);
});

test("every spin lands on a full squad, and the pool has no repeats", () => {
  for (const id of COMPETITIONS) {
    const model = loadFixture(id);
    const pool = spinPool(model);
    assert.ok(pool.length >= 15, `${id} has ${pool.length} team-seasons`);
    assert.equal(new Set(pool.map((s) => `${s.team}:${s.year}`)).size, pool.length);
    for (const { team, year } of pool) {
      const squad = squadFor(model, team, year);
      assert.ok(squad.length >= 11 && squad.length <= SQUAD_SIZE, `${id} ${team} ${year}`);
      assert.ok(squad.every((card) => card.year === year), "cards are that season's cards");
    }
  }
});

test("a draft can always be completed: random and best-first drafters end with a legal XI, never stuck", () => {
  for (const id of COMPETITIONS) {
    const model = loadFixture(id);
    const rules = draftRules(model);
    for (const policy of ["random", "best", "worst"]) {
      for (let run = 0; run < 60; run += 1) {
        const rng = makeRng(`draft:${id}:${policy}:${run}`);
        const xi = [];
        const used = new Set();
        while (xi.length < rules.size) {
          const found = spin(model, xi, rules, used, rng);
          assert.ok(found, `${id} ${policy} run ${run}: stuck after ${xi.length} picks`);
          used.add(`${found.team}:${found.year}`);
          const legal = found.squad.filter((card) => !pickProblem(xi, card, rules));
          const pick = policy === "random" ? legal[Math.floor(rng() * legal.length)]
            : legal.slice().sort((a, b) => (policy === "best" ? b.rating.ovr - a.rating.ovr : a.rating.ovr - b.rating.ovr))[0];
          xi.push(pick);
        }
        const verdict = validateXI(xi, rules);
        assert.ok(verdict.ok, `${id} ${policy} run ${run}: ${verdict.errors.join("; ")}`);
      }
    }
  }
});

const pick = (cards, n, label) => {
  assert.ok(cards.length >= n, `fixture: need ${n} ${label}, have ${cards.length}`);
  return cards.slice(0, n);
};
const recent = (model) => {
  const seen = new Set();
  return [2025, 2024, 2023, 2022, 2021].flatMap((year) => model.seasonCards(year)).filter((card) => !card.limited && !seen.has(card.pid) && seen.add(card.pid));
};

test("picks that would make a legal XI impossible are refused with a reason", () => {
  const model = loadFixture("ipl");
  const rules = draftRules(model);
  const season = recent(model);
  const plain = season.filter((card) => card.player.country === "India" && card.player.role === "BAT" && card.pos <= 7.5);
  const seven = pick(plain, 7, "Indian batters");
  assert.equal(pickProblem(seven.slice(0, 6), seven[6], rules), "You would be short of bowlers", "seven batters leave too few places for bowlers");
  assert.equal(pickProblem([seven[0]], seven[0], rules), "Already in your XI");
  const abroad = pick(season.filter((card) => card.player.country !== "India"), 5, "overseas players");
  assert.equal(pickProblem(abroad.slice(0, 4), abroad[4], rules), "Overseas limit reached (4)");
  const keeper = season.find((card) => card.player.role === "WK" && card.pos <= 7.5);
  assert.equal(pickProblem([], keeper, rules), null, "a sensible first pick is fine");
});

test("a keeper must be found in time", () => {
  const model = loadFixture("ipl");
  const rules = draftRules(model);
  const season = recent(model).filter((card) => card.player.country === "India");
  const bowlers = pick(season.filter((card) => card.player.role === "BOWL" && card.level === 1 && card.capacity === 4), 5, "full-quota bowlers");
  const batters = pick(season.filter((card) => card.player.role === "BAT" && card.pos <= 7.5), 6, "batters");
  const keeper = season.find((card) => card.player.role === "WK" && card.pos <= 7.5);
  const nine = [...bowlers, ...batters.slice(0, 4)];
  assert.equal(pickProblem(nine, batters[4], rules), null, "the keeper can still be the eleventh");
  const ten = [...nine, batters[4]];
  assert.equal(pickProblem(ten, batters[5], rules), "No room left for a keeper");
  assert.equal(pickProblem(ten, keeper, rules), null);
});

test("players slot in where they usually bat; bowlers take the tail; holes fill from the nearest", () => {
  const model = loadFixture("ipl");
  const season = model.seasonCards(2024).filter((card) => !card.limited);
  const opener = season.find((card) => card.pos <= 1.4);
  const tail = season.find((card) => card.player.role === "BOWL" && card.pos >= 9.4);
  const slots = Array(11).fill(null);
  assert.equal(slotFor(slots, opener), 0);
  assert.ok(slotFor(slots, tail) >= 8, "a tail-ender goes among the bowlers");
  slots[0] = opener;
  assert.equal(slotFor(slots, opener), 1, "next-nearest free slot when his own is taken");
  const full = slots.map((_, i) => ({ i }));
  full[4] = null;
  assert.equal(slotFor(full, tail), 4, "the only free slot, wherever it is");
  assert.deepEqual(slotLabels("T20").slice(5, 6), ["Finisher"]);
  assert.deepEqual(slotLabels("Test").slice(5, 6), ["No. 6"]);
});

/** Plays one spin and drafts the best legal card (or the worst, for a contrast). */
function play(model, rules, draft, rng, best = true) {
  const xi = draftCards(model, draft);
  const found = spin(model, xi, rules, new Set(draft.used), rng);
  const spun = withSpin(draft, found);
  const legal = found.squad.filter((card) => !pickProblem(xi, card, rules)).sort((a, b) => (best ? b.rating.ovr - a.rating.ovr : a.rating.ovr - b.rating.ovr));
  return { spun, card: legal[0], found };
}

/** Plays a whole draft, picking the best legal card from every spin. */
function fullDraft(model, rules, rng) {
  let draft = emptyDraft();
  while (!isComplete(draft)) {
    const { spun, card } = play(model, rules, draft, rng);
    draft = draftPlayer(spun, card);
  }
  return draft;
}

test("a draft fills one slot per pick, never repeats a spin, and ends complete and legal", () => {
  const model = loadFixture("ipl");
  const rules = draftRules(model);
  const rng = makeRng("state");
  let draft = emptyDraft();
  for (let n = 1; n <= 11; n += 1) {
    const { spun, card } = play(model, rules, draft, rng);
    assert.ok(spun.spin.team && spun.spin.year, "a spin names a team and a year");
    draft = draftPlayer(spun, card);
    assert.equal(draft.picks.length, n);
    assert.equal(draft.slots.filter(Boolean).length, n);
    assert.equal(draft.spin, null, "the next spin has to be asked for");
  }
  assert.ok(isComplete(draft));
  assert.equal(new Set(draft.used).size, 11, "no team-season came up twice");
  assert.ok(draft.picks.every((p) => draft.slots.some((id) => id.startsWith(`${p.pid}:`))), "every pick sits in a slot");
  assert.ok(validateXI(draftCards(model, draft), rules).ok);
  assert.equal(draftPlayer(draft, draftCards(model, draft)[0]), draft, "nothing happens without a squad on the table");
});

test("batting order can be rearranged until the team has played its season", () => {
  const model = loadFixture("ipl");
  const draft = fullDraft(model, draftRules(model), makeRng("order"));
  const ids = draft.slots;
  assert.deepEqual(moveSlot(draft, 0, 1).slots.slice(0, 2), [ids[1], ids[0]]);
  assert.equal(moveSlot(draft, 0, -1), draft, "cannot move above the top");
  assert.equal(moveSlot(draft, 10, 1), draft, "or below the bottom");
  const played = { ...draft, run: { year: 2026 } };
  assert.equal(moveSlot(played, 0, 1), played, "a team that has played its season is frozen");
});

test("every draft starts from scratch: a new game is empty, and the reel stops on the real spin", () => {
  const model = loadFixture("wpl");
  const rules = draftRules(model);
  const first = { ...fullDraft(model, rules, makeRng("game")), game: 3, run: { year: 2025 }, captain: "x" };
  const next = emptyDraft(first.game + 1);
  assert.equal(next.game, 4);
  assert.ok(next.slots.every((id) => id === null) && !next.picks.length && !next.used.length && !next.spin && !next.run && !next.captain);
  assert.equal(next.name, "", "no name until one is typed");
  assert.equal(emptyDraft(5, "Kings").name, "Kings", "the team name is the one thing kept when the next draft starts");
  const found = spin(model, [], rules, new Set(), makeRng("reel"));
  const strip = reelStrip(model, found, makeRng("strip"));
  assert.equal(strip.length, REEL_LENGTH);
  assert.deepEqual(strip[REEL_LAND], { team: found.team, year: found.year }, "the tile under the marker is the team that came up");
  assert.ok(strip.every((tile) => spinPool(model).some((p) => p.team === tile.team && p.year === tile.year)), "every tile is a real team-season");
});

test("captain suggestions: most matches captained first, ties by rating, zero-record XIs still get a suggestion", () => {
  const model = loadFixture("ipl");
  const id = (name) => Object.values(model.players).find((p) => p.name === name).id;
  const cards = ["MS Dhoni", "Virat Kohli", "Jasprit Bumrah"].map((name) => model.careers.get(id(name)));
  const ranked = captainCandidates(model, cards);
  assert.deepEqual(ranked.map((r) => r.card.player.name), ["MS Dhoni", "Virat Kohli", "Jasprit Bumrah"]);
  assert.deepEqual(ranked.map((r) => r.suggested), [true, false, false]);
  assert.ok(ranked[0].matches > ranked[1].matches && ranked[1].matches > ranked[2].matches);
  const nobody = model.seasonCards(2024).filter((card) => !card.limited && model.captained(card.pid) === 0).slice(0, 5);
  const ordered = captainCandidates(model, nobody);
  assert.ok(ordered.every((r) => r.matches === 0) && ordered[0].suggested);
  assert.deepEqual(ordered.map((r) => r.card.rating.ovr), nobody.map((c) => c.rating.ovr).sort((a, b) => b - a), "with no record, the best-rated player is suggested");
});
