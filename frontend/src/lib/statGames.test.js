import test from "node:test";
import assert from "node:assert/strict";
import seedrandom from "seedrandom";
import { loadFixture } from "./dreamFixtures.js";
import { findPlayers } from "./guessPlayer.js";
import { bingoLines, bingoRound, bingoShare, dealBingo, dealHunt, placeRank, playBingo, players, RANK_COUNT, rankingResult, statDeck, statRound, STATS } from "./statGames.js";
import { gameLink } from "./siteLinks.js";

test("every comparison and blind ranking has enough distinct, unambiguous scores", () => {
  for (const [i, key] of Object.keys(STATS).entries()) {
    const { stat, deck } = statDeck(() => (i + 0.5) / Object.keys(STATS).length);
    assert.equal(stat, key);
    assert.ok(deck.length >= RANK_COUNT);
    assert.equal(new Set(deck.map((p) => p.id)).size, deck.length);
    assert.equal(new Set(deck.map((p) => p[stat])).size, deck.length);
    assert.ok(deck.every((p) => Number.isFinite(p[stat]) && p[stat] > 0));
  }
});

test("batting stats skip specialist bowlers and wickets skip pure batters", () => {
  const batting = statDeck(seedrandom("pool"), "highest").deck;
  assert.ok(batting.every((p) => p.role !== "BOWL"));
  const bowling = statDeck(seedrandom("pool"), "wickets").deck;
  assert.ok(bowling.every((p) => p.role === "BOWL" || p.role === "AR"));
});

test("placing a ranked player swaps ranks, and a bumped player returns to the pool", () => {
  const { stat, deck } = statDeck(seedrandom("ranking"), "wickets");
  const [a, b, c] = deck;
  let places = placeRank(Array(RANK_COUNT).fill(null), a, 0);
  places = placeRank(places, b, 1);
  places = placeRank(places, a, 1);
  assert.deepEqual(places.slice(0, 2), [b, a]);
  places = placeRank(places, c, 0);
  assert.deepEqual(places.slice(0, 2), [c, a]);
  assert.ok(!places.includes(b));
  assert.throws(() => placeRank(places, b, RANK_COUNT), RangeError);
  const full = deck.slice(0, RANK_COUNT);
  const { rows } = rankingResult(full, stat);
  assert.equal(rows[0].player.wickets, Math.max(...full.map((p) => p.wickets)));
  const perfect = rankingResult(rows.map((row) => row.player), stat);
  assert.equal(perfect.score, 60);
  assert.equal(perfect.maxScore, perfect.score);
  assert.throws(() => statDeck(Math.random, "unknown"), /valid IPL stat/);
});

test("ranking reveals the true order without changing locked picks and scores near misses", () => {
  const placed = [5, 6, 4, 1, 2, 3].map((runs) => ({ runs }));
  const { score, rows } = rankingResult(placed, "runs");
  assert.equal(score, 30);
  assert.equal(rows[0].player.runs, 6);
  assert.equal(rows[0].picked, 2);
  assert.equal(rows.at(-1).points, 0);
  assert.equal(placed[0].runs, 5);
});

test("bingo remains completable after two misses, without reusing players or occupied tiles", () => {
  for (const seed of ["leg", "cover", "slip"]) {
    let game = dealBingo(seedrandom(seed));
    const seen = new Set();
    while (game.player) {
      assert.ok(!seen.has(game.player.id));
      seen.add(game.player.id);
      const correct = seen.size > 2;
      const tile = game.tiles.findIndex((t) => !t.player && t.fits(game.player) === correct);
      assert.ok(tile >= 0);
      game = playBingo(game, tile);
      if (correct) assert.throws(() => playBingo(game, tile), /open bingo tile/);
    }
    assert.equal(game.lives, 1);
    assert.equal(seen.size, 18);
    assert.equal(bingoLines(game.tiles).length, 10);
  }
});

test("three wrong bingo choices end play without awarding a tile", () => {
  let game = dealBingo(seedrandom("misses"));
  for (let i = 0; i < 3; i++) game = playBingo(game, game.tiles.findIndex((t) => !t.fits(game.player)));
  assert.equal(game.player, null);
  assert.ok(game.tiles.every((tile) => !tile.player));
});

