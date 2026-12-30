import test from "node:test";
import assert from "node:assert/strict";
import { battingLine, bowlingLine, CONFIG, NBAT, NBOWL, priceOf, shrink } from "./dreamModel.js";
import { loadFixture } from "./dreamFixtures.js";

const rates = [0.4, 0.3, 0.05, 0, 0.12, 0.08, 0.05];
const league = () => Float64Array.from([0, 1, 2].flatMap(() => rates));

// A batter who hits sixes at double the league rate, observed over `balls` balls (split evenly over the phases).
function sixHitter(balls) {
  const each = balls / 3;
  const O = Float64Array.from([0, 1, 2].flatMap(() => rates.map((rate, o) => each * rate * (o === 5 ? 2 : 1))));
  const E = Float64Array.from([0, 1, 2].flatMap(() => rates.map((rate) => each * rate)));
  return { O, E, n: [each, each, each] };
}

test("shrinkage pulls small samples to the bucket and leaves large samples near the raw rate", () => {
  const sixes = (balls) => {
    const { O, E, n } = sixHitter(balls);
    return shrink(O, E, E.slice(), n, balls, 120, 50, NBAT)[5];
  };
  assert.ok(sixes(12) < 1.25, "12 balls barely moves the six rate");
  assert.ok(sixes(6000) > 1.7, "6,000 balls nearly shows the full doubling");
  assert.ok(sixes(60) < sixes(600) && sixes(600) < sixes(6000), "more evidence means less shrinkage");
});

test("a noisy outcome (dismissals) needs far more balls than a frequent one", () => {
  const O = Float64Array.from([0, 1, 2].flatMap(() => rates.map((rate, o) => 100 * rate * (o === 4 || o === 6 ? 2 : 1))));
  const E = Float64Array.from([0, 1, 2].flatMap(() => rates.map((rate) => 100 * rate)));
  const idx = shrink(O, E, E.slice(), [100, 100, 100], 300, 120, 50, NBAT);
  assert.ok(idx[4] > idx[6], "doubled fours are believed sooner than doubled wickets");
});

test("a player with no balls is exactly his bucket", () => {
  const E = Float64Array.from([0, 1, 2].flatMap(() => rates));
  const bucket = E.map((value) => value * 1.5);
  const idx = shrink(new Float64Array(21), E, bucket, [0, 0, 0], 0, 120, 50, NBAT);
  assert.ok(idx.every((value, i) => Math.abs(value - 1.5) < 1e-9 || E[i] === 0));
});

test("price rises with rating and stays within the credit range", () => {
  const prices = Array.from({ length: 99 }, (_, i) => priceOf(i + 1));
  assert.ok(prices.every((price, i) => i === 0 || price >= prices[i - 1]));
  assert.deepEqual([prices[0], prices[98]], [1, 20]);
});

test("derived batting and bowling lines", () => {
  const bat = battingLine({ inns: 10, no: 2, runs: 400, balls: 250, hs: 90, hsno: 0, fours: 30, sixes: 10, fifties: 3, hundreds: 0, ducks: 1 });
  assert.equal(bat.avg, 50);
  assert.equal(bat.sr, 160);
  const bowl = bowlingLine({ inns: 5, balls: 90, runs: 120, wkts: 6, bbw: 3, bbr: 20, w3: 1, w5: 0, maidens: 0 }, null);
  assert.equal(bowl.overs, "15");
  assert.equal(bowl.econ, 8);
  assert.equal(bowl.best, "3/20");
});

test("IPL model: indices are positive, ratings in range, ids unique and careers add up", () => {
  const model = loadFixture("ipl");
  assert.equal(model.cards.size, new Set(model.cards.keys()).size);
  for (const card of model.cards.values()) {
    assert.ok(card.idxBat.every((value) => value > 0) && card.idxBowl.every((value) => value > 0), card.id);
    assert.ok(card.rating.ovr >= 1 && card.rating.ovr <= 99 && card.rating.bat >= 1 && card.rating.bowl <= 99, card.id);
    assert.equal(card.price, priceOf(card.rating.ovr));
  }
  const kohli = Object.values(model.players).find((player) => player.name === "Virat Kohli").id;
  const seasons = model.playerCards(kohli);
  const career = model.careers.get(kohli);
  assert.equal(career.bat.runs, seasons.reduce((total, card) => total + card.bat.runs, 0));
  assert.equal(career.bat.hs, Math.max(...seasons.map((card) => card.bat.hs)));
  assert.equal(model.card(`${kohli}:2016`).bat.runs, 973);
});

