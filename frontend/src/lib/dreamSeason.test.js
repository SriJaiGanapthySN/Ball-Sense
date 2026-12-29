import test from "node:test";
import assert from "node:assert/strict";
import { autoPick, insertCard, isOverseas, orderXI, rulesFor, summarise, usualXI, validateXI } from "./dreamRules.js";
import { buildFixtures, buildLeague, computeTable, leagueFormat, seasonStory, simulateOdds, simulateSeason, strengthOf, wilson, USER } from "./dreamSeason.js";
import { makeRng } from "./dreamMatch.js";
import { loadFixture } from "./dreamFixtures.js";
import { IPL } from "./iplGame.js";
import minis from "../../../data/mini_auctions.json" with { type: "json" };

const sum = (values) => values.reduce((total, value) => total + value, 0);
const gamesPerTeam = (rounds, n) => Array.from({ length: n }, (_, team) => rounds.flat().filter(([a, b]) => a === team || b === team).length);

const sheetsFor = (squads, captains) => Object.fromEntries(Object.entries(squads).map(([team, squad]) => [team, [{ from: 0, xi: Object.keys(squad), captain: captains[team] }]]));

test("every historical auction pool supplies ten playable XIs", () => {
  const model = loadFixture("ipl");
  for (const [key, { type, pool }] of Object.entries(IPL.auctions)) {
    const year = Number(key);
    const domestic = Object.groupBy(Object.keys(pool).filter((pid) => pool[pid].country === "India"), (pid) => pool[pid].slot);
    const squads = {}, captains = {};
    for (const team of model.season(year).teams) {
      captains[team] = domestic.WK.pop();
      squads[team] = Object.fromEntries([captains[team], ...domestic.BAT.splice(0, 5), ...domestic.BOWL.splice(0, 5)].map((pid) => [pid, 1]));
    }
    const league = buildLeague(model, year, null, { year, mode: type, seat: "mi", squads, sheets: sheetsFor(squads, captains) });
    assert.equal(league.teams.length, 10);
  }
});

test("mini auction retentions and shortlisted debutants play a full season together", () => {
  const model = loadFixture("ipl");
  for (const [year, { pool, squads: retained }] of Object.entries(minis)) {
    const keepers = Object.keys(pool).filter((pid) => pool[pid].base && pool[pid].country === "India"
      && pool[pid].role === "WK" && pool[pid].year === null);
    const squads = {}, sheets = {};
    for (const [team, contracts] of Object.entries(retained)) {
      const captain = keepers.pop();
      const players = Object.keys(contracts).sort((a, b) => Number(pool[b].country === "India") - Number(pool[a].country === "India"));
      squads[team] = { ...contracts, [captain]: pool[captain].base };
      sheets[team] = [{ from: 0, xi: [captain, ...players.slice(0, 10)], captain }];
    }
    const league = buildLeague(model, Math.min(year, IPL.year), null, { year, mode: "mini", carry: pool, squads, sheets, seat: "mi" });
    const season = simulateSeason(league, { seed: `mini-${year}` });
    assert.equal(season.matches.length, 74);
    assert.equal(season.teams.find((team) => team.user).captain, `${pool[sheets.mi[0].captain].name} (c)`);
  }
});

