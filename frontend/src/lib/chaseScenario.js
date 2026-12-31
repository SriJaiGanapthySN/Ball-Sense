// Dependency-free chase helpers, kept apart from cricketGames.js so the live feed can offer
// "What if?" without pulling XState, seedrandom and the chase model into the entry bundle.
import { matchState } from "./liveMatches.js";

export function oversToBalls(overs) {
  if (!/^\d+(?:\.[0-5])?$/.test(String(overs))) throw new Error("Overs must use cricket notation, such as 14.2.");
  const [whole, remainder = "0"] = String(overs).split(".");
  return Number(whole) * 6 + Number(remainder);
}

export function validateScenario(scenario) {
  if (!scenario.team?.trim() || !scenario.opponent?.trim() || scenario.team.trim().toLowerCase() === scenario.opponent.trim().toLowerCase()) return "Choose two different teams.";
  if (!["T20", "ODI"].includes(scenario.format)) return "Choose a limited-overs format.";
  const limits = { totalOvers: [1, scenario.format === "T20" ? 20 : 50], runs: [0, 1000], wickets: [0, 10], ballsBowled: [0, Number(scenario.totalOvers) * 6], target: [1, 1000] };
  for (const [key, [minimum, maximum]] of Object.entries(limits)) {
    if (scenario[key] === "" || scenario[key] == null || !Number.isInteger(Number(scenario[key])) || Number(scenario[key]) < minimum || Number(scenario[key]) > maximum) return `${key.replace(/([A-Z])/g, " $1")} must be a whole number from ${minimum} to ${maximum}.`;
  }
  if (scenario.approach && !["cautious", "balanced", "attacking"].includes(scenario.approach)) return "Unknown batting approach.";
  if (scenario.pitch && !["balanced", "batting", "bowling"].includes(scenario.pitch)) return "Unknown pitch conditions.";
  return null;
}

export const SCENARIO_CHANGES = [
  { key: "runs", label: "Runs on the board", min: -24, max: 24 },
  { key: "wickets", label: "Wickets lost", min: -3, max: 3 },
  { key: "balls", label: "Balls remaining", min: -12, max: 12 },
];

export function alternateScenario(scenario, changes) {
  return { ...scenario, runs: Number(scenario.runs) + changes.runs, wickets: Number(scenario.wickets) + changes.wickets,
    ballsBowled: Number(scenario.ballsBowled) - changes.balls, approach: changes.approach, pitch: changes.pitch };
}

export function scenarioSettings(scenario, changes) {
  return { team: scenario.team, opponent: scenario.opponent, format: scenario.format, overs: scenario.totalOvers,
    target: scenario.target, runs: scenario.runs, wickets: scenario.wickets, balls: scenario.ballsBowled,
    add: changes.runs, loss: changes.wickets, extra: changes.balls, approach: changes.approach, pitch: changes.pitch };
}

export function sharedScenario(search) {
  const params = new URLSearchParams(search);
  if (!params.has("target")) return {};
  const number = (key) => Number(params.get(key) || NaN);
  const scenario = {
    id: "custom", team: params.get("team"), opponent: params.get("opponent"), format: params.get("format"),
    totalOvers: number("overs"), target: number("target"), runs: number("runs"), wickets: number("wickets"),
    ballsBowled: number("balls"), approach: "balanced", pitch: "balanced",
  };
  const changes = { runs: number("add"), wickets: number("loss"), balls: number("extra"), approach: params.get("approach"), pitch: params.get("pitch") };
  if (validateScenario(scenario) || validateScenario(alternateScenario(scenario, changes)) ||
      !changes.approach || !changes.pitch || SCENARIO_CHANGES.some(({ key, min, max }) => changes[key] < min || changes[key] > max) ||
      [scenario.team, scenario.opponent].some((name) => name.length > 80 || /[\r\n]/.test(name))) {
    return { error: "Invalid shared scenario. The default preset is shown instead." };
  }
  return { scenario, changes };
}

export function scenarioFromMatch(match) {
  const format = { t20: "T20", t20i: "T20", odi: "ODI" }[match.match_type?.toLowerCase()];
  if (!format || matchState(match) !== "live" || match.score?.length !== 2 || match.teams?.length !== 2 || /dls|d\/l|duckworth|revised|reduced|rain|shortened/i.test(`${match.name} ${match.status}`)) return null;
  const [first, second] = match.score;
  const team = match.teams.find((name) => second.inning?.toLowerCase().startsWith(name.toLowerCase()));
  const opponent = match.teams.find((name) => first.inning?.toLowerCase().startsWith(name.toLowerCase()));
  if (!team || !opponent || first.r == null || second.r == null || second.w == null || second.o == null || !Number.isInteger(Number(first.r)) || Number(first.r) < 0) return null;
  try {
    const scenario = { team, opponent, format, totalOvers: format === "T20" ? 20 : 50, runs: Number(second.r), wickets: Number(second.w), ballsBowled: oversToBalls(second.o), target: Number(first.r) + 1, source: match.name, targetInferred: true };
    if (validateScenario(scenario) || scenario.runs >= scenario.target || scenario.wickets >= 10 || scenario.ballsBowled >= scenario.totalOvers * 6) return null;
    return scenario;
  } catch {
    return null;
  }
}