test("league-average usage reproduces each season's totals (indices are drift-corrected)", () => {
  const model = loadFixture("ipl");
  for (const year of [2012, 2024]) {
    const base = model.bases[year].Lb;
    const implied = new Float64Array(21), observed = new Float64Array(21);
    for (const card of model.seasonCards(year)) {
      if (!card.counts.b) continue;
      for (let p = 0; p < 3; p += 1) {
        let balls = 0;
        for (let o = 0; o < NBAT; o += 1) balls += card.counts.b[p * NBAT + o];
        for (let o = 0; o < NBAT; o += 1) {
          implied[p * NBAT + o] += balls * base[p * NBAT + o] * card.idxBat[p * NBAT + o];
          observed[p * NBAT + o] += card.counts.b[p * NBAT + o];
        }
      }
    }
    for (const at of [4, 5, 6, 11, 12, 13]) assert.ok(Math.abs(implied[at] / observed[at] - 1) < 0.02, `${year} outcome ${at}`);
  }
});

test("ratings separate role and quality sensibly", () => {
  const model = loadFixture("ipl");
  const by = (name) => model.careers.get(Object.values(model.players).find((player) => player.name === name).id);
  assert.ok(by("Virat Kohli").rating.bat > 70 && by("Virat Kohli").rating.bowl < 30);
  assert.ok(by("Jasprit Bumrah").rating.bowl > 70 && by("Jasprit Bumrah").rating.bat < 30);
  assert.ok(by("Andre Russell").rating.bat > 60 && by("Andre Russell").rating.bowl > 60);
  assert.ok(by("Jasprit Bumrah").capacity === CONFIG.T20.maxOvers);
});

test("captaincy records come from the captain lists and match real figures", () => {
  const ipl = loadFixture("ipl");
  const id = (model, name) => Object.values(model.players).find((player) => player.name === name).id;
  assert.ok(ipl.captained(id(ipl, "MS Dhoni")) > 200 && ipl.captained(id(ipl, "Virat Kohli")) > 130);
  const never = Object.values(ipl.players).find((player) => !(player.id in ipl.data.captains));
  assert.strictEqual(ipl.captained(never.id), 0, "never captained: zero, not undefined");
  const test = loadFixture("test");
  assert.ok(test.captained(id(test, "Ricky Ponting")) === 77 && test.captained(id(test, "Graeme Smith")) > 100);
  for (const name of ["ipl", "wpl", "t20i", "odi", "test"]) {
    const model = loadFixture(name);
    const entries = Object.entries(model.data.captains);
    assert.ok(entries.length >= 8, name);
    assert.ok(entries.every(([pid, n]) => model.players[pid] && Number.isInteger(n) && n > 0), `${name}: every captain is a known player with a positive count`);
  }
});

test("namesake markers from the registry are not shown in player names", () => {
  for (const id of ["ipl", "wpl", "t20i", "odi", "test"]) {
    const model = loadFixture(id);
    assert.ok(Object.values(model.players).every((player) => !/\(\d+\)$/.test(player.name) && !/\(\d+\)$/.test(player.full)), id);
  }
  const t20i = loadFixture("t20i");
  assert.ok(Object.values(t20i.players).some((player) => player.name === "Mohammad Nawaz"), "Mohammad Nawaz (3) shows as Mohammad Nawaz");
});

test("every competition loads with consistent field shapes", () => {
  for (const id of ["ipl", "wpl", "t20i", "odi", "test"]) {
    const model = loadFixture(id);
    assert.ok(model.playableYears.length >= 4, id);
    const card = model.cards.values().next().value;
    assert.equal(card.idxBat.length, 3 * NBAT);
    assert.equal(card.idxBowl.length, 3 * NBOWL);
  }
});
