import { FIELD_POSITIONS } from "./cricketPresentation.js";

export const CHASE_SCENARIOS = {
  easy: [
    { id: "easy-1", title: "Steady Finish", subtitle: "24 needed off 18 balls", target: 165, startRuns: 141, startWickets: 4, wicketLimit: 10, totalOvers: 20, startBalls: 102, difficulty: "easy",
      startBatters: [{ runs: 58, balls: 42 }, { runs: 17, balls: 12 }] },
    { id: "easy-2", title: "Powerplay Cruise", subtitle: "18 needed off 12 balls", target: 152, startRuns: 134, startWickets: 5, wicketLimit: 10, totalOvers: 20, startBalls: 108, difficulty: "easy",
      startBatters: [{ runs: 54, balls: 47 }, { runs: 9, balls: 7 }] },
    { id: "easy-3", title: "Chase in Control", subtitle: "30 needed off 24 balls", target: 178, startRuns: 148, startWickets: 3, wicketLimit: 10, totalOvers: 20, startBalls: 96, difficulty: "easy",
      startBatters: [{ runs: 72, balls: 44 }, { runs: 23, balls: 15 }] },
  ],
  medium: [
    { id: "med-1", title: "Death Overs Squeeze", subtitle: "36 needed off 18 balls", target: 186, startRuns: 150, startWickets: 6, wicketLimit: 10, totalOvers: 20, startBalls: 102, difficulty: "medium",
      startBatters: [{ runs: 64, balls: 43 }, { runs: 11, balls: 8 }] },
    { id: "med-2", title: "Two Overs Left", subtitle: "28 needed off 12 balls", target: 190, startRuns: 162, startWickets: 7, wicketLimit: 10, totalOvers: 20, startBalls: 108, difficulty: "medium",
      startBatters: [{ runs: 81, balls: 50 }, { runs: 8, balls: 6 }] },
    { id: "med-3", title: "Middle-Order Test", subtitle: "45 needed off 24 balls", target: 175, startRuns: 130, startWickets: 5, wicketLimit: 10, totalOvers: 20, startBalls: 96, difficulty: "medium",
      startBatters: [{ runs: 48, balls: 39 }, { runs: 16, balls: 10 }] },
  ],
  hard: [
    { id: "hard-1", title: "Last Over Miracle", subtitle: "24 needed off 6 balls", target: 201, startRuns: 177, startWickets: 8, wicketLimit: 10, totalOvers: 20, startBalls: 114, difficulty: "hard",
      startBatters: [{ runs: 86, balls: 52 }, { runs: 3, balls: 4 }] },
    { id: "hard-2", title: "Back Against the Wall", subtitle: "42 needed off 12 balls", target: 210, startRuns: 168, startWickets: 8, wicketLimit: 10, totalOvers: 20, startBalls: 108, difficulty: "hard",
      startBatters: [{ runs: 77, balls: 46 }, { runs: 5, balls: 3 }] },
    { id: "hard-3", title: "Tail-End Thriller", subtitle: "54 needed off 18 balls", target: 198, startRuns: 144, startWickets: 7, wicketLimit: 10, totalOvers: 20, startBalls: 102, difficulty: "hard",
      startBatters: [{ runs: 61, balls: 45 }, { runs: 7, balls: 6 }] },
  ],
};

export const SHOT_MODES = [
  { id: "defend", key: "1", label: "Defend", hint: "Safe · 0–1 runs", risk: "Very low" },
  { id: "rotate", key: "2", label: "Rotate", hint: "Singles & twos", risk: "Low" },
  { id: "attack", key: "3", label: "Attack", hint: "Gaps & 4s", risk: "Medium" },
  { id: "loft", key: "4", label: "Go Big", hint: "Sixes or out", risk: "High" },
  { id: "leave", key: "5", label: "Leave", hint: "Let it go · 0 runs", risk: "None" },
];

export const BOWLING_LENGTHS = ["yorker", "good length", "short", "full toss"];

