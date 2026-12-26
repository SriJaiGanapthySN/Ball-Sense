import test from "node:test";
import assert from "node:assert/strict";
import { currentStreak, findPlayers, formatCountdown, GUESS_STORAGE_KEY, loadGuessRecord, msUntilNextPuzzle, puzzleDay, recordGuess, shareText } from "./guessPlayer.js";

const storage = (values) => ({ getItem: (key) => values[key] ?? null });
const tiles = (...states) => states.map((state) => ({ state }));
const miss = (id) => ({ correct: false, finished: false, guess: { id, name: id }, tiles: tiles("miss", "near", "hit") });
const win = (id) => ({ correct: true, finished: true, guess: { id, name: id }, tiles: tiles("hit", "hit", "hit"), answer: { id, name: "Mohammad Nabi" } });

test("a win updates totals, streak and distribution exactly once", () => {
  let record = loadGuessRecord(storage({}));
  record = recordGuess(record, "2026-12-24", miss("1"));
  assert.equal(recordGuess(record, "2026-12-24", miss("1")), record, "the same player twice is ignored");
  record = recordGuess(record, "2026-12-24", win("2"));
  assert.deepEqual([record.played, record.won, record.streak, record.best, record.distribution[2]], [1, 1, 1, 1, 1]);
  assert.equal(record.games["2026-12-24"].answer.name, "Mohammad Nabi");
  assert.equal(recordGuess(record, "2026-12-24", win("3")), record, "finished games ignore further guesses");
});

test("streaks continue only on consecutive days, reset on a loss and lapse after a missed day", () => {
  let record = recordGuess(loadGuessRecord(storage({})), "2026-12-23", win("a"));
  record = recordGuess(record, "2026-12-24", win("a"));
  assert.equal(record.streak, 2);
  assert.equal(currentStreak(record, "2026-12-25"), 2, "still alive the next day");
  assert.equal(currentStreak(record, "2026-12-26"), 0, "a missed day breaks it before the next win");
  record = recordGuess(record, "2026-12-26", win("a"));
  assert.deepEqual([record.streak, record.best], [1, 2]);
  record = recordGuess(record, "2026-12-27", { ...miss("b"), finished: true, answer: { id: "x" } });
  assert.deepEqual([record.streak, record.played, record.won], [0, 4, 3]);
});

test("old totals carry over, corrupt storage starts fresh", () => {
  const old = { "ballsense-guess-player-v1": JSON.stringify({ games: { "2026-12-01": { guesses: [{ name: "x" }] } }, played: 5, won: 4, best: 3, streak: 1, lastWonDay: "2026-12-01", distribution: { 3: 4 } }) };
  const record = loadGuessRecord(storage(old));
  assert.deepEqual([record.played, record.won, record.best, record.distribution[3]], [5, 4, 3, 4]);
  assert.deepEqual(record.games, {}, "old games had different clues");
  assert.equal(loadGuessRecord(storage({ [GUESS_STORAGE_KEY]: "not json" })).played, 0);
  assert.equal(loadGuessRecord({ getItem: () => { throw new Error("blocked"); } }).played, 0);
});

test("share text shows the tiles as squares but never the names", () => {
  const game = { won: true, guesses: [{ name: "Rashid Khan", tiles: tiles("hit", "near", "miss") }, { name: "Mohammad Nabi", tiles: tiles("hit", "hit", "hit") }] };
  const text = shareText(359, game, 8, "https://ballsense-9adfe.web.app/?tab=guess");
  assert.equal(text, "Ballsense Guess the Player #359 2/8\n🟩🟨⬜\n🟩🟩🟩\nhttps://ballsense-9adfe.web.app/?tab=guess");
  assert.doesNotMatch(text, /Nabi|Rashid/);
});

test("search matches word starts, ignores accents and skips players already guessed", () => {
  const players = [{ id: "1", name: "Mohammad Nabi" }, { id: "2", name: "Auqib Nabi" }, { id: "3", name: "Nabil Master" }, { id: "4", name: "Rashid Khan" }, { id: "5", name: "Raphaël Brûlé" }];
  assert.deepEqual(findPlayers(players, "nabi").map((p) => p.id), ["3", "2", "1"], "a name starting with it comes first");
  assert.deepEqual(findPlayers(players, "rash kh").map((p) => p.id), ["4"]);
  assert.deepEqual(findPlayers(players, "brule").map((p) => p.id), ["5"]);
  assert.deepEqual(findPlayers(players, "nabi", ["1", "3"]).map((p) => p.id), ["2"]);
  assert.deepEqual(findPlayers(players, "  "), []);
});

test("a new player starts at midnight India time (18:30 UTC)", () => {
  assert.equal(formatCountdown(msUntilNextPuzzle(new Date("2026-12-25T17:00:15Z"))), "01:29:45");
  assert.equal(formatCountdown(msUntilNextPuzzle(new Date("2026-12-25T18:30:00Z"))), "24:00:00");
  assert.equal(formatCountdown(-5), "00:00:00");
  assert.equal(puzzleDay(new Date("2026-12-25T18:29:59Z")), "2026-12-25");
  assert.equal(puzzleDay(new Date("2026-12-25T18:30:00Z")), "2026-12-26");
});
