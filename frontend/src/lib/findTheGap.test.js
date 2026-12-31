import test from "node:test";
import assert from "node:assert/strict";
import seedrandom from "seedrandom";
import { BALLS, chaseState, dealChase, dealOver, gapRound, pace, playShot, PURE, readShot, realOutcome, recordOver, setField, shareText, suits } from "./findTheGap.js";
import { gameLink } from "./siteLinks.js";

test("a shared over repeats the deliveries, field and difficulty in either mode", () => {
  for (const mode of ["practice", "chase"]) {
    const original = gapRound(`?seed=slip&level=hard&mode=${mode}`);
    const link = new URL(gameLink(new URL("https://cricket.example/?room=ABC234"), "gap", 6, original));
    assert.deepEqual(gapRound(link.search), original);
    assert.doesNotMatch(link.search, /room|balls|field/);
  }
  assert.throws(() => gapRound("?level=toString"), /Invalid/);
});

const angleOf = (f) => Math.atan2(f.x, -f.y) * 180 / Math.PI;
const clear = (field, margin) => Array.from({ length: 360 }, (_, a) => a - 180)
  .filter((a) => field.every((f) => f.key === "keeper" || Math.abs(((angleOf(f) - a + 540) % 360) - 180) > margin));

test("practice overs and chases are six real balls with legal fields that mirror for left-handers", () => {
  for (const seed of ["one", "two", "three"]) {
    for (const ball of dealOver(seedrandom(seed)).balls) {
      assert.equal(ball.field.length, 11);
      assert.ok(ball.field.filter((f) => f.deep).length <= (ball.over <= 6 ? 2 : 5));
      assert.ok(ball.batter.name && ball.bowler.name && ball.length && realOutcome(ball));
    }
  }
  const { chase, balls } = dealChase(seedrandom("chase"));
  assert.equal(balls.length, BALLS);
  assert.ok(chase.need >= 4 && chase.wickets >= 2 && chase.result);
  assert.ok(balls.every((ball) => ball.over === 20 && ball.field.filter((f) => f.deep).length <= 5));
  const ball = { over: 10, kind: "pace", batter: { hand: "R" } };
  const right = setField(ball, seedrandom("m"));
  const left = setField({ ...ball, batter: { hand: "L" } }, seedrandom("m"));
  assert.deepEqual(left.map((f) => -f.x), right.map((f) => f.x));
  assert.equal(pace("Right arm Legbreak googly"), "spin");
  assert.equal(pace("Right arm Fast"), "fast");
  assert.equal(pace("Left arm Fast medium"), "medium");
});

test("shot type, timing, length and the field decide each ball, and the batter can read the danger first", () => {
  const ball = { kind: "pace", out: "", over: 10, side: 1, length: "full", batter: { hand: "R" } };
  ball.field = setField(ball, seedrandom("field"));
  const gap = clear(ball.field, 20)[0];
  const deep = ball.field.find((f) => f.deep);
  const ring = ball.field.find((f) => !f.deep && f.key !== "keeper");
  assert.ok(gap !== undefined, "the field leaves a gap");
  assert.equal(playShot(ball, gap, PURE, "lofted").runs, 6);
  assert.equal(playShot(ball, angleOf(deep), PURE, "lofted").out, "caught");
  assert.equal(readShot(ball, angleOf(deep), "lofted").tone, "bad");
  assert.equal(playShot(ball, gap, PURE + 0.04, "ground").runs, 4);
  assert.ok(playShot(ball, angleOf(ring), PURE + 0.04, "ground").runs <= 1);
  assert.equal(readShot(ball, angleOf(ring), "ground").tone, "bad");
  assert.ok(playShot(ball, gap, PURE, "defend").runs <= 1);
  assert.equal(playShot(ball, gap, null).runs, 0);
  assert.equal(playShot({ ...ball, out: "bowled" }, gap, null).out, "bowled");
  assert.equal(playShot(ball, gap, 0.99, "ground", "normal", () => 0).out, "caught");
  assert.equal(playShot({ ...ball, length: "yorker" }, gap, PURE + 0.12, "lofted").out, "bowled");
  assert.ok(suits(ball, 0) && !suits({ ...ball, length: "short" }, 0));
  assert.ok(suits({ ...ball, length: "short", side: -1 }, 90), "a left-hander pulls to the other side");
});

test("chases end on the target, the last wicket or the sixth ball, and records keep bests", () => {
  const chase = { need: 10, wickets: 2, bat: "CSK" };
  const r = (runs, out = "") => ({ runs, out });
  assert.equal(chaseState(chase, [r(6), r(4)]), "won");
  assert.equal(chaseState(chase, [r(0, "caught"), r(0, "bowled")]), "lost");
  assert.equal(chaseState(chase, [r(4), r(1)]), "on");
  assert.equal(chaseState(chase, [r(4), r(4), r(1), r(0), r(0), r(0)]), "tied");
  assert.match(shareText({ mode: "chase", chase }, [r(6), r(4)]), /needed 10 off 6\. I won it \(10\/0\)\.\n6 4/);
  let records = recordOver({}, { mode: "practice", runs: 14 });
  records = recordOver(records, { mode: "practice", runs: 9 });
  records = recordOver(records, { mode: "chase", runs: 12, state: "won" });
  assert.deepEqual([records.best, records.chasesPlayed, records.chasesWon, records.history.length], [14, 1, 1, 3]);
});