test("an auction XI change from the squad plays only in the matches after it", () => {
  const model = loadFixture("ipl");
  const domestic = Object.groupBy(Object.keys(IPL.players).filter((pid) => IPL.players[pid].country === "India"), (pid) => IPL.players[pid].slot);
  const squads = {}, captains = {};
  for (const key of model.season(IPL.year).teams) {
    const ids = [domestic.WK.pop(), ...domestic.BAT.splice(0, 6), ...domestic.BOWL.splice(0, 5)];
    squads[key] = Object.fromEntries(ids.map((pid) => [pid, 1]));
    captains[key] = ids[0];
  }
  const sheets = Object.fromEntries(Object.keys(squads).map((key) => [key, [{ from: 0, xi: Object.keys(squads[key]).slice(0, 11), captain: captains[key] }]]));
  const before = simulateSeason(buildLeague(model, IPL.year, null, { seat: "mi", squads, sheets }), { seed: "rotation" });
  const bench = Object.keys(squads.mi).find((pid) => !sheets.mi[0].xi.includes(pid));
  const changed = { ...sheets, mi: [...sheets.mi, { from: 20, xi: [...sheets.mi[0].xi.slice(0, 10), bench], captain: bench }] };
  const after = simulateSeason(buildLeague(model, IPL.year, null, { seat: "mi", squads, sheets: changed }), { seed: "rotation" });
  assert.deepEqual(after.matches.slice(0, 20), before.matches.slice(0, 20));
  const mi = after.teams.findIndex((team) => team.id === "mi");
  const named = (match) => match.cards.filter((card) => card.side === mi).flatMap((card) => [...card.batters, ...card.didNotBat])
    .some((row) => row.name.replace(/ \(c\)$/, "") === IPL.players[bench].name);
  const games = after.matches.filter((match) => match.a === mi || match.b === mi);
  assert.ok(games.some((match) => match.id > 20) && games.every((match) => named(match) === match.id > 20));
  assert.equal(after.teams[mi].captain, `${IPL.players[bench].name} (c)`);
  assert.throws(() => buildLeague(model, IPL.year, null, { seat: "mi", squads, sheets: { ...sheets, mi: [{ from: 0, xi: sheets.csk[0].xi, captain: captains.csk }] } }), /another squad/);
});

test("auction bench players without match cards can play and captain a season", () => {
  const model = loadFixture("ipl");
  const squads = {}, captains = {}, carry = {};
  for (const team of model.season(IPL.year).teams) {
    squads[team] = {};
    for (let index = 0; index < 11; index++) {
      const pid = `${team}-${index}`;
      const slot = index === 0 ? "WK" : index <= 5 ? "BAT" : "BOWL";
      carry[pid] = { name: pid, country: "India", slot, role: slot, rating: 50, year: null };
      squads[team][pid] = 0.3;
      if (!index) captains[team] = pid;
    }
  }
  const league = buildLeague(model, IPL.year, null, { year: IPL.year + 1, mode: 'mini', seat: 'csk', squads, sheets: sheetsFor(squads, captains), carry });
  const result = simulateSeason(league, { seed: 'bench' });
  assert.equal(result.matches.length, 74);
  assert.equal(result.teams.find((team) => team.user).captain, 'csk-0 (c)');
  assert.ok(result.lines.every((line) => Number.isFinite(line.runs)));
});

test("auction owners see the same 74 matches, using only the ten purchased XIs and their captains", () => {
  const model = loadFixture("ipl");
  const domestic = Object.groupBy(Object.keys(IPL.players).filter((pid) => IPL.players[pid].country === "India"), (pid) => IPL.players[pid].slot);
  const squads = {}, captains = {};
  for (const key of model.season(IPL.year).teams) {
    const ids = [domestic.WK.pop(), ...domestic.BAT.splice(0, 5), ...domestic.BOWL.splice(0, 5)];
    squads[key] = Object.fromEntries(ids.map((pid) => [pid, 1]));
    captains[key] = ids[0];
  }
  const play = (seat) => {
    const league = buildLeague(model, IPL.year, null, { seat, squads, sheets: sheetsFor(squads, captains) });
    for (const team of league.teams) {
      assert.deepEqual(new Set(team.players.map((player) => player.pid)), new Set(Object.keys(squads[team.key])));
      assert.equal(team.captain, `${IPL.players[captains[team.key]].name} (c)`);
    }
    return simulateSeason(league, { seed: "shared-auction" });
  };
  const host = play("rcb"), friend = play("csk");
  assert.equal(host.teams.find((t) => t.user).id, "rcb");
  assert.equal(friend.teams.find((t) => t.user).id, "csk");
  assert.equal(host.matches.length, 74);
  assert.equal(host.matches.at(-1).stage, "Final");
  assert.deepEqual(host.matches, friend.matches);
  assert.deepEqual(host.lines, friend.lines);
  assert.ok(host.lines.every((line) => Object.hasOwn(squads[line.team], line.pid)));
  squads.mi = squads.csk;
  assert.throws(() => play("mi"), /already belongs/);
});

