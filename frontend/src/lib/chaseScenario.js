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