const OUTCOME_TABLES = {
  defend: {
    yorker: [[0, 0.70], [1, 0.25], ["W", 0.05]],
    "good length": [[0, 0.62], [1, 0.34], ["W", 0.04]],
    short: [[0, 0.65], [1, 0.30], ["W", 0.05]],
    "full toss": [[0, 0.40], [1, 0.50], [2, 0.08], ["W", 0.02]],
  },
  rotate: {
    yorker: [[0, 0.32], [1, 0.50], [2, 0.10], ["W", 0.08]],
    "good length": [[0, 0.22], [1, 0.54], [2, 0.18], ["W", 0.06]],
    short: [[0, 0.25], [1, 0.48], [2, 0.16], [4, 0.04], ["W", 0.07]],
    "full toss": [[1, 0.50], [2, 0.32], [4, 0.14], ["W", 0.04]],
  },
  attack: {
    yorker: [[0, 0.28], [1, 0.30], [2, 0.14], [4, 0.12], ["W", 0.16]],
    "good length": [[0, 0.18], [1, 0.28], [2, 0.18], [4, 0.22], [6, 0.03], ["W", 0.11]],
    short: [[0, 0.18], [1, 0.22], [2, 0.14], [4, 0.26], [6, 0.08], ["W", 0.12]],
    "full toss": [[1, 0.18], [2, 0.20], [4, 0.38], [6, 0.17], ["W", 0.07]],
  },
  loft: {
    yorker: [[0, 0.22], [1, 0.18], [4, 0.16], [6, 0.14], ["W", 0.30]],
    "good length": [[0, 0.14], [1, 0.16], [4, 0.22], [6, 0.28], ["W", 0.20]],
    short: [[0, 0.14], [1, 0.14], [4, 0.22], [6, 0.30], ["W", 0.20]],
    "full toss": [[1, 0.10], [4, 0.28], [6, 0.50], ["W", 0.12]],
  },
};

const DIFFICULTY_RISK_MULTIPLIER = { easy: 0.75, medium: 1.0, hard: 1.25 };

export function nextBowlerLength(rng = Math.random) {
  const r = rng();
  if (r < 0.28) return "yorker";
  if (r < 0.66) return "good length";
  if (r < 0.88) return "short";
  return "full toss";
}

export function resolveChaseBall({ shot, length, difficulty = "medium", rng = Math.random }) {
  if (shot === "leave") {
    return { runs: 0, wicket: false, dismissal: null, length, shot };
  }
  const table = OUTCOME_TABLES[shot]?.[length] || OUTCOME_TABLES.rotate["good length"];
  const mult = DIFFICULTY_RISK_MULTIPLIER[difficulty] ?? 1.0;
  // Adjust wicket probability by difficulty, normalizing the remaining probabilities.
  const wicketEntry = table.find(([o]) => o === "W");
  const baseW = wicketEntry ? wicketEntry[1] : 0.08;
  const adjW = Math.min(0.45, Math.max(0.01, baseW * mult));
  const nonWTotal = table.filter(([o]) => o !== "W").reduce((s, [, p]) => s + p, 0);
  const scale = nonWTotal > 0 ? (1 - adjW) / nonWTotal : 1;

  let roll = rng();
  let chosen = 0;
  for (const [outcome, prob] of table) {
    const p = outcome === "W" ? adjW : prob * scale;
    if (roll <= p) {
      chosen = outcome;
      break;
    }
    roll -= p;
  }
  const wicket = chosen === "W";
  const runs = wicket ? 0 : Number(chosen);
  const dismissal = wicket ? (length === "yorker" ? "bowled" : shot === "loft" ? "caught" : "lbw") : null;
  return { runs, wicket, dismissal, length, shot };
}

export function createChaseState(scenario) {
  return {
    scenario,
    runs: scenario.startRuns,
    wickets: scenario.startWickets,
    balls: scenario.startBalls,
    totalBalls: scenario.totalOvers * 6,
    log: [],
    lastBall: null,
    finished: false,
    won: false,
  };
}

export function applyChaseBall(state, ballOutcome, rng = Math.random) {
  if (state.finished) return state;
  const runs = state.runs + ballOutcome.runs;
  const wickets = state.wickets + (ballOutcome.wicket ? 1 : 0);
  const balls = state.balls + 1;
  const won = runs >= state.scenario.target;
  const lost = !won && (wickets >= state.scenario.wicketLimit || balls >= state.totalBalls);
  const finished = won || lost;
  const delivery = {
    shot: ballOutcome.shot,
    hand: ballOutcome.hand,
    runs: ballOutcome.runs,
    wicket: ballOutcome.wicket,
    batting: "you",
    ball: balls,
    innings: 2,
    length: ballOutcome.length,
    dismissal: ballOutcome.dismissal,
    side: rng() < 0.5 ? -1 : 1,
    fielderIndex: Math.floor(rng() * FIELD_POSITIONS.length),
    batRuns: ballOutcome.runs,
    extras: 0,
    noBall: false,
  };
  return {
    ...state,
    runs,
    wickets,
    balls,
    lastBall: delivery,
    log: [delivery, ...state.log],
    finished,
    won,
  };
}