test("fixtures: games per team and pair counts for each league size", () => {
  const rng = () => makeRng("fixtures");
  const ipl = buildFixtures({ schedule: "ipl10", rounds: 2 }, 10, rng());
  assert.equal(ipl.flat().length, 70);
  assert.deepEqual(new Set(gamesPerTeam(ipl, 10)), new Set([14]));
  const pairs = new Map();
  ipl.flat().forEach(([a, b]) => { assert.notEqual(a, b); const key = [a, b].sort().join("-"); pairs.set(key, (pairs.get(key) || 0) + 1); });
  assert.equal([...pairs.values()].filter((count) => count === 2).length, 25, "ten in-group pairs per group and the five paired teams meet twice");
  assert.equal([...pairs.values()].filter((count) => count === 1).length, 20, "the other twenty cross-group pairs meet once");
  const bbl = buildFixtures(leagueFormat(loadFixture("bbl"), 8), 8, rng());
  assert.deepEqual(new Set(gamesPerTeam(bbl, 8)), new Set([10]));
  assert.equal(new Set(bbl.flat().map(([a, b]) => [a, b].sort().join("-"))).size, 28);
  assert.equal(buildFixtures({ schedule: "double", rounds: 2 }, 8, rng()).flat().length, 56);
  assert.deepEqual(new Set(gamesPerTeam(buildFixtures({ schedule: "double", rounds: 2 }, 9, rng()), 9)), new Set([16]));
  assert.deepEqual(new Set(gamesPerTeam(buildFixtures({ schedule: "double", rounds: 2 }, 5, rng()), 5)), new Set([8]));
  assert.equal(buildFixtures({ schedule: "single", rounds: 1 }, 10, rng()).flat().length, 45);
  for (const round of ipl) assert.equal(new Set(round.flat()).size, round.length * 2, "nobody plays twice in a round");
});

test("table: points, net run rate (all out = full overs) and the tie-break order", () => {
  const teams = ["a", "b", "c"].map((id) => ({ id, name: id, code: id }));
  const league = (a, b, winner, runsA, wktsA, ballsA, runsB, wktsB, ballsB) => ({ stage: "League", a, b, winner, inns: [{ side: a, runs: runsA, wkts: wktsA, balls: ballsA }, { side: b, runs: runsB, wkts: wktsB, balls: ballsB }] });
  const table = computeTable([league(0, 1, 0, 160, 6, 120, 100, 10, 90), league(1, 2, 1, 150, 5, 120, 120, 8, 120), league(2, 0, 2, 140, 4, 120, 139, 7, 120)], teams, { points: { win: 2, tie: 1, draw: 1 } }, 20);
  const row = (id) => table.find((r) => r.id === id);
  assert.deepEqual([row("a").w, row("a").pts], [1, 2]);
  assert.equal(table.map((r) => r.pts).join(), "2,2,2");
  assert.ok(Math.abs(row("a").nrr - ((160 + 139) / (20 + 20) - (100 + 140) / (20 + 20))) < 1e-9, "all-out side is charged the full 20 overs");
  assert.deepEqual(table.map((r) => r.id), table.slice().sort((x, y) => y.pts - x.pts || y.w - x.w || y.nrr - x.nrr).map((r) => r.id));
});

test("Test points use WTC values and no net run rate", () => {
  const teams = ["a", "b"].map((id) => ({ id, name: id, code: id }));
  const table = computeTable([{ stage: "League", a: 0, b: 1, winner: null, draw: true, inns: [] }, { stage: "League", a: 1, b: 0, winner: 1, inns: [] }], teams, { points: { win: 12, tie: 6, draw: 4 } }, null);
  assert.deepEqual(table.map((r) => [r.id, r.pts]), [["b", 16], ["a", 4]]);
});

test("league formats per competition", () => {
  assert.equal(leagueFormat(loadFixture("ipl"), 10).playoff, "page");
  assert.equal(leagueFormat(loadFixture("wpl"), 5).playoff, "elim3");
  assert.equal(leagueFormat(loadFixture("odi"), 10).playoff, "semis");
  assert.equal(leagueFormat(loadFixture("test"), 9).playoff, "final2");
});

