import test from "node:test";
import assert from "node:assert/strict";
import { comparisonEdges, loadNotebook, matchupId, NOTEBOOK_LIMIT, saveMatchup } from "./playerComparisons.js";

const profile = (player) => ({ player, batting: { ODI: { runs: 100 } }, bowling: {} });
const result = (first = "A", second = "B") => ({ player_a: profile(first), player_b: profile(second), notice: "Old retry" });
const storage = (value) => ({ getItem: () => JSON.stringify(value) });

test("saved comparisons preserve stats but not transient notices", () => {
  const saved = saveMatchup([], result(), new Date("2026-09-11T12:00:00Z"));
  assert.equal(saved[0].result.player_a.batting.ODI.runs, 100);
  assert.equal(saved[0].result.notice, undefined);
  assert.deepEqual(loadNotebook(storage(saved)), saved);
});

test("saving a reversed matchup replaces its existing snapshot", () => {
  const saved = saveMatchup(saveMatchup([], result()), result("B", "A"));
  assert.equal(saved.length, 1);
  assert.equal(saved[0].id, matchupId(result()));
  assert.equal(saved[0].result.player_a.player, "B");
});

test("notebook keeps the latest six snapshots", () => {
  let saved = [];
  for (let index = 0; index < 8; index++) saved = saveMatchup(saved, result(`Player ${index}`, "B"));
  assert.equal(saved.length, NOTEBOOK_LIMIT);
  assert.equal(saved[0].result.player_a.player, "Player 7");
});

test("corrupt or unavailable storage cannot break comparison", () => {
  assert.deepEqual(loadNotebook({ getItem: () => "not JSON" }), []);
  assert.deepEqual(loadNotebook({ getItem: () => { throw new Error("Blocked"); } }), []);
  assert.deepEqual(loadNotebook(storage([null, {}, { result: result(), savedAt: "bad" } ])), []);
  assert.deepEqual(loadNotebook(storage({ unexpected: true })), []);
});

test("duplicate and self-comparison snapshots are ignored", () => {
  const saved = saveMatchup([], result());
  assert.equal(loadNotebook(storage([...saved, ...saved])).length, 1);
  assert.deepEqual(loadNotebook(storage(saveMatchup([], result("A", "A")))), []);
});

test("edges pick the right leader for higher- and lower-is-better stats", () => {
  const batter = { player: "Batter", batting: { ODI: { runs: 9000, average: 45.5, strike_rate: 88 } }, bowling: { ODI: { wickets: 4, economy: 6.1 } } };
  const bowler = { player: "Bowler", batting: { ODI: { runs: 900, average: 12, strike_rate: 88 } }, bowling: { ODI: { wickets: 300, economy: 4.4, average: 25 } }, };
  const edges = comparisonEdges({ player_a: batter, player_b: bowler });
  const leader = (label) => edges.find((edge) => edge.label === label)?.leader;
  assert.equal(leader("runs"), "Batter");
  assert.equal(leader("wickets"), "Bowler");
  assert.equal(leader("economy rate"), "Bowler");
  assert.equal(leader("batting strike rate"), undefined, "ties are not edges");
  assert.equal(leader("bowling average"), undefined, "needs a figure from both players");
});

test("bowling rate edges need wickets from both players", () => {
  const partTimer = { player: "A", batting: {}, bowling: { T20I: { wickets: 0, economy: 5 } } };
  const specialist = { player: "B", batting: {}, bowling: { T20I: { wickets: 80, economy: 7 } } };
  assert.deepEqual(comparisonEdges({ player_a: partTimer, player_b: specialist }).map((edge) => edge.label), ["wickets"]);
});

test("missing stats are never treated as zero", () => {
  const neverOut = { player: "A", batting: { ODI: { runs: 40, average: null, strike_rate: "" } }, bowling: {} };
  const regular = { player: "B", batting: { ODI: { runs: 30, average: 15, strike_rate: 80 } }, bowling: {} };
  assert.deepEqual(comparisonEdges({ player_a: neverOut, player_b: regular }).map((edge) => [edge.label, edge.leader]), [["runs", "A"]]);
});
