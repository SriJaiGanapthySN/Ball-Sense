import test from "node:test";
import assert from "node:assert/strict";
import seedrandom from "seedrandom";
import { BALLS, dealOver, pace, playShot, realOutcome, setField } from "./findTheGap.js";

const angleOf = (f) => Math.atan2(f.x, -f.y) * 180 / Math.PI;

test("an over is six real balls with legal fields that mirror for left-handers", () => {
  for (const seed of ["one", "two", "three"]) {
    for (const ball of dealOver(seedrandom(seed))) {
      assert.equal(ball.field.length, 11);
      const deep = ball.field.filter((f) => f.deep).length;
      assert.ok(deep <= (ball.over <= 6 ? 2 : 5), `${deep} deep fielders in over ${ball.over}`);
      assert.ok(ball.batter.name && ball.bowler.name && realOutcome(ball));
    }
  }
  assert.equal(dealOver(seedrandom("x")).length, BALLS);
  const ball = { over: 10, kind: "pace", batter: { hand: "R" } };
  const right = setField(ball, seedrandom("m"));
  const left = setField({ ...ball, batter: { hand: "L" } }, seedrandom("m"));
  assert.deepEqual(left.map((f) => -f.x), right.map((f) => f.x));
  assert.equal(pace("Right arm Legbreak googly"), "spin");
  assert.equal(pace("Right arm Fast"), "fast");
  assert.equal(pace("Left arm Fast medium"), "medium");
});

test("timing and aim decide the shot: pure finds six unless a deep fielder is right there", () => {
  const ball = { kind: "pace", window: 0.08, out: "", over: 10, batter: { hand: "R" } };
  ball.field = setField(ball, seedrandom("field"));
  const deep = ball.field.find((f) => f.deep);
  const ring = ball.field.find((f) => !f.deep && f.key !== "keeper");
  const gaps = Array.from({ length: 360 }, (_, a) => a - 180)
    .filter((a) => ball.field.every((f) => Math.abs(((angleOf(f) - a + 540) % 360) - 180) > 20));
  assert.ok(gaps.length, "the field leaves a gap");
  assert.equal(playShot(ball, gaps[0], 0.72).runs, 6);
  assert.equal(playShot(ball, angleOf(deep), 0.72).out, "caught");
  assert.equal(playShot(ball, gaps[0], 0.72 + 0.05).runs, 4);
  assert.ok(playShot(ball, angleOf(ring), 0.72 + 0.05).runs <= 1);
  assert.equal(playShot(ball, gaps[0], null).runs, 0);
  assert.equal(playShot({ ...ball, out: "bowled" }, gaps[0], null).out, "bowled");
  assert.equal(playShot(ball, gaps[0], 0.99, () => 0).out, "caught");
});
