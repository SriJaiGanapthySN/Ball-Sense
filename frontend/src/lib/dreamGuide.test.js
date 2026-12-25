import test from "node:test";
import assert from "node:assert/strict";
import { guideFor, joinList, stillNeeds } from "./dreamGuide.js";

const check = (id, value, limit, min = true) => ({ id, value, limit, min });

test("still-needs lists only unmet minimums in plain words", () => {
  const verdict = { checks: [check("size", 4, 11, false), check("keeper", 0, 1), check("batters", 5, 6), check("bowling", 2, 5), check("overseas", 4, 4, false), check("overs", 12, 20)] };
  assert.deepEqual(stillNeeds(verdict), ["a wicketkeeper", "1 more batter", "3 more bowlers"], "the overs need is implied while bowlers are short");
  assert.deepEqual(stillNeeds({ checks: [check("bowling", 5, 5), check("overs", 16, 20)] }), ["bowlers who can cover 4 more overs"]);
  assert.deepEqual(stillNeeds({ checks: [check("keeper", 1, 1), check("batters", 7, 6)] }), []);
  assert.deepEqual(stillNeeds(null), []);
});

test("lists read naturally", () => {
  assert.equal(joinList([]), "");
  assert.equal(joinList(["a keeper"]), "a keeper");
  assert.equal(joinList(["a", "b", "c"]), "a, b and c");
});

test("the guide follows the player through the three steps", () => {
  assert.equal(guideFor({ section: "draft", picked: 3, size: 11 }).title, "Pick player 4 of 11");
  assert.equal(guideFor({ section: "draft", picked: 11, size: 11 }).step, 1);
  assert.equal(guideFor({ section: "captain", picked: 11, size: 11 }).title, "Pick a captain");
  assert.equal(guideFor({ section: "captain", picked: 6, size: 11 }).title, "Finish your XI first");
  assert.equal(guideFor({ section: "season", picked: 11, size: 11, captain: "x" }).step, 3);
  assert.equal(guideFor({ section: "season", picked: 11, size: 11 }).title, "Not ready yet");
  assert.equal(guideFor({ section: "season", picked: 11, size: 11, captain: "x", played: true }).title, "Season played");
});
