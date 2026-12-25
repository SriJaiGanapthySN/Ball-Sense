export const NOTEBOOK_KEY = "gans-matchup-notebook-v1";
export const NOTEBOOK_LIMIT = 6;

function isProfile(profile) {
  return profile && typeof profile.player === "string" && profile.player.trim()
    && [profile.batting, profile.bowling].every((stats) => stats && typeof stats === "object" && !Array.isArray(stats));
}

export function matchupId(result) {
  return JSON.stringify([result.player_a.player, result.player_b.player].sort());
}

export function loadNotebook(storage) {
  try {
    const saved = JSON.parse(storage.getItem(NOTEBOOK_KEY) || "[]");
    if (!Array.isArray(saved)) return [];
    const seen = new Set();
    return saved.filter((entry) => {
      if (!isProfile(entry?.result?.player_a) || !isProfile(entry?.result?.player_b)
        || entry.result.player_a.player === entry.result.player_b.player
        || typeof entry.savedAt !== "string" || !Number.isFinite(Date.parse(entry.savedAt))) return false;
      const id = matchupId(entry.result);
      if (entry.id !== id || seen.has(id)) return false;
      seen.add(id);
      return true;
    }).slice(0, NOTEBOOK_LIMIT);
  } catch {
    return [];
  }
}

export function saveMatchup(entries, result, now = new Date()) {
  const id = matchupId(result);
  const snapshot = { player_a: result.player_a, player_b: result.player_b };
  return [{ id, savedAt: now.toISOString(), result: snapshot }, ...entries.filter((entry) => entry.id !== id)]
    .slice(0, NOTEBOOK_LIMIT);
}

const EDGE_METRICS = [
  ["batting", "runs", "runs", true],
  ["batting", "average", "batting average", true],
  ["batting", "strike_rate", "batting strike rate", true],
  ["batting", "hundreds", "hundreds", true],
  ["bowling", "wickets", "wickets", true],
  ["bowling", "economy", "economy rate", false],
  ["bowling", "average", "bowling average", false],
];

/** Head-to-head leaders per format and metric, computed only where both players have a figure.
 * Rate stats for bowling need wickets from both players so part-timers don't "win" economy. */
export function comparisonEdges(result, formats = ["ODI", "Test", "T20I"]) {
  const players = [result.player_a, result.player_b];
  const edges = [];
  for (const format of formats) {
    for (const [discipline, key, label, higherIsBetter] of EDGE_METRICS) {
      const [first, second] = players.map((profile) => profile[discipline]?.[format]);
      const raw = [first?.[key], second?.[key]];
      if (raw.some((value) => value == null || value === "")) continue;
      const values = raw.map(Number);
      if (values.some((value) => !Number.isFinite(value)) || values[0] === values[1]) continue;
      if (discipline === "bowling" && key !== "wickets" && !(first.wickets > 0 && second.wickets > 0)) continue;
      const leaderIndex = (values[0] > values[1]) === higherIsBetter ? 0 : 1;
      edges.push({ format, label, leader: players[leaderIndex].player, leaderValue: values[leaderIndex], otherValue: values[1 - leaderIndex] });
    }
  }
  return edges;
}