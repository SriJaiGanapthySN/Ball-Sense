import test from "node:test";
import assert from "node:assert/strict";
import { foursShareText, loadFoursRecord, recordFoursResult, splitPlayerName } from "./fours.js";

test("splitPlayerName keeps surname particles together", () => {
  assert.deepEqual(splitPlayerName("Wanindu Hasaranga"), { first: "Wanindu", last: "Hasaranga" });
  assert.deepEqual(splitPlayerName("AB de Villiers"), { first: "AB", last: "de Villiers" });
  assert.deepEqual(splitPlayerName("Rassie van der Dussen"), { first: "Rassie", last: "van der Dussen" });
  assert.deepEqual(splitPlayerName("Rashid"), { first: "", last: "Rashid" });
});

test("recordFoursResult updates totals and streak once on win or bust", () => {
  let rec = loadFoursRecord({ getItem: () => null });
  rec = recordFoursResult(rec, "2026-12-25", { solvedGroups: [{ id: "a" }], misses: 0, history: [[0, 0, 0, 0]], won: false });
  assert.equal(rec.played, 0);
  rec = recordFoursResult(rec, "2026-12-25", { solvedGroups: [{ id: "a" }, { id: "b" }], misses: 0, history: [[0, 0, 0, 0], [1, 1, 1, 1]], won: true, allGroups: [] });
  assert.deepEqual([rec.played, rec.won, rec.streak, rec.best], [1, 1, 1, 1]);
  assert.equal(foursShareText(360, rec.games["2026-12-25"], "https://x.test/?tab=fours"), "Ballsense Cricket Fours #360\n🟨🟨🟨🟨\n🟩🟩🟩🟩\nhttps://x.test/?tab=fours");
});