test("a season is reproducible from its seed and ends with a bracket that matches the format", () => {
  const topFour = ["Qualifier 1", "Eliminator", "Qualifier 2", "Final"];
  const checks = [["ipl", 2024, topFour, 70], ["bbl", 2026, topFour, 40], ["sa20", 2026, topFour, 30],
    ["wpl", 2025, ["Eliminator", "Final"], 20], ["t20i", 2024, ["Semi-final 1", "Semi-final 2", "Final"], null], ["test", 2024, ["Final"], null]];
  for (const [id, year, stages, leagueMatches] of checks) {
    const league = buildLeague(loadFixture(id), year);
    const a = simulateSeason(league, { seed: "seed-1" });
    const b = simulateSeason(league, { seed: "seed-1" });
    assert.deepEqual(a.table.map((r) => [r.id, r.pts]), b.table.map((r) => [r.id, r.pts]), id);
    assert.equal(a.champion, b.champion);
    assert.deepEqual(a.matches.filter((m) => m.stage !== "League").map((m) => m.stage), stages, id);
    if (leagueMatches) assert.equal(a.matches.filter((m) => m.stage === "League").length, leagueMatches, id);
    const final = a.matches[a.matches.length - 1];
    assert.equal(final.resolved, a.champion);
    assert.equal(a.finish[a.champion], 1);
    assert.equal(a.finish[a.runnerUp], 2);
    assert.equal(new Set(a.finish.filter((f) => f === 1)).size, 1);
    assert.ok(a.awards.runs.length && a.awards.wickets.length, id);
  }
  const league = buildLeague(loadFixture("ipl"), 2024);
  const champions = new Set(["x", "y", "z", "w", "v"].map((seed) => simulateSeason(league, { seed, record: false }).champion));
  assert.ok(champions.size > 1, "different seeds give different seasons");
});

test("season lines are consistent: wins add up, runs add up, awards come from the lines", () => {
  const league = buildLeague(loadFixture("ipl"), 2024);
  const season = simulateSeason(league, { seed: "lines" });
  const leagueMatches = season.matches.filter((m) => m.stage === "League");
  assert.equal(sum(season.table.map((r) => r.w)), leagueMatches.length);
  assert.equal(sum(season.table.map((r) => r.p)), leagueMatches.length * 2);
  const runs = sum(season.lines.map((l) => l.runs));
  const inningsRuns = sum(season.matches.flatMap((m) => m.cards.map((c) => sum(c.batters.map((b) => b.runs)))));
  assert.equal(runs, inningsRuns);
  assert.equal(season.awards.runs[0].runs, Math.max(...season.lines.map((l) => l.runs)));
  assert.ok(season.lines.every((l) => l.m >= 1));
  assert.equal(sum(season.lines.map((l) => l.mom)), season.matches.length);
});

test("one person, one team: the user's players are replaced in the real sides", () => {
  const model = loadFixture("ipl");
  const rules = rulesFor(model);
  const year = 2024;
  const taken = model.roster("mi", year).slice(0, 3).map((e) => e.card);
  const xi = autoPick(model.seasonCards(year), rules, { locked: taken });
  const league = buildLeague(model, year, { cards: xi, slot: "kkr", name: "Dream XI" });
  const mine = league.teams.find((t) => t.user);
  assert.equal(mine.id, USER);
  assert.equal(league.teams.length, model.season(year).teams.length);
  const takenPids = new Set(xi.map((c) => c.pid));
  for (const team of league.teams.filter((t) => !t.user)) {
    assert.equal(team.players.length, 11);
    assert.ok(team.players.every((p) => !takenPids.has(p.pid)), `${team.name} still has a taken player`);
    assert.ok(team.players.some((p) => p.keeper), `${team.name} keeps a keeper`);
  }
  assert.ok(!league.teams.some((t) => t.key === "kkr" && !t.user), "the user takes over the slot");
});

test("a hand-made batting order is kept, and new cards slot in by usual position", () => {
  const model = loadFixture("ipl");
  const xi = autoPick(model.seasonCards(2024), rulesFor(model)).reverse();
  const league = buildLeague(model, 2024, { cards: xi, slot: "kkr", name: "Dream XI" });
  assert.deepEqual(league.teams.find((t) => t.user).players.map((p) => p.pid), xi.map((c) => c.pid));
  const cards = [{ pid: "a", pos: 1 }, { pid: "b", pos: 5 }, { pid: "c", pos: 3 }];
  assert.deepEqual(insertCard(cards, { pid: "d", pos: 4 }).map((c) => c.pid), ["a", "d", "b", "c"]);
  assert.deepEqual(insertCard(cards, { pid: "e", pos: null }).map((c) => c.pid), ["a", "b", "c", "e"]);
});

