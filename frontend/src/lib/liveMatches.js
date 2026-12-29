import leagues from "../../../data/leagues.json" with { type: "json" };

const STATES = new Set(["live", "upcoming", "finished"]);
export const STATE_LABELS = { live: "Live", upcoming: "Upcoming", finished: "Result", unknown: "Status pending" };

export function matchState(match) {
  if (STATES.has(match.state)) return match.state;
  const status = match.status || "";
  if (match.match_ended === true || /\bwon (?:by|the match|on)\b|\bdrawn\b|\bno result\b|\babandoned\b|\btied\b/i.test(status)) return "finished";
  if (match.match_started === false) return "upcoming";
  if (match.match_started === true || match.score?.some((entry) => Number(entry.o) > 0)) return "live";
  if (/not started|scheduled|starts|toss/i.test(status)) return "upcoming";
  return "unknown";
}

/** Keep the open match's quicker updates in its fixture and ticker without replacing the whole feed. */
export function mergeMatchUpdate(feed, detail) {
  if (!feed || !detail) return feed;
  const next = detail.match;
  const index = feed.matches.findIndex((entry) => entry.id === next.id && entry.league_id === next.league_id);
  if (index < 0) return feed;
  const old = feed.matches[index];
  if (matchState(old) === "finished" && matchState(next) !== "finished") return feed;
  const live = matchState(old) === "live" && matchState(next) === "live";
  const progress = live && old.score?.length && next.score?.length
    ? next.score.length - old.score.length || next.score.at(-1).o - old.score.at(-1).o : 0;
  if (progress < 0 || (!progress && Date.parse(detail.fetched_at) < Date.parse(feed.fetched_at))) return feed;
  if (old.status === next.status && old.state === next.state && JSON.stringify(old.score) === JSON.stringify(next.score)) return feed;
  const matches = feed.matches.slice();
  matches[index] = {
    ...old, status: next.status, state: next.state, match_started: next.match_started, match_ended: next.match_ended,
    score: next.score, team_info: old.team_info?.map((team) => {
      const fresh = next.team_info?.find((entry) => entry.name === team.name);
      return fresh ? { ...team, score: fresh.score, winner: fresh.winner } : team;
    }) ?? next.team_info,
  };
  return { ...feed, matches };
}

export function formatMatchDate(match) {
  const date = match.start_time || match.date;
  if (!date || Number.isNaN(Date.parse(date))) return "Time to be confirmed";
  return new Intl.DateTimeFormat("en", {
    month: "short", day: "numeric",
    ...(match.start_time ? { hour: "2-digit", minute: "2-digit", timeZoneName: "short" } : { timeZone: "UTC" }),
  }).format(new Date(date));
}

function startMs(match) {
  const time = Date.parse(match.start_time || match.date || "");
  return Number.isNaN(time) ? null : time;
}

/** Live first, then fixtures soonest-first, then results most-recent-first. Undated matches sink. */
export function orderMatches(matches) {
  const order = { live: 0, upcoming: 1, finished: 2, unknown: 3 };
  return [...matches].sort((first, second) => {
    const state = matchState(first);
    const byState = order[state] - order[matchState(second)];
    if (byState) return byState;
    const [a, b] = [startMs(first), startMs(second)];
    if (a == null || b == null) return (a == null) - (b == null);
    return state === "finished" ? b - a : a - b;
  });
}

/** Local calendar day (YYYY-MM-DD) a match starts on, or "" when unknown. */
export function matchDay(match) {
  if (!match.start_time) return /^\d{4}-\d{2}-\d{2}$/.test(match.date || "") ? match.date : "";
  const time = startMs(match);
  if (time == null) return "";
  const date = new Date(time);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function dayLabel(day, now = new Date()) {
  if (!day) return "Date to be confirmed";
  const [year, month, date] = day.split("-").map(Number);
  const target = new Date(year, month - 1, date);
  const diff = Math.round((target - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86_400_000);
  const name = new Intl.DateTimeFormat("en", { weekday: "short", day: "numeric", month: "short" }).format(target);
  return { [-1]: `Yesterday / ${name}`, 0: `Today / ${name}`, 1: `Tomorrow / ${name}` }[diff] || name;
}

/** Splits ordered matches into headed sections: live now, then fixtures and results by day. */
export function sectionMatches(ordered, now = new Date()) {
  const sections = [];
  for (const match of ordered) {
    const state = matchState(match);
    const key = state === "live" ? "live" : `${state}:${matchDay(match)}`;
    let section = sections.at(-1);
    if (section?.key !== key) {
      const title = state === "live" ? "Live now" : `${state === "finished" ? "Results" : state === "upcoming" ? "Fixtures" : "Other"} / ${dayLabel(matchDay(match), now)}`;
      section = { key, title, matches: [] };
      sections.push(section);
    }
    section.matches.push(match);
  }
  return sections;
}

export function formatLabel(match) {
  return match.format_label || match.match_type?.toUpperCase() || "CRICKET";
}

const searchKey = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, "");

export function filterMatches(matches, { state = "all", format = "all", scope = "all", day = "all", series = "all", query = "" } = {}) {
  const needle = searchKey(leagues[query.trim().toLowerCase()]?.label || query);
  return matches.filter((match) =>
    (state === "all" || matchState(match) === state) &&
    (format === "all" || formatLabel(match) === format) &&
    (scope === "all" || (scope === "international") === !!match.international) &&
    (day === "all" || matchDay(match) === day) &&
    (series === "all" || match.series === series) &&
    (!needle || searchKey([match.name, match.venue, match.series, ...(match.teams || [])].join(" ")).includes(needle)),
  );
}

/** Distinct values with counts, for filter menus. */
export function countBy(matches, pick) {
  const counts = new Map();
  for (const match of matches) {
    const value = pick(match);
    if (value) counts.set(value, (counts.get(value) || 0) + 1);
  }
  return counts;
}