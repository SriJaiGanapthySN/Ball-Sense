import test from "node:test";
import assert from "node:assert/strict";
import { GAME_LINKS, gameLink, linkedTab, pageLink } from "./siteLinks.js";
import { gameShare, matchShare } from "./gameShare.js";
import { inviteCode } from "./handMultiplayer.js";
import { scenarioSettings, sharedScenario } from "./chaseScenario.js";

test("page links keep the site address and drop invites and fragments", () => {
  const location = { href: "https://ballsense-9adfe.web.app/?tab=live&room=ABC234#main-content" };
  assert.equal(pageLink(location, "guess"), "https://ballsense-9adfe.web.app/?tab=guess");
  assert.equal(pageLink(location, "home"), "https://ballsense-9adfe.web.app/");
});

test("only real pages open from a link", () => {
  const pages = { home: {}, guess: {} };
  assert.equal(linkedTab("?tab=guess", pages), "guess");
  assert.equal(linkedTab("?tab=toString", pages), null);
  assert.equal(linkedTab("", pages), null);
});

test("Bingo previews open Bingo and do not follow the user to other tabs", () => {
  const pages = { bingo: {}, guess: {} };
  const invite = new URL("https://cricket.example/bingo/race/?room=ABC234");
  assert.equal(linkedTab(invite.search, pages, invite.pathname), "bingo");
  assert.equal(linkedTab("?card=cover", pages, "/bingo/0/"), "bingo");
  assert.equal(linkedTab("", pages, "/bingo/17/"), null);
  assert.equal(pageLink(invite, "guess"), "https://cricket.example/?tab=guess");
});

test("public results reopen their game and don't carry room details into a challenge or the next tab", () => {
  const previous = new URL("https://cricket.example/bingo/race/?room=ABC234#fragment");
  const games = ["handcricket", "bookcricket", "chase", "whatif", "dream", "auction", "blind", "higherlower", "bingo", "stathunt", "gap", "guess", "fours", "akinator"];
  for (const game of games) {
    for (const result of ["play", ...GAME_LINKS[game].results]) {
      const url = new URL(gameLink(previous, game, result, { room: "ABC234", token: "private", name: "Captain" }));
      assert.equal(linkedTab(url.search, GAME_LINKS, url.pathname), game);
      assert.equal(url.search + url.hash, "");
      assert.equal(pageLink(url, "home"), "https://cricket.example/");
    }
  }
  assert.throws(() => gameLink(previous, "guess", 9), RangeError);
});

test("only invitations prefill room codes; a visiting Hand Cricket player shares their own score first", () => {
  const location = new URL("https://cricket.example/?tab=handcricket&room=OLD234");
  for (const game of ["handcricket", "auction", "bingo"]) {
    const { text, url } = gameShare(location, { game, room: "NEW345" });
    const link = new URL(url);
    assert.equal(linkedTab(link.search, GAME_LINKS, link.pathname), game);
    assert.equal(inviteCode(link.search), "NEW345");
    assert.ok(text.endsWith(url));
    assert.doesNotMatch(text, /OLD234/);
  }
  const context = { scores: { you: { runs: 6, wickets: 2 }, computer: { runs: 7, wickets: 0 } }, superOver: 1, result: { winner: "computer" } };
  const { text } = gameShare(location, matchShare(context, "computer"));
  assert.match(text, /I won!\nSuper Over 1: 7\/0 vs 6\/2/);
  assert.doesNotMatch(text, /room=|OLD234/);
});

test("a What If link reproduces the inputs, not the live source or invalid slider values", () => {
  const baseline = { team: "New Zealand", opponent: "India", format: "T20", totalOvers: 20, target: 172, runs: 140, wickets: 6, ballsBowled: 108 };
  const changes = { runs: -3, wickets: 0, balls: 4, approach: "attacking", pitch: "bowling" };
  const settings = scenarioSettings({ ...baseline, source: "private" }, changes);
  const url = new URL(gameLink(new URL("https://cricket.example/"), "whatif", "higher", settings));
  const replay = sharedScenario(url.search);
  assert.deepEqual(replay.scenario, { ...baseline, id: "custom", approach: "balanced", pitch: "balanced" });
  assert.deepEqual(replay.changes, changes);
  assert.doesNotMatch(url.href, /private/);
  url.searchParams.set("add", "25");
  assert.match(sharedScenario(url.search).error, /Invalid shared scenario/);
});