test("the captain is marked (c) everywhere his name appears, and does not change a single result", () => {
  const model = loadFixture("ipl");
  const rules = rulesFor(model);
  const xi = autoPick(model.seasonCards(2024), rules);
  const captain = xi[3];
  const play = (withCaptain) => simulateSeason(buildLeague(model, 2024, { cards: xi, slot: "kkr", name: "Dream XI", captain: withCaptain ? captain.pid : undefined }), { seed: "cap" });
  const plain = play(false);
  const led = play(true);
  assert.equal(led.teams.find((t) => t.user).captain, `${captain.player.name} (c)`);
  assert.ok(led.lines.some((line) => line.pid === captain.pid && line.name === `${captain.player.name} (c)`));
  const names = led.matches.flatMap((m) => m.cards.flatMap((card) => card.batters.map((b) => b.name)));
  assert.ok(names.includes(`${captain.player.name} (c)`) && !names.includes(captain.player.name));
  const strip = (season) => JSON.stringify(season.matches.map((m) => [m.winner, m.text, m.inns]));
  assert.equal(strip(led), strip(plain), "same seed, same results with or without a captain");
  assert.equal(plain.teams.find((t) => t.user).captain, undefined);
});

test("rules explain each violation, and auto-pick builds a legal XI under the cap", () => {
  const model = loadFixture("ipl");
  const rules = rulesFor(model);
  const pool = model.seasonCards(2024);
  const xi = autoPick(pool, rules);
  const verdict = validateXI(xi, rules);
  assert.ok(verdict.ok, verdict.errors.join("; "));
  assert.ok(verdict.summary.price <= rules.cap);
  assert.ok(verdict.summary.overseas <= rules.maxOverseas);
  const weak = pool.filter((c) => c.rating.ovr < 30);
  const bad = validateXI(weak.slice(0, 11), rules);
  assert.ok(!bad.ok && bad.errors.length >= 1);
  const overseas = pool.filter((c) => isOverseas(c, rules)).slice(0, 6);
  assert.ok(validateXI([...overseas, ...xi.slice(0, 5)], rules).errors.some((e) => /overseas/i.test(e)));
  assert.ok(validateXI(xi.filter((c) => c.player.role !== "WK").slice(0, 10), rules).errors.some((e) => /keeper|Pick exactly/.test(e)));
  const duplicate = validateXI([xi[0], xi[0], ...xi.slice(2)], rules);
  assert.ok(!duplicate.ok);
  assert.deepEqual(orderXI(xi).map((c) => c.pos || 11), orderXI(xi).map((c) => c.pos || 11).slice().sort((a, b) => a - b));
  assert.equal(summarise(xi, rules).count, 11);
});

test("real sides are legal XIs too (keeper, batting and bowling)", () => {
  for (const id of ["ipl", "t20i", "odi", "test"]) {
    const model = loadFixture(id);
    const rules = rulesFor(model);
    const year = model.playableYears[model.playableYears.length - 1];
    for (const key of model.season(year).teams) {
      const xi = usualXI(model, key, year, rules);
      assert.equal(xi.length, 11, `${id} ${key}`);
      const s = summarise(xi, rules);
      assert.ok(s.keepers >= 1 && s.options >= rules.options - 1, `${id} ${key} ${JSON.stringify(s)}`);
    }
  }
});

test("stronger XIs beat weaker XIs, monotonic across rating bands", () => {
  const model = loadFixture("ipl");
  const rules = rulesFor(model);
  const year = 2024;
  const pool = model.seasonCards(year);
  const lax = { ...rules, cap: 400, maxOverseas: null };
  const strong = autoPick(pool, lax);
  const middle = autoPick(pool, { ...rules, cap: 100 });
  // The weakest legal XI: auto-pick on negated value.
  const weak = autoPick(pool.map((c) => ({ ...c, value: -c.value, price: 1 })), lax).map((c) => pool.find((p) => p.id === c.id));
  const win = (xi) => strengthOf(buildLeague(model, year, { cards: xi, slot: "csk", name: "Test XI" }), USER, { matches: 600, seed: "band" }).winPct;
  const [s, m, w] = [win(strong), win(middle), win(weak)];
  assert.ok(s > m && m > w, `bands ${s.toFixed(2)} > ${m.toFixed(2)} > ${w.toFixed(2)}`);
  assert.ok(s > 0.7 && w < 0.3);
});

