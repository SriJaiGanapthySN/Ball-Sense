import test from "node:test";
import assert from "node:assert/strict";
import { deductions, formatCountdown, loadGuessRecord, msUntilNextPuzzle, puzzleDay, recordGuess, shareText } from "./guessPlayer.js";

const storage = (value) => ({ getItem: () => value });
const miss = { correct: false, finished: false };
const win = { correct: true, finished: true, answer: { player: "Virat Kohli" } };

test("a win updates totals, streak and distribution exactly once", () => {
  let record = loadGuessRecord(storage(null));
  record = recordGuess(record, "2026-12-24", "A", miss);
  record = recordGuess(record, "2026-12-24", "B", win);
  assert.deepEqual([record.played, record.won, record.streak, record.best, record.distribution[2]], [1, 1, 1, 1, 1]);
  assert.equal(record.games["2026-12-24"].answer.player, "Virat Kohli");
  assert.equal(recordGuess(record, "2026-12-24", "C", win), record, "finished games ignore further guesses");
});

test("streaks continue only on consecutive days and reset on a loss", () => {
  let record = recordGuess(loadGuessRecord(storage(null)), "2026-12-23", "A", win);
  record = recordGuess(record, "2026-12-24", "A", win);
  assert.equal(record.streak, 2);
  record = recordGuess(record, "2026-12-26", "A", win);
  assert.deepEqual([record.streak, record.best], [1, 2]);
  record = recordGuess(record, "2026-12-27", "A", { correct: false, finished: true, answer: { player: "X" } });
  assert.deepEqual([record.streak, record.played, record.won], [0, 4, 3]);
});

test("corrupt storage starts fresh and share text hides the answer but links the game", () => {
  assert.equal(loadGuessRecord(storage("not json")).played, 0);
  assert.equal(loadGuessRecord({ getItem: () => { throw new Error("blocked"); } }).played, 0);
  const text = shareText(359, { won: true, guesses: [{ correct: false }, { correct: true }] }, 8, "https://ballsense-9adfe.web.app/?tab=guess");
  assert.equal(text, "Ballsense Guess the Player #359 2/8\n🟥🟩\nhttps://ballsense-9adfe.web.app/?tab=guess");
});

const hint = (country, countryMatch, role, roleMatch, numbers) => ({
  country: { value: country, match: countryMatch }, role: { value: role, match: roleMatch },
  ...Object.fromEntries(Object.entries(numbers).map(([key, [value, direction]]) => [key, { value, direction }])),
});

test("deductions narrow to the tightest bounds and confirmed attributes", () => {
  const known = deductions([
    { feedback: hint("India", false, "Batter", true, { debut: [2008, "lower"], runs: [18000, "lower"], wickets: [9, "higher"], matches: [399, "lower"] }) },
    { feedback: hint("England", true, "Bowler", false, { debut: [2002, "higher"], runs: [255, "higher"], wickets: [268, "lower"], matches: [196, "higher"] }) },
    { feedback: null },
  ]);
  assert.equal(known.country, "England");
  assert.deepEqual(known.notCountries, ["India"]);
  assert.equal(known.role, "Batter");
  assert.deepEqual(known.debut, [2003, 2007]);
  assert.deepEqual(known.runs, [256, 17999]);
  assert.deepEqual(known.wickets, [10, 267]);
  assert.deepEqual(known.age, [null, null], "older saved games without an age tile still work");
  const aged = deductions([{ feedback: { ...hint("India", false, "Batter", true, { debut: [2008, "lower"], runs: [1, "higher"], wickets: [1, "higher"], matches: [1, "higher"] }), age: { value: 36, direction: "higher" } } }]);
  assert.deepEqual(aged.age, [37, null]);
});

test("a guess keeps its feedback and photo for the history", () => {
  const record = recordGuess(loadGuessRecord(storage(null)), "2026-12-25", "kohli", { correct: false, finished: false, guess: { player: "V Kohli (INDIA)", image_url: "x.png" }, feedback: { runs: {} } });
  assert.deepEqual(record.games["2026-12-25"].guesses[0], { name: "V Kohli (INDIA)", key: "V Kohli (INDIA)", correct: false, feedback: { runs: {} }, image: "x.png" });
  const named = recordGuess(record, "2026-12-25", "JC Buttler (ENG)", { correct: false, finished: false, guess: { player: "JC Buttler (ENG)", name: "Jos Buttler" } });
  assert.deepEqual([named.games["2026-12-25"].guesses[1].name, named.games["2026-12-25"].guesses[1].key], ["Jos Buttler", "JC Buttler (ENG)"]);
});

test("a new player starts at midnight India time (18:30 UTC)", () => {
  assert.equal(formatCountdown(msUntilNextPuzzle(new Date("2026-12-25T17:00:15Z"))), "01:29:45");
  assert.equal(formatCountdown(msUntilNextPuzzle(new Date("2026-12-25T18:30:00Z"))), "24:00:00");
  assert.equal(formatCountdown(-5), "00:00:00");
  assert.equal(puzzleDay(new Date("2026-12-25T18:29:59Z")), "2026-12-25");
  assert.equal(puzzleDay(new Date("2026-12-25T18:30:00Z")), "2026-12-26");
});
