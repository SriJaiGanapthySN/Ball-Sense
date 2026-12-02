import test from "node:test";
import assert from "node:assert/strict";
import { allocateOvers, allocatePhases, calibrateEnv, enginePlayer, makeEnv, makeRng, planOvers, playMatch, prepareTeam, realTargets } from "./dreamMatch.js";
import { rulesFor, usualXI } from "./dreamRules.js";
import { loadFixture } from "./dreamFixtures.js";

function realTeams(model, year, env) {
  const rules = rulesFor(model);
  return model.season(year).teams.map((key) => prepareTeam(env, { id: key, name: model.teamName(key, year), players: usualXI(model, key, year, rules).map((card) => enginePlayer(card, model.players[card.pid])) }));
}

const sum = (values) => values.reduce((total, value) => total + value, 0);

test("the same seed gives identical scorecards and a different seed does not", () => {
  const model = loadFixture("ipl");
  const env = makeEnv(model, 2024);
  const teams = realTeams(model, 2024, env);
  const play = (seed) => JSON.stringify(playMatch(env, makeRng(seed), [teams[0], teams[1]], { full: true }).cards);
  assert.equal(play("a"), play("a"));
  assert.notEqual(play("a"), play("b"));
});

test("limited-overs innings keep every cricket invariant", () => {
  const model = loadFixture("ipl");
  const env = makeEnv(model, 2024);
  const teams = realTeams(model, 2024, env);
  const rng = makeRng("invariants");
  for (let i = 0; i < 300; i += 1) {
    const result = playMatch(env, rng, [teams[i % 5], teams[5 + (i % 5)]], {});
    const [first, second] = result.innings;
    for (const inn of result.innings) {
      assert.ok(inn.balls <= 120 && inn.wkts <= 10);
      assert.equal(sum(inn.batRuns) + inn.extras.wd + inn.extras.nb + inn.extras.lb, inn.runs, "team total = batter runs + extras");
      assert.equal(sum(inn.bowlRuns), inn.runs - inn.extras.lb, "bowlers concede everything but leg byes");
      assert.equal(sum(inn.bowlBalls), inn.balls);
      assert.equal(sum(inn.bowlWkts) + inn.outKind.filter((kind) => kind === 6).length, inn.wkts);
      assert.ok(Math.max(...inn.bowlBalls) <= 24, "nobody bowls more than four overs");
    }
    assert.equal(first.target, null);
    assert.equal(second.target, first.runs + 1);
    if (second.end === "target") assert.ok(second.runs > first.runs);
    else assert.ok(second.runs <= first.runs);
    assert.ok(result.winner === 0 || result.winner === 1);
  }
});

test("bowling plans cover every over, never back to back, within each bowler's cap", () => {
  const model = loadFixture("ipl");
  const env = makeEnv(model, 2024);
  for (const team of realTeams(model, 2024, env)) {
    assert.equal(team.plan.length, 20);
    assert.ok(team.plan.every((bowler) => bowler >= 0));
    team.plan.forEach((bowler, over) => { if (over) assert.notEqual(bowler, team.plan[over - 1], `${team.name} over ${over}`); });
    for (let bowler = 0; bowler < 11; bowler += 1) assert.ok(team.plan.filter((b) => b === bowler).length <= env.maxOvers);
  }
});

test("over quotas add up and respect the per-bowler cap", () => {
  const quota = allocateOvers([3.8, 3.4, 3.1, 2.2, 1.3, 0.2, 0, 0, 0, 0, 0], 20, 4, [0, 1, 2, 3, 4, 5, 6]);
  assert.equal(sum(quota), 20);
  assert.ok(quota.every((overs) => overs <= 4));
  assert.equal(sum(allocateOvers([5, 5, 0, 0, 0, 0], 20, 4, [2, 3, 4, 5])), 20, "a thin attack leans on spare bowlers");
  const split = allocatePhases([4, 4, 4, 4, 4], [[1, 0, 0], [0, 0, 1], [0.3, 0.7, 0], [0, 1, 0], [0, 0.6, 0.4]], [6, 10, 4]);
  assert.deepEqual(split.reduce((acc, row) => acc.map((value, p) => value + row[p]), [0, 0, 0]), [6, 10, 4]);
  assert.deepEqual(split.map(sum), [4, 4, 4, 4, 4]);
});

