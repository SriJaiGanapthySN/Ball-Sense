import { useMemo } from "react";
import { matchState } from "../lib/liveMatches.js";

const RANK = { live: 0, finished: 1, upcoming: 2, unknown: 3 };

function shortScore(match, index) {
  const team = match.team_info?.[index];
  const name = team?.abbreviation || match.teams?.[index] || "";
  return { name, score: team?.score?.split(" (")[0] || "", winner: team?.winner };
}

/** Pick the matches worth a glance: live first, then the latest results, then the next fixtures. */
export function tickerMatches(matches, limit = 18) {
  const now = Date.now();
  return matches
    .filter((match) => match.teams?.length === 2)
    .map((match) => ({ match, state: matchState(match), time: Date.parse(match.start_time || match.date || "") || 0 }))
    .filter(({ state, time }) => state === "live" || (state === "finished" && now - time < 3 * 86_400_000) || (state === "upcoming" && time - now < 2 * 86_400_000))
    .sort((a, b) => RANK[a.state] - RANK[b.state] || (b.match.international - a.match.international) || (a.state === "finished" ? b.time - a.time : a.time - b.time))
    .slice(0, limit)
    .map(({ match }) => match);
}

export default function ScoreTicker({ live, onOpen }) {
  const items = useMemo(() => tickerMatches(live.feed?.matches || []), [live.feed]);
  if (!items.length) return null;
  const strip = items.map((match, index) => {
    const state = matchState(match);
    const [home, away] = [shortScore(match, 0), shortScore(match, 1)];
    return (
      <button key={`${match.id}-${index}`} className={`ticker-item ${state}`} onClick={() => onOpen(match)} title={`${match.name}: ${match.status}`}>
        <span className="ticker-state">{state === "live" ? "Live" : state === "finished" ? "Result" : "Next"}</span>
        <span className={home.winner ? "win" : ""}>{home.name} <b>{home.score}</b></span>
        <span className="ticker-v">v</span>
        <span className={away.winner ? "win" : ""}>{away.name} <b>{away.score}</b></span>
        <small>{state === "upcoming" ? new Date(match.start_time).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" }) : match.status}</small>
      </button>
    );
  });
  return (
    <div className="score-ticker" role="region" aria-label="Scores">
      <div className="ticker-track">
        <div className="ticker-run">{strip}</div>
        <div className="ticker-run" aria-hidden="true" inert="">{strip}</div>
      </div>
    </div>
  );
}
