export const API_BASE = import.meta.env?.VITE_API_BASE?.trim() || "/api";

export function apiUrl(path, base = API_BASE) {
  return `${base.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
}

async function request(path, options) {
  const res = await fetch(apiUrl(path), {
    headers: options?.body ? { "Content-Type": "application/json" } : { Accept: "application/json" },
    ...options,
  });
  return readResponse(res);
}

async function readResponse(res) {
  if (!res.ok) {
    let message = res.statusText;
    try {
      const body = await res.json();
      message = typeof body.detail === "string" ? body.detail : message;
    } catch {
      /* ignore non-JSON error body */
    }
    const error = new Error(message || "The server could not complete this request.");
    error.status = res.status;
    throw error;
  }
  return res.json();
}

export const getStatus = () => request("/status");

export const getTeams = (format) => request(`/teams?format=${encodeURIComponent(format)}`);

export const predictSeries = (payload) =>
  request("/predict", { method: "POST", body: JSON.stringify(payload) });

export const getLiveMatches = () => request("/live-matches");
export const getCurrentScores = (signal) => request("/live-matches?current_only=true", { signal });

export const getMatchDetail = (leagueId, eventId, signal) =>
  request(`/live-matches/${encodeURIComponent(leagueId)}/${encodeURIComponent(eventId)}`, { signal, cache: "no-store" });

export const getMatchInsights = (leagueId, eventId, signal) =>
  request(`/live-matches/${encodeURIComponent(leagueId)}/${encodeURIComponent(eventId)}/insights`, { signal });
export const getMatchPreview = (leagueId, eventId, signal) =>
  request(`/live-matches/${encodeURIComponent(leagueId)}/${encodeURIComponent(eventId)}/preview`, { signal });

export const searchPlayers = (q, limit = 15, activeOnly = false) =>
  request(`/players/search?q=${encodeURIComponent(q)}&limit=${limit}${activeOnly ? "&active=true" : ""}`);

export const comparePlayers = (payload) =>
  request("/players/compare", { method: "POST", body: JSON.stringify(payload) });

export const getDashboardLeaderboards = (format, limit = 10, team = "") =>
  request(`/dashboard/leaderboards?format=${encodeURIComponent(format)}&limit=${limit}&team=${encodeURIComponent(team)}`);

export const getDashboardRunsByYear = (format, team = "") =>
  request(`/dashboard/runs-by-year?format=${encodeURIComponent(format)}&team=${encodeURIComponent(team)}`);

export const getDashboardTeamPerformance = (team = "") => request(`/dashboard/team-performance?team=${encodeURIComponent(team)}`);
export const getDashboardTeams = () => request("/dashboard/teams");

const missingGameRoute = (res) => res.status === 404 || (res.ok && !/[/+]json\b/i.test(res.headers.get("content-type") || ""));

// Firebase pins /api/games to the site's revision. Only these stateless checks are safe to replay.
export async function dailyRequest(path, payload, base = API_BASE) {
  const direct = apiUrl(`/games/${path}`, base);
  const hosted = apiUrl(`/games/${path}`, "/api");
  const options = payload === undefined
    ? { headers: { Accept: "application/json" } }
    : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) };
  let response;
  try {
    response = await fetch(direct, options);
  } catch (error) {
    if (!(error instanceof TypeError) || direct === hosted) throw error;
  }
  if (direct !== hosted && (!response || missingGameRoute(response))) {
    response = await fetch(hosted, { ...options, cache: "reload" });
  }
  if (missingGameRoute(response)) throw new Error("The game is temporarily unavailable. Please try again.");
  return readResponse(response);
}

export const getGuessPuzzle = () => dailyRequest("guess-player");
export const getGuessPlayers = () => dailyRequest("guess-player/players");
export const submitGuess = (payload) => dailyRequest("guess-player/guess", payload);

export const getFoursPuzzle = (number = 1, difficulty = "classic") => dailyRequest(`fours?number=${number}&difficulty=${difficulty}`);
export const getAkinatorPlayers = () => dailyRequest("akinator");
export const submitFoursGuess = (payload) => dailyRequest("fours/guess", payload);
