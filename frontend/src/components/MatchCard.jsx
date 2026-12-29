import { Activity, ArrowUpRight, Calendar, ClipboardList, Coins, FlaskConical, Loader2, MapPin, Trophy } from "lucide-react";
import TeamBadge from "./TeamBadge.jsx";
import { dayLabel, formatLabel, formatMatchDate, matchDay, matchState, STATE_LABELS } from "../lib/liveMatches.js";
import { scenarioFromMatch } from "../lib/chaseScenario.js";

export function FeedStatus({ live }) {
  if (live.loading && !live.feed) return <span className="feed-status"><Loader2 size={13} className="spin" />Connecting to the live feed</span>;
  if (live.loading && live.feed?.current_only) return <span className="feed-status" role="status"><Loader2 size={13} className="spin" />Showing current scores while the full schedule loads</span>;
  if (!live.feed) return <span className="feed-status">Live feed / No data yet</span>;
  return (
    <span className={`feed-status ${live.isStale || live.error ? "stale" : ""}`}>
      <span className="connection-dot connected" />
      {live.feed.source || "Live feed"}{(live.isStale || live.error) && " / Scores may be delayed"}
    </span>
  );
}

function teamLogo(match, team) {
  return match.team_info?.find((info) => info.name === team)?.logo || null;
}

function FixtureScore({ entry, label }) {
  return <div className="fixture-score">
    {label && <span>{label}</span>}
    <strong key={`${entry.r}-${entry.w}`}>{entry.r ?? "-"}<small>/{entry.w ?? "-"}</small></strong>
    <em>{[entry.o != null && `${entry.o} ov`, entry.target && `Target ${entry.target}`].filter(Boolean).join(' · ')}</em>
  </div>;
}

export function MatchCard({ match, onSimulate, onOpen }) {
  const state = matchState(match);
  const teams = match.teams || [];
  const scores = match.score || [];
  const inline = scores.every(entry => teams.some(team => entry.inning?.startsWith(`${team} Inning `)));
  const subtitle = [match.description, match.series].filter(Boolean).join(" / ");
  const openable = onOpen && match.league_id && match.id;
  const open = () => openable && onOpen(match);
  return (
    <article
      className={`fixture-card ${openable ? "openable" : ""}`}
      onClick={open}
      {...(openable ? { role: "button", tabIndex: 0, "aria-label": `${match.name}: open scorecard`, onKeyDown: (event) => { if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); open(); } } } : {})}
    >
      <div className="fixture-heading">
        <span className="fixture-format">{formatLabel(match)}</span>
        <span className={`live-badge ${state}`}>{state === "live" && <span className="pulse-dot" />}{STATE_LABELS[state]}</span>
      </div>
      <h3 className="fixture-name">{subtitle || match.name}</h3>
      <div className="fixture-teams">
        {teams.map((team, index) => {
          const innings = inline ? scores.filter(entry => entry.inning.startsWith(`${team} Inning `)) : [];
          return (
          <div className={`fixture-team ${match.team_info?.[index]?.winner ? "winner" : ""}`} key={`${team}-${index}`}>
            <TeamBadge name={team} logo={teamLogo(match, team)} size={28} showLabel={false} />
            <strong>{team} {match.team_info?.[index]?.winner && <Trophy size={13} className="fixture-winner" aria-label="Winner" />}</strong>
            {!!innings.length && <div className="team-innings">
              {innings.map((entry, number) => <FixtureScore key={entry.inning} entry={entry} label={innings.length > 1 ? `Inn ${number + 1}` : null} />)}
            </div>}
          </div>
          );
        })}
      </div>
      {!inline && (
        <div className="fixture-scores">
          {scores.map((entry, index) => <FixtureScore key={index} entry={entry} label={entry.inning || `Innings ${index + 1}`} />)}
        </div>
      )}
      <p className={`fixture-result ${state === "finished" ? "result" : ""}`}><Activity size={13} />{match.status || "Match updates pending"}</p>
      <div className="fixture-details">
        <span><MapPin size={13} />{match.venue || "Venue to be confirmed"}</span>
        {state !== 'live' && <span><Calendar size={13} />{state === 'finished' ? dayLabel(matchDay(match)) : formatMatchDate(match)}</span>}
        {match.toss_winner && <span><Coins size={13} />{match.toss_winner}{match.toss_choice ? ` chose to ${match.toss_choice}` : " won the toss"}</span>}
      </div>
      {match.prediction && (
        <div className="fixture-prediction">
          <span>Historical series estimate</span>
          <strong>{match.prediction.team} {(match.prediction.prob * 100).toFixed(1)}%</strong>
          <small>Pre-match baseline, not an in-play forecast.</small>
        </div>
      )}
      <div className="fixture-actions">
        {openable && <span className="text-button" aria-hidden="true"><ClipboardList size={14} />{state === "upcoming" ? "Match details" : "Scorecard"}<ArrowUpRight size={14} /></span>}
        {onSimulate && scenarioFromMatch(match) && <button className="text-button" onClick={(event) => { event.stopPropagation(); onSimulate(match); }}><FlaskConical size={14} />What if?<ArrowUpRight size={14} /></button>}
      </div>
    </article>
  );
}
