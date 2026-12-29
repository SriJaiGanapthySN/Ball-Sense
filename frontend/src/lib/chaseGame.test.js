import test from "node:test";
import assert from "node:assert/strict";
import { applyChaseBall, BOWLING_LENGTHS, CHASE_SCENARIOS, createChaseState, resolveChaseBall } from "./chaseGame.js";
import { BATTER_HOME, bowlingFrame, bowlingPlan, chasePlayback, deliveryRunningFrame, deliveryShotPlan, pitchPoint, returnTimeline, shotPosition, stanceSide, umpireSignalFrame } from "./cricketPresentation.js";
import { defaultMatch, inningsPlayers, matchTeams } from "./iplGame.js";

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

test("a chase opens with a set pair; runs follow the batter and replacements start at zero", () => {
  const { you, computer } = matchTeams(defaultMatch);
  for (const scenario of Object.values(CHASE_SCENARIOS).flat()) {
    const card = (balls) => inningsPlayers(you, computer, balls, scenario);
    const start = card([]);
    assert.ok(start.batters.every((line) => line.runs > 0 && line.balls > 0));
    assert.ok(start.striker.runs + start.partner.runs < scenario.startRuns);
    assert.ok(start.striker.balls + start.partner.balls <= scenario.startBalls - scenario.startWickets);
    const single = { ball: scenario.startBalls + 1, runs: 1, batRuns: 1 };
    const after = card([single]);
    assert.equal(after.striker.pid, start.partner.pid);
    assert.equal(after.partner.runs, start.striker.runs + 1);
    assert.equal(after.partner.balls, start.striker.balls + 1);
    const wicket = card([single, { ball: single.ball + 1, wicket: true, runs: 0, batRuns: 0, dismissal: "caught" }]);
    assert.deepEqual([wicket.striker.runs, wicket.striker.balls], [0, 0]);
    assert.deepEqual(wicket.partner, after.partner);
    assert.deepEqual(card([]), start);
  }
});

test("the non-striker changes sides with the bowler and runs from that crease for either batting hand", () => {
  for (const spin of [true, false]) {
    for (const hand of ["R", "L"]) {
      const batterX = BATTER_HOME[0] * stanceSide(hand);
      for (const ball of [105, 106]) {
        const plan = bowlingPlan(ball, spin);
        for (const progress of [0, 0.58, 0.8, 1]) {
          const bowlerX = bowlingFrame(progress, "good length", null, hand, plan).position[0];
          assert.ok(bowlerX * plan.nonStrikerX < 0);
        }
        const run = (time) => deliveryRunningFrame({ runs: 1, ball }, time, null, batterX, plan.nonStrikerX);
        assert.equal(run(500).runnerX, plan.nonStrikerX);
        assert.ok(Math.abs(run(1115).runnerX - run(1115).batterX) > 1);
        assert.equal(run(2000).batterX, plan.nonStrikerX);
        assert.equal(run(2000).runnerX, batterX);
      }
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

test("a leave passes the stumps to the keeper; a defensive dot stays in front of the batter", () => {
  const start = createChaseState(CHASE_SCENARIOS.easy[0]);
  const play = (shot) => applyChaseBall(start, resolveChaseBall({ shot, length: "good length", rng: () => 0 }), () => 0.4);
  const leave = play("leave");
  const block = play("defend");
  for (const game of [leave, block]) {
    assert.equal(game.runs, start.runs);
    assert.equal(game.balls, start.balls + 1);
    const ball = game.lastBall;
    assert.deepEqual(shotPosition(ball, deliveryShotPlan(ball), 0), bowlingFrame(1, ball.length, ball.shot).ball);
  }
  const path = deliveryShotPlan(leave.lastBall);
  assert.ok(path.target[2] > 10 && Math.abs(path.target[0]) > 0.3);
  assert.ok(deliveryShotPlan(block.lastBall).target[2] < 7);
});

test("the bounce cue matches the actual flight and never points to the ground for a full toss", () => {
  for (const length of BOWLING_LENGTHS) {
    const flight = Array.from({ length: 101 }, (_, i) => bowlingFrame(0.58 + 0.42 * i / 100, length).ball);
    const lowest = flight.reduce((low, ball) => ball[1] < low[1] ? ball : low);
    if (length === "full toss") {
      assert.equal(pitchPoint(length), null);
      assert.ok(lowest[1] > 0.8);
    } else {
      assert.ok(lowest.every((v, i) => Math.abs(v - pitchPoint(length)[i]) < 1e-7), length);
    }
  }
});

test("a four lands inside the rope, while a six clears it on the full", () => {
  for (const runs of [4, 6]) {
    const ball = { runs, ball: 116, side: 1, shot: "loft", length: "short" };
    const plan = deliveryShotPlan(ball);
    const arc = Array.from({ length: 171 }, (_, i) => shotPosition(ball, plan, i * 10));
    const rope = arc.findIndex(([x, , z]) => Math.hypot(x, z / 0.86) >= 31.2);
    assert.ok(rope > 0);
    assert.equal(arc.slice(0, rope).some(([, y]) => y < 0.25), runs === 4);
  }
});

test("a leave passes on the correct side of each batter from the pitch mark to the keeper", () => {
  const follow = (hand) => {
    const ball = { shot: "leave", hand, length: "good length" };
    const plan = deliveryShotPlan(ball);
    const mark = pitchPoint(ball.length, ball.shot, hand);
    const contact = bowlingFrame(1, ball.length, ball.shot, hand).ball;
    assert.deepEqual(shotPosition(ball, plan, 0), contact);
    return [mark[0], contact[0], plan.target[0]];
  };
  const left = follow("L"), right = follow("R");
  assert.ok(left.every((x) => x < 0));
  assert.deepEqual(right, left.map((x) => -x));
});

test("the Chase director finishes the umpire's boundary signal before the stage cut", () => {
  const ball = { runs: 6, batting: "you" };
  const frames = Array.from({ length: 130 }, (_, i) => chasePlayback(ball, i * 50));
  const signal = frames.filter((frame) => umpireSignalFrame(ball, frame.fieldTime).kind === "six");
  assert.ok(signal.length > 1);
  assert.ok(signal.every((frame) => frame.cheer === null && !frame.complete));
  assert.ok(frames.indexOf(signal.at(-1)) < frames.findIndex((frame) => frame.cheer !== null));
  assert.ok(frames.at(-1).complete);
});

test("the chase camera follows the run-up and the full two-run return before unlocking", () => {
  const ball = { runs: 2, shot: "rotate", side: -1, ball: 115 };
  const path = returnTimeline(ball);
  const phases = Array.from({ length: 501 }, (_, i) => chasePlayback(ball, i * 10, path));
  assert.ok(phases.some((frame) => frame.bowling && bowlingFrame(frame.approach).released));
  assert.ok(phases.every((frame) => !frame.bowling || frame.fieldTime === 0));
  const finish = phases.find((frame) => frame.complete);
  assert.equal(finish.fieldTime, path.caughtAt);
  assert.ok(phases.some((frame) => frame.fieldTime > path.releaseAt && !frame.complete));
});