test("a calibrated league replays the real one within tolerance", () => {
  const model = loadFixture("ipl");
  const year = 2024;
  const env = makeEnv(model, year);
  const teams = realTeams(model, year, env);
  const real = model.season(year).real;
  calibrateEnv(env, teams, realTargets(model, year));
  env.stats = { balls: [0, 0, 0], runs: [0, 0, 0], legal: 0, wkts: 0, wktsPhase: [0, 0, 0], dots: 0, boundaries: 0, sixes: 0 };
  const rng = makeRng("calibration-check");
  let first = 0, innings = 0, wkts = 0, matches = 0;
  for (let i = 0; i < 2400; i += 1) {
    const a = i % teams.length, b = (a + 1 + Math.floor(rng() * (teams.length - 1))) % teams.length;
    const result = playMatch(env, rng, [teams[a], teams[b]], {});
    first += result.innings[0].runs;
    wkts += result.innings[0].wkts + result.innings[1].wkts;
    innings += 2;
    matches += 1;
  }
  const within = (actual, expected, tolerance, label) => assert.ok(Math.abs(actual / expected - 1) <= tolerance, `${label}: ${actual.toFixed(2)} vs ${expected}`);
  within(first / matches, real.avg1, 0.05, "average first innings");
  env.stats.runs.forEach((runs, p) => within(runs / env.stats.balls[p] * 6, real.rr[p], 0.05, `runs per over, phase ${p}`));
  assert.ok(Math.abs(wkts / innings - real.wpi) <= 0.5, `wickets per innings ${(wkts / innings).toFixed(2)} vs ${real.wpi}`);
  within(env.stats.boundaries / env.stats.legal, real.bnd, 0.07, "boundary share");
});

test("Test matches obey the clock: four innings at most, results consistent with how they ended", () => {
  const model = loadFixture("test");
  const env = makeEnv(model, 2024);
  const teams = realTeams(model, 2024, env);
  const rng = makeRng("tests");
  const kinds = new Set();
  for (let i = 0; i < 200; i += 1) {
    const result = playMatch(env, rng, [teams[i % teams.length], teams[(i + 1) % teams.length]], {});
    kinds.add(result.kind);
    assert.ok(result.innings.length <= 4);
    const balls = sum(result.innings.map((inn) => inn.balls));
    assert.ok(balls <= 450 * 6, "never more than 450 overs");
    const last = result.innings[result.innings.length - 1];
    if (result.kind === "wickets") assert.equal(last.end, "target");
    if (result.kind === "draw") assert.ok(last.end === "overs" || result.innings.length < 4 || last.end === "declared");
    if (result.kind === "innings") assert.ok(result.innings.length === 3);
    if (result.kind === "draw" || result.kind === "tie") assert.equal(result.winner, null);
    else assert.ok(result.winner === 0 || result.winner === 1);
  }
  assert.ok(kinds.has("draw") && kinds.has("wickets") && kinds.has("runs"), `all result kinds appear: ${[...kinds]}`);
});

test("scorecards read like cricket", () => {
  const model = loadFixture("ipl");
  const env = makeEnv(model, 2024);
  const teams = realTeams(model, 2024, env);
  const result = playMatch(env, makeRng("card"), [teams[2], teams[3]], { full: true });
  for (const card of result.cards) {
    assert.equal(card.batters.length + card.didNotBat.length, 11);
    assert.ok(card.batters.filter((b) => !b.out).length <= 2);
    assert.equal(card.fow.length, card.wkts);
    assert.ok(card.bowlers.every((b) => b.maidens <= Number(b.overs.split(".")[0])));
    assert.ok(card.batters.every((b) => (b.out ? /^(b |c |lbw|st |run out|hit wicket)/.test(b.how) : b.how === "not out")));
  }
  assert.ok(result.mom.name);
});