test("odds add up, intervals contain the estimate and the story reads", () => {
  const model = loadFixture("wpl");
  const league = buildLeague(model, 2025);
  const odds = simulateOdds(league, { runs: 120, seed: "odds-test" });
  assert.equal(odds.runs, 120);
  assert.equal(sum(odds.teams.map((t) => t.titles)), odds.runs);
  assert.deepEqual(odds.lines, []);
  assert.ok(Math.abs(sum(odds.teams.map((t) => t.titlePct)) - 1) < 1e-9);
  assert.ok(odds.teams.every((t) => t.titleCi[0] <= t.titlePct && t.titlePct <= t.titleCi[1]));
  assert.ok(odds.teams.every((t) => Math.abs(sum(t.finish) - 1) < 1e-9));
  const [low, high] = wilson(30, 100);
  assert.ok(low < 0.3 && high > 0.3 && low > 0.2 && high < 0.41);
  const xi = autoPick(model.seasonCards(2025), rulesFor(model));
  const mine = buildLeague(model, 2025, { cards: xi, slot: "upw", name: "Mine" });
  assert.match(seasonStory(simulateSeason(mine, { seed: "story" })), /^Finished \d(st|nd|rd|th) in the league/);
});

test("odds count only completed seasons and reproduce the XI's full scorecards including playoffs", () => {
  const model = loadFixture("ipl");
  const cards = autoPick(model.seasonCards(2024), rulesFor(model));
  const league = buildLeague(model, 2024, { cards, slot: "kkr", name: "My XI" });
  const me = league.teams.findIndex((team) => team.user);
  const seasons = [0, 1, 2, 3].map((i) => simulateSeason(league, { seed: `totals:${i}` }));
  let remaining = seasons.length;
  const odds = simulateOdds(league, { runs: 100, seed: "totals", shouldStop: () => remaining-- === 0 });
  assert.equal(odds.runs, seasons.length);
  assert.equal(odds.teams[me].titles, seasons.filter((s) => s.champion === me).length);
  assert.equal(odds.teams[me].titlePct, odds.teams[me].titles / seasons.length);
  const games = seasons.flatMap((s) => s.matches.filter((m) => m.a === me || m.b === me));
  assert.ok(games.some((m) => m.stage !== "League"));
  const innings = games.flatMap((game) => game.cards.filter((card) => card.side === me));
  assert.equal(odds.teamMatches, games.length);
  assert.equal(odds.teamRuns, sum(innings.map((inn) => inn.runs)));
  assert.equal(sum(odds.lines.map((l) => l.runs)), odds.teamRuns - sum(innings.map((inn) => inn.extras.total)));
  assert.deepEqual(new Set(odds.lines.map((l) => l.pid)), new Set(cards.map((c) => c.pid)));
  for (const line of odds.lines) {
    const parts = seasons.map((s) => s.lines.find((l) => l.team === USER && l.pid === line.pid));
    assert.equal(line.m, games.length);
    for (const key of ["inns", "no", "runs", "balls", "sixes", "wkts", "bowlRuns", "bowlBalls", "ct", "mom"]) {
      assert.equal(line[key], sum(parts.map((part) => part[key])), `${line.name} ${key}`);
    }
    assert.equal(line.hs, Math.max(...parts.map((part) => part.hs)));
    const best = parts.sort((a, b) => b.bestW - a.bestW || a.bestR - b.bestR)[0];
    assert.deepEqual([line.bestW, line.bestR], [best.bestW, best.bestR]);
    assert.ok(Math.abs(line.points - sum(parts.map((part) => part.points))) < 1e-8);
  }
  assert.throws(() => simulateOdds(league, { shouldStop: () => true }), /No seasons/);
});