test("a Bingo challenge replays the deal with a clean card and a spoiler-free score grid", () => {
  const location = new URL("https://cricket.example/bingo/play/?card=stumps&room=ABC234#old");
  const game = bingoRound(location);
  const board = game.tiles.map((_, i) => [0, 5, 8, 10, 15].includes(i));
  const lines = bingoLines(board.map((player) => ({ player })));
  const { text, url } = bingoShare(location, { seed: game.seed, board, lines });
  assert.equal(url, "https://cricket.example/bingo/5/?card=stumps");
  assert.equal(text, [
    "Ballsense Cricket Bingo: 5/16 - 1 line",
    "🟨⬛⬛⬛", "⬛🟨⬛⬛", "🟩⬛🟨⬛", "⬛⬛⬛🟨",
    "Can you beat my score?", url,
  ].join("\n"));
  const replay = bingoRound(new URL(url));
  assert.equal(replay.target, 5);
  assert.deepEqual(replay.tiles, game.tiles);
  assert.deepEqual([replay.player, ...replay.deck], [game.player, ...game.deck]);
  assert.equal(replay.lives, 3);
  assert.throws(() => bingoRound(new URL(`${url}!`)), /Invalid Bingo card/);
});

test("a shared stat round reproduces the entire deck or hunt without publishing the answers", () => {
  const site = new URL("https://cricket.example/");
  for (const mode of ["blind", "higherlower", "stathunt"]) {
    const original = statRound(mode, "?seed=bat", mode === "blind" ? "catches" : undefined);
    const link = new URL(gameLink(site, mode, 0, original));
    assert.doesNotMatch(link.search, /deck|questions|answers/);
    assert.deepEqual(statRound(mode, link.search), original);
  }
  assert.throws(() => statRound("higherlower", "?seed=bat&stat=invalid"), /valid IPL stat/);
});

test("Bingo separates unplayed cards, zero scores, full cards and room invites", () => {
  const location = new URL("https://cricket.example/?tab=bingo&room=OLD234#old");
  const seed = "cover";
  assert.equal(bingoShare(location, { seed }).url, "https://cricket.example/bingo/play/?card=cover");
  const empty = bingoShare(location, { seed, board: Array(16).fill(false), lines: [] });
  assert.equal(bingoRound(new URL(empty.url)).target, 0);
  assert.match(empty.text, /0\/16 - 0 lines/);
  const board = Array(16).fill("player-id");
  const full = bingoShare(location, { board, lines: bingoLines(board.map((player) => ({ player }))) });
  assert.equal(full.url, "https://cricket.example/bingo/16/");
  assert.match(full.text, /16\/16 - 10 lines/);
  assert.match(full.text, /match my full card/);
  assert.doesNotMatch(full.text, /player-id|room=/);
  const invite = bingoShare(location, { room: "ABC234" });
  assert.equal(invite.url, "https://cricket.example/bingo/race/?room=ABC234");
  assert.ok(invite.text.endsWith(invite.url));
});

test("Stat Hunt accepts all eligible players, using club appearances and full-career totals", () => {
  const model = loadFixture("ipl");
  const [kohli] = findPlayers(players, "virat koh");
  assert.equal(kohli.name, "Virat Kohli");
  assert.equal(kohli.sixes, model.careers.get(kohli.id).bat.sixes);
  assert.deepEqual(kohli.clubs, ["rcb"]);
  const [chahal] = findPlayers(players, "chahal");
  assert.ok(chahal.clubs.includes("mi"), "a short stint outside the draft roster still counts");
  const round = dealHunt(seedrandom("clues"));
  assert.equal(new Set(round.map((q) => q.club.label)).size, 6);
  for (const { club, target, answers } of round) {
    assert.ok(answers.length >= 3);
    assert.deepEqual(answers, players.filter((p) => club.fits(p) && p[target.stat] >= target.minimum));
    assert.ok(target.fits({ [target.stat]: target.minimum }));
    assert.ok(!target.fits({ [target.stat]: target.minimum - 1 }));
  }
});
