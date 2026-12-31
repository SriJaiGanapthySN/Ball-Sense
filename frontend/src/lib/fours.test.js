import test from "node:test";
import assert from "node:assert/strict";
import { dailyRequest, getFoursPuzzle } from "../api.js";
import { foursShareText, guessKey, loadFoursRecord, recordFoursResult, splitPlayerName } from "./fours.js";

test("Fours remembers a tried four in any order so it cannot cost a second miss", () => {
  const record = recordFoursResult(loadFoursRecord({ getItem: () => null }), 1, {
    solvedGroups: [], misses: 1, history: [[0, 0, 1, 2]], won: false, allGroups: null, guesses: [guessKey(["b", "a", "d", "c"])],
  });

  assert.ok(record.games[1].guesses.includes(guessKey(["d", "c", "b", "a"])));
});

test("the spoiler-free Fours grid uses the final reveal for earlier misses", () => {
  const game = {
    history: [[0, 0, 0, 0]], guesses: [guessKey(["a", "b", "c", "d"])],
    allGroups: ["a", "b", "c", "d"].map((id, tier) => ({ tier, players: [{ id, name: "Hidden" }] })),
  };
  assert.equal(foursShareText(7, game), "Ballsense Cricket Fours #7 (classic)\n🟨🟩🟦🟪");
});

test("Fours recovers from a direct API 404 without sending a JSON preflight on GET", async (t) => {
  const board = { number: 360, players: [{ id: "1", name: "Mohammad Nabi" }] };
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push(url);
    assert.equal(new Headers(options.headers).has("content-type"), false);
    return url === "/api/games/fours?number=360" ? Response.json(board) : Response.json({ detail: "Not Found" }, { status: 404 });
  });
  assert.deepEqual(await dailyRequest("fours?number=360", undefined, "https://service.example/api/"), board);
  assert.deepEqual(requests, ["https://service.example/api/games/fours?number=360", "/api/games/fours?number=360"]);
});

test("a missing same-origin puzzle route cannot turn the SPA shell into a board or retry itself", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response("<!doctype html>", { headers: { "Content-Type": "text/html" } }));
  await assert.rejects(getFoursPuzzle(), /game is temporarily unavailable/);
  assert.equal(fetch.mock.callCount(), 1);
});

test("the requested difficulty is part of the board URL", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ number: 4, difficulty: "expert" }));
  await getFoursPuzzle(4, "expert");
  assert.equal(fetch.mock.calls[0].arguments[0], "/api/games/fours?number=4&difficulty=expert");
});

test("splitPlayerName keeps surname particles together", () => {
  assert.deepEqual(splitPlayerName("Wanindu Hasaranga"), { first: "Wanindu", last: "Hasaranga" });
  assert.deepEqual(splitPlayerName("AB de Villiers"), { first: "AB", last: "de Villiers" });
  assert.deepEqual(splitPlayerName("Rassie van der Dussen"), { first: "Rassie", last: "van der Dussen" });
  assert.deepEqual(splitPlayerName("Rashid"), { first: "", last: "Rashid" });
});

test("recordFoursResult updates totals and streak once on win or bust", () => {
  let rec = loadFoursRecord({ getItem: () => null });
  rec = recordFoursResult(rec, 1, { solvedGroups: [{ id: "a" }], misses: 0, history: [[0, 0, 0, 0]], won: false });
  assert.equal(rec.played, 0);
  rec = recordFoursResult(rec, 1, { solvedGroups: [{ id: "a" }, { id: "b" }], misses: 0, history: [[0, 0, 0, 0], [1, 1, 1, 1]], won: true, allGroups: [] });
  assert.deepEqual([rec.played, rec.won, rec.streak, rec.best], [1, 1, 1, 1]);
  assert.equal(foursShareText(1, rec.games[1], "https://x.test/?tab=fours", "hard"), "Ballsense Cricket Fours #1 (hard)\n🟨🟨🟨🟨\n🟩🟩🟩🟩\nhttps://x.test/?tab=fours");
  assert.equal(recordFoursResult(rec, 1, { won: true }), rec);
  rec = recordFoursResult({ ...rec, round: 2 }, 2, { won: true });
  assert.equal(rec.streak, 2);
  rec = recordFoursResult({ ...rec, round: 3 }, 3, { won: false, misses: 4 });
  assert.deepEqual([rec.played, rec.won, rec.streak, rec.best], [3, 2, 0, 2]);
});
