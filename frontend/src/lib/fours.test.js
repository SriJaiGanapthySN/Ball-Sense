import test from "node:test";
import assert from "node:assert/strict";
import { dailyRequest, getFoursPuzzle } from "../api.js";
import { foursShareText, loadFoursRecord, recordFoursResult, splitPlayerName } from "./fours.js";

test("Fours recovers from a direct API 404 without sending a JSON preflight on GET", async (t) => {
  const board = { day: "2026-12-26", number: 360, players: [{ id: "1", name: "Mohammad Nabi" }] };
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push(url);
    assert.equal(new Headers(options.headers).has("content-type"), false);
    return url === "/api/games/fours" ? Response.json(board) : Response.json({ detail: "Not Found" }, { status: 404 });
  });
  assert.deepEqual(await dailyRequest("fours", undefined, "https://service.example/api/"), board);
  assert.deepEqual(requests, ["https://service.example/api/games/fours", "/api/games/fours"]);
});

test("a missing same-origin puzzle route cannot turn the SPA shell into a board or retry itself", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response("<!doctype html>", { headers: { "Content-Type": "text/html" } }));
  await assert.rejects(getFoursPuzzle(), /daily game is temporarily unavailable/);
  assert.equal(fetch.mock.callCount(), 1);
});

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
