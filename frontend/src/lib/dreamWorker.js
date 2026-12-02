// Runs seasons off the UI thread. Messages in: { id, type: "season" | "odds" | "strength", competition, year, user, seed, runs }.
// Messages out: { id, progress } while running, then { id, result } or { id, error }.
import { loadModel } from "./dreamData.js";
import { buildLeague, simulateOdds, simulateSeason, strengthOf } from "./dreamSeason.js";

const leagues = new Map();

async function leagueFor({ competition, year, user }) {
  const model = await loadModel(competition);
  const key = JSON.stringify([competition, year, user && [user.cardIds, user.slot, user.name, user.captain]]);
  if (!leagues.has(key)) {
    if (leagues.size > 6) leagues.clear();
    const cards = user ? user.cardIds.map((id) => model.card(id)).filter(Boolean) : null;
    leagues.set(key, buildLeague(model, year, user ? { cards, slot: user.slot, name: user.name, code: user.code, captain: user.captain } : null));
  }
  return leagues.get(key);
}

self.onmessage = async ({ data }) => {
  const { id, type } = data;
  try {
    const league = await leagueFor(data);
    if (type === "season") self.postMessage({ id, result: simulateSeason(league, { seed: data.seed }) });
    else if (type === "odds") {
      self.postMessage({ id, result: simulateOdds(league, { runs: data.runs, seed: data.seed, onProgress: (progress) => self.postMessage({ id, progress }) }) });
    } else if (type === "strength") self.postMessage({ id, result: strengthOf(league, "user", { matches: data.matches || 300, seed: data.seed }) });
    else throw new Error(`Unknown request ${type}`);
  } catch (error) {
    self.postMessage({ id, error: error.message });
  }
};
