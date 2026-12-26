import test from "node:test";
import assert from "node:assert/strict";
import { applyChaseBall, CHASE_SCENARIOS, createChaseState, resolveChaseBall } from "./chaseGame.js";

test("chase scenarios cover easy, medium and hard with valid targets", () => {
  for (const tier of ["easy", "medium", "hard"]) {
    assert.ok(CHASE_SCENARIOS[tier].length >= 3);
    for (const s of CHASE_SCENARIOS[tier]) {
      assert.ok(s.target > s.startRuns);
      assert.ok(s.startWickets < s.wicketLimit);
      assert.ok(s.startBalls < s.totalOvers * 6);
    }
  }
});

test("applyChaseBall detects win when target is reached and loss on all-out or overs finished", () => {
  const hard = CHASE_SCENARIOS.hard[0]; // 24 needed off 6 balls, 2 wickets left
  let st = createChaseState(hard);
  st = applyChaseBall(st, { runs: 6, wicket: false, dismissal: null, length: "full toss", shot: "loft" }, () => 0.2);
  assert.equal(st.finished, false);
  assert.equal(st.runs, hard.startRuns + 6);

  // Two wickets -> all out -> lost
  st = applyChaseBall(st, { runs: 0, wicket: true, dismissal: "bowled", length: "yorker", shot: "loft" }, () => 0.2);
  assert.equal(st.finished, false);
  st = applyChaseBall(st, { runs: 0, wicket: true, dismissal: "caught", length: "good length", shot: "loft" }, () => 0.2);
  assert.equal(st.finished, true);
  assert.equal(st.won, false);

  // Winning scenario
  let winSt = createChaseState(CHASE_SCENARIOS.easy[1]); // 18 needed
  for (const r of [6, 6, 6]) {
    winSt = applyChaseBall(winSt, { runs: r, wicket: false, dismissal: null, length: "full toss", shot: "loft" }, () => 0.3);
  }
  assert.equal(winSt.finished, true);
  assert.equal(winSt.won, true);
});

test("resolveChaseBall returns valid runs or wicket outcome", () => {
  const out = resolveChaseBall({ shot: "attack", length: "good length", difficulty: "medium", rng: () => 0.5 });
  assert.equal(typeof out.runs, "number");
  assert.equal(typeof out.wicket, "boolean");
});
