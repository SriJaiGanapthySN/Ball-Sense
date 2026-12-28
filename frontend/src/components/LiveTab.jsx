import { lazy, Suspense, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Activity, ArrowUpRight, Award, Calendar, ClipboardList, Coins, Film, FlaskConical, Loader2, MapPin, Radio, RefreshCw, Search, Trophy, Tv, X } from "lucide-react";
import TeamBadge from "./TeamBadge.jsx";
import { getMatchDetail } from "../api.js";
const MatchInsights = lazy(() => import('./MatchInsights.jsx'));
const MatchPreview = lazy(() => import('./MatchPreview.jsx'));
import { countBy, dayLabel, filterMatches, formatLabel, formatMatchDate, matchDay, matchState, orderMatches, sectionMatches } from "../lib/liveMatches.js";
import { scenarioFromMatch } from "../lib/chaseScenario.js";
import leagues from "../../../data/leagues.json" with { type: "json" };

const STATE_LABELS = { live: "Live", upcoming: "Upcoming", finished: "Result", unknown: "Status pending" };

export function FeedStatus({ live }) {
  if (live.loading && !live.feed) return <span className="feed-status"><Loader2 size={13} className="spin" />Connecting to the live feed</span>;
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
    <strong>{entry.r ?? "-"}<small>/{entry.w ?? "-"}</small></strong>
    <em>{[entry.o != null && `${entry.o} ov`, entry.target && `Target ${entry.target}`].filter(Boolean).join(' · ')}</em>
  </div>;
}

export function MatchCard({ match, compact = false, onSimulate, onOpen }) {
  const state = matchState(match);
  const teams = match.teams || [];
  const scores = match.score || [];
  const inline = scores.every(entry => teams.some(team => entry.inning?.startsWith(`${team} Inning `)));
  const subtitle = [match.description, match.series].filter(Boolean).join(" / ");
  const openable = !compact && onOpen && match.league_id && match.id;
  const open = () => openable && onOpen(match);
  return (
    <article
      className={`fixture-card ${compact ? "compact" : ""} ${openable ? "openable" : ""}`}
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
        {!compact && match.toss_winner && <span><Coins size={13} />{match.toss_winner}{match.toss_choice ? ` chose to ${match.toss_choice}` : " won the toss"}</span>}
      </div>
      {!compact && match.prediction && (
        <div className="fixture-prediction">
          <span>Historical series estimate</span>
          <strong>{match.prediction.team} {(match.prediction.prob * 100).toFixed(1)}%</strong>
          <small>Pre-match baseline, not an in-play forecast.</small>
        </div>
      )}
      {!compact && (
        <div className="fixture-actions">
          {openable && <span className="text-button" aria-hidden="true"><ClipboardList size={14} />{state === "upcoming" ? "Match details" : "Scorecard"}<ArrowUpRight size={14} /></span>}
          {onSimulate && scenarioFromMatch(match) && <button className="text-button" onClick={(event) => { event.stopPropagation(); onSimulate(match); }}><FlaskConical size={14} />What if?<ArrowUpRight size={14} /></button>}
        </div>
      )}
    </article>
  );
}

function Scorecard({ innings }) {
  return (
    <section className="scorecard-innings">
      <h4>{innings.batting_team || `Innings ${innings.innings}`}{innings.total && <span>{innings.total}{innings.run_rate ? ` / RR ${innings.run_rate.toFixed(2)}` : ""}</span>}</h4>
      {innings.target && <p className="scorecard-extras">Target {innings.target}</p>}
      {innings.batting.length > 0 && (
        <div className="scorecard-table-wrap">
          <table className="scorecard-table">
            <thead><tr><th>Batter</th><th>R</th><th>B</th><th>4s</th><th>6s</th><th>SR</th></tr></thead>
            <tbody>
              {innings.batting.map((row) => (
                <tr key={row.player} className={row.dismissal === "not out" ? "not-out" : ""}>
                  <td><strong>{row.player}{row.dismissal === "not out" ? "*" : ""}</strong><small>{row.dismissal}</small></td>
                  <td>{row.runs ?? "-"}</td><td>{row.balls ?? "-"}</td><td>{row.fours ?? "-"}</td><td>{row.sixes ?? "-"}</td>
                  <td>{row.strike_rate ?? (row.balls ? ((row.runs / row.balls) * 100).toFixed(2) : "-")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {innings.extras && <p className="scorecard-extras">Extras {innings.extras}</p>}
      {innings.did_not_bat?.length > 0 && <p className="scorecard-extras">Did not bat: {innings.did_not_bat.join(", ")}</p>}
      {innings.fall_of_wickets?.length > 0 && (
        <p className="scorecard-fow"><strong>Fall of wickets</strong>{innings.fall_of_wickets.map((fow) => `${fow.wicket}-${fow.runs}${fow.player ? ` (${fow.player}${fow.over != null ? `, ${fow.over} ov` : ""})` : ""}`).join(", ")}</p>
      )}
      {innings.bowling.length > 0 && (
        <div className="scorecard-table-wrap">
          <table className="scorecard-table">
            <thead><tr><th>Bowler{innings.bowling_team ? ` (${innings.bowling_team})` : ""}</th><th>O</th><th>M</th><th>R</th><th>W</th><th>Econ</th><th>0s</th></tr></thead>
            <tbody>
              {innings.bowling.map((row) => (
                <tr key={row.player}>
                  <td><strong>{row.player}</strong>{row.extras && <small>{row.extras}</small>}</td>
                  <td>{row.overs ?? "-"}</td><td>{row.maidens ?? "-"}</td><td>{row.runs ?? "-"}</td><td>{row.wickets ?? "-"}</td><td>{row.economy ?? "-"}</td><td>{row.dots ?? "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {innings.partnerships.length > 0 && (
        <ul className="scorecard-partnerships">
          {innings.partnerships.map((row) => <li key={row.wicket}><span>{row.wicket} wkt</span><strong>{row.runs ?? "-"}</strong><small>{row.batters.filter(Boolean).join(" & ")}{row.overs != null ? ` / ${row.overs} ov` : ""}</small></li>)}
        </ul>
      )}
    </section>
  );
}

function AwardBanner({ award }) {
  const photos = award.photos?.length ? award.photos : [award.headshot].filter(Boolean);
  const [photoIndex, setPhotoIndex] = useState(0);
  const photo = photos[photoIndex];
  return (
    <section className="award-banner" aria-label={award.award}>
      {photo ? <img src={photo} alt={award.player} referrerPolicy="no-referrer" onError={() => setPhotoIndex((index) => index + 1)} /> : <span className="award-icon"><Award size={26} /></span>}
      <div>
        <span className="eyebrow">{award.award}</span>
        <strong>{award.player}</strong>
        <small>{[award.team, ...(award.figures || [])].filter(Boolean).join(" / ")}</small>
      </div>
    </section>
  );
}

function ballBadge(ball) {
  if (ball.is_wicket) return { label: "W", cls: "wicket" };
  if (ball.is_six) return { label: "6", cls: "six" };
  if (ball.is_four) return { label: "4", cls: "four" };
  if (ball.is_wide) return { label: `${ball.runs || ""}Wd`, cls: "extra" };
  if (ball.is_noball) return { label: `${ball.runs || ""}Nb`, cls: "extra" };
  return { label: String(ball.runs ?? 0), cls: ball.runs ? "run" : "dot" };
}

function overSummaryMap(balls) {
  const byOver = new Map();
  for (const ball of balls) {
    if (ball.over_number == null) continue;
    const key = `${ball.period ?? 1}-${ball.over_number}`;
    if (!byOver.has(key)) byOver.set(key, []);
    byOver.get(key).push(ball);
  }
  // Wides and no-balls can share an over label with a legal ball. Preserve delivery order.
  for (const list of byOver.values()) list.reverse();
  return byOver;
}

function OverFigures({ ball, overBalls }) {
  const { striker, non_striker, bowler } = ball;
  const highlights = new Set(overBalls.flatMap(delivery => delivery.highlights ?? []));
  return <>
    {[["Striker", striker], ["Non-striker", non_striker]].map(([role, batter]) => batter && (
      <div key={role} className="over-figure">
        <span>{role}</span><strong>{batter.name}</strong>
        <b>{batter.runs ?? "–"} ({batter.balls ?? "–"})</b>
      </div>
    ))}
    {bowler && <div className="over-figure">
      <span>Bowler</span><strong>{bowler.name}</strong>
      <b title="Overs, maidens, runs, wickets">{[bowler.overs, bowler.maidens, bowler.runs, bowler.wickets].map(value => value ?? "–").join("-")}</b>
    </div>}
    {[...highlights].map(text => <div key={text} className="over-highlight">{text}</div>)}
  </>;
}

function BallByBall({ balls, live }) {
  if (!balls?.length) {
    return (
      <p className="muted">
        {live
          ? "Waiting for the live feed to publish deliveries. This view updates automatically."
          : "Ball-by-ball commentary will appear once deliveries are bowled."}
      </p>
    );
  }
  const overs = overSummaryMap(balls);
  return (
    <section className="ball-by-ball" aria-label="Ball-by-ball commentary">
      <ol className="comm-list">
        {balls.map((ball, index) => {
          const badge = ballBadge(ball);
          const score = ball.batting_score ?? ball.home_score;
          const overKey = `${ball.period ?? 1}-${ball.over_number}`;
          const overBalls = overs.get(overKey) || [];
          const overRuns = ball.over_runs ?? overBalls.reduce((sum, b) => sum + (b.runs || 0), 0);
          return (
            <li key={ball.id || index} className="comm-item">
              {ball.complete && ball.over_number != null && (
                <div className="over-summary" aria-label={`End of over ${ball.over_number}`}>
                  <div className="over-summary-head">
                    <strong>END OF OVER {ball.over_number}</strong>
                    <span>{overRuns} {overRuns === 1 ? "run" : "runs"}{score ? ` · ${score}` : ""}</span>
                  </div>
                  <div className="over-summary-balls">
                    {overBalls.map((ob, idx) => {
                      const b = ballBadge(ob);
                      return <span key={ob.id || idx} className={`comm-badge ${b.cls}`}>{b.label}</span>;
                    })}
                  </div>
                  <OverFigures ball={ball} overBalls={overBalls} />
                </div>
              )}
              <div className={`comm-ball ${badge.cls}`}>
                <div className="comm-over">
                  <strong>{ball.over}</strong>
                  <span className={`comm-badge ${badge.cls}`}>{badge.label}</span>
                </div>
                <div className="comm-body">
                  <div className="comm-head">
                    <strong>{ball.title}</strong>
                    {score && <span className="comm-score">{score}</span>}
                  </div>
                  {ball.before && <p>{ball.before}</p>}
                  {ball.text && <p>{ball.text}</p>}
                  {ball.after && <p>{ball.after}</p>}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function formatDuration(seconds) {
  if (!seconds) return null;
  const mins = Math.floor(seconds / 60);
  const secs = String(seconds % 60).padStart(2, "0");
  return `${mins}:${secs}`;
}

function MatchVideos({ videos }) {
  if (!videos?.length) return null;
  return (
    <section className="match-videos" aria-label="Match videos">
      {videos.map((video) => (
        <article key={video.id} className="match-video-card">
          {video.mp4 ? (
            <video controls preload="none" poster={video.thumbnail || undefined} src={video.mp4} />
          ) : video.thumbnail ? (
            <img src={video.thumbnail} alt="" loading="lazy" />
          ) : null}
          <div className="match-video-body">
            <div className="match-video-meta">
              <Film size={13} />
              <strong>{video.headline}</strong>
              {video.duration ? <span>{formatDuration(video.duration)}</span> : null}
            </div>
            {video.description && <p>{video.description}</p>}
          </div>
        </article>
      ))}
    </section>
  );
}

function WhereToWatch({ info }) {
  if (!info?.channels?.length) return null;
  return (
    <section className="watch-box" aria-label="Where to watch">
      <div className="watch-head"><Tv size={14} /><strong>Where to watch live</strong></div>
      <ul className="watch-list">
        {info.channels.map((entry) => (
          <li key={`${entry.region}-${entry.channels}`}><span>{entry.region}</span><strong>{entry.channels}</strong></li>
        ))}
      </ul>
    </section>
  );
}

const LIVE_REFRESH_SECONDS = 1.5;

export function MatchDetail({ match, onClose, onUpdate }) {
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState(null);
  const [refreshToken, setRefreshToken] = useState(0);
  const [selectedView, setView] = useState(null);
  const [inningsTab, setInningsTab] = useState("all");

  useEffect(() => {
    let timer;
    let pending;
    let state = matchState(match);
    let finished = false;

    async function refresh() {
      if (document.hidden || pending || finished) return;
      const controller = new AbortController();
      pending = controller;
      const started = performance.now();
      let seconds = state === "live" ? LIVE_REFRESH_SECONDS : 60;
      try {
        const result = await getMatchDetail(match.league_id, match.id, controller.signal);
        if (controller.signal.aborted) return;
        const next = matchState(result.match);
        if (state === "live" || next === "live") onUpdate?.(result);
        state = next;
        finished = state === "finished";
        seconds = result.refresh_after_seconds || (state === "live" ? LIVE_REFRESH_SECONDS : 60);
        setDetail(result);
        setError(null);
        if (state === "live") setView((previous) => previous ?? "balls");
      } catch (failure) {
        if (controller.signal.aborted) return;
        setError(failure.message);
        if (failure.status === 429) seconds = 30;
      } finally {
        if (!controller.signal.aborted) {
          pending = null;
          const elapsed = seconds === LIVE_REFRESH_SECONDS ? performance.now() - started : 0;
          if (!finished && !document.hidden) timer = window.setTimeout(refresh, Math.max(250, seconds * 1000 - elapsed));
        }
      }
    }

    function pause() {
      window.clearTimeout(timer);
      pending?.abort();
      pending = null;
    }
    const visibility = () => document.hidden ? pause() : refresh();
    document.addEventListener("visibilitychange", visibility);
    refresh();
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      pause();
    };
  }, [match, onUpdate, refreshToken]);

  const current = detail?.match || match;
  const live = matchState(current) === "live";
  const previewable = current.match_type === "t20";
  const view = selectedView ?? (live ? "balls" : previewable && matchState(current) === "upcoming" ? "preview" : "scorecard");

  useEffect(() => {
    const onKey = (event) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="match-detail-backdrop" onClick={onClose}>
      <aside className="match-detail" role="dialog" aria-modal="true" aria-label={`${current.name} scorecard`} onClick={(event) => event.stopPropagation()}>
        <div className="match-detail-head">
          <div><span className="eyebrow">{[formatLabel(current), current.description].filter(Boolean).join(" / ")}</span><h2>{current.name}</h2>{current.series && <p>{current.series}</p>}</div>
          <button className="square-button" onClick={onClose} aria-label="Close scorecard" autoFocus><X size={17} /></button>
        </div>
        {detail?.awards?.map((award) => <AwardBanner key={`${award.award}-${award.player}`} award={award} />)}
        <MatchCard match={current} compact />
        <WhereToWatch info={detail?.where_to_watch} />
        {current.toss_winner && <p className="match-detail-meta"><Coins size={13} />{current.toss_winner} won the toss and chose to {current.toss_choice}</p>}
        {detail?.notes?.length > 0 && <ul className="match-detail-notes">{detail.notes.map((note) => <li key={note}>{note}</li>)}</ul>}
        {detail?.commentary_delayed && view === "balls" && <div className="hint-banner" role="status">Commentary is delayed.{detail.balls.length > 0 && " Showing the last available deliveries."}</div>}
        {error && <div className="error-banner" role="alert">
          {error} <button type="button" className="text-button" onClick={() => setRefreshToken((value) => value + 1)}>Try again</button>
        </div>}
        {!detail && !error && <div className="skeleton-block" role="status" aria-label="Loading scorecard" />}
        {detail && (
          <div className="segmented-control innings-tabs" aria-label="Match view">
            {previewable && <button className={view === "preview" ? "selected" : ""} aria-pressed={view === "preview"} onClick={() => setView("preview")}>Preview</button>}
            {(live || detail.balls?.length > 0) && (
              <button className={view === "balls" ? "selected" : ""} aria-pressed={view === "balls"} onClick={() => setView("balls")}>Ball-by-ball</button>
            )}
            <button className={view === "scorecard" ? "selected" : ""} aria-pressed={view === "scorecard"} onClick={() => setView("scorecard")}>Scorecard</button>
            {current.match_started && <button className={view === 'analytics' ? 'selected' : ''} aria-pressed={view === 'analytics'} onClick={() => setView('analytics')}>Analytics</button>}
            <button className={view === 'info' ? 'selected' : ''} aria-pressed={view === 'info'} onClick={() => setView('info')}>Match info</button>
            {detail.videos?.length > 0 && (
              <button className={view === "videos" ? "selected" : ""} aria-pressed={view === "videos"} onClick={() => setView("videos")}>Videos ({detail.videos.length})</button>
            )}
          </div>
        )}
        {detail && view === "preview" && previewable ? (
          <Suspense fallback={<p role="status">Loading preview...</p>}>
            <MatchPreview match={current} />
          </Suspense>
        ) : detail && ['analytics', 'info', 'history'].includes(view) ? (
          <Suspense fallback={<p role="status">Loading match data...</p>}>
            <MatchInsights key={current.id} detail={detail} view={view} live={live} BallByBall={BallByBall} />
          </Suspense>
        ) : detail && view === "videos" && detail.videos?.length > 0 ? (
          <MatchVideos videos={detail.videos} />
        ) : detail && view === "balls" && (live || detail.balls?.length > 0) ? (
          <>
            <BallByBall balls={detail.balls} live={live} />
            {detail.balls.length >= 60 && <button className="btn btn-secondary" onClick={() => setView('history')}>Load full commentary</button>}
          </>
        ) : (
          <>
            {detail?.scorecard.length > 1 && (
              <div className="segmented-control innings-tabs" aria-label="Innings">
                {[["all", "All innings"], ...detail.scorecard.map((innings) => [String(innings.innings), `${innings.batting_team || "Innings"} ${detail.scorecard.filter((other) => other.batting_team === innings.batting_team).length > 1 ? `(${detail.scorecard.filter((other) => other.batting_team === innings.batting_team).indexOf(innings) + 1})` : ""}`.trim()])].map(([value, label]) => (
                  <button key={value} className={inningsTab === value ? "selected" : ""} aria-pressed={inningsTab === value} onClick={() => setInningsTab(value)}>{label}</button>
                ))}
              </div>
            )}
            {detail && (detail.scorecard.length
              ? detail.scorecard.filter((innings) => inningsTab === "all" || String(innings.innings) === inningsTab).map((innings) => <Scorecard key={innings.innings} innings={innings} />)
              : <p className="muted">{matchState(current) === "upcoming" ? "The scorecard appears once the match starts." : "No scorecard published for this match yet."}</p>)}
          </>
        )}
        {detail?.officials?.length > 0 && <p className="data-footnote">Officials: {detail.officials.join(", ")}</p>}
        <p className="data-footnote">Source: {detail?.source || "ESPNcricinfo"}. {live ? "Updates depend on when the live feed publishes each ball." : "Full scorecard."}</p>
      </aside>
    </div>
  );
}

const PAGE_SIZE = 48;

export default function LiveTab({ live, onOpenMatch, onSimulate }) {
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [day, setDay] = useState("all");
  const [series, setSeries] = useState("all");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const deferredQuery = useDeferredValue(query);
  const stripRef = useRef(null);

  const matches = useMemo(() => orderMatches(live.feed?.matches || []), [live.feed]);
  const seriesCounts = useMemo(() => countBy(matches, (match) => match.series), [matches]);
  const selected = useMemo(() => filterMatches(matches, {
    ...(series === "international" ? { scope: series } : { series }), query: deferredQuery,
  }), [matches, series, deferredQuery]);
  const days = useMemo(() => [...countBy(selected, matchDay)].sort(([a], [b]) => a.localeCompare(b)), [selected]);
  const visible = useMemo(() => filterMatches(selected, { state: filter, day }), [selected, filter, day]);
  const stateCounts = useMemo(() => countBy(filterMatches(selected, { day }), matchState), [selected, day]);
  const sections = useMemo(() => sectionMatches(visible.slice(0, limit)), [visible, limit]);
  const filtered = query || filter !== "all" || day !== "all" || series !== "all";

  useEffect(() => setLimit(PAGE_SIZE), [filter, day, series, deferredQuery]);
  const hasDays = days.length > 0;
  useEffect(() => {
    const strip = stripRef.current;
    const today = strip?.querySelector("[data-today]");
    if (strip && today) strip.scrollLeft = today.offsetLeft - (strip.clientWidth - today.offsetWidth) / 2;
  }, [hasDays]);

  function clearFilters() {
    setQuery(""); setFilter("all"); setDay("all"); setSeries("all");
  }

  return (
    <section className="live-page">
      <div className="section-toolbar">
        <FeedStatus live={live} />
        <div className="toolbar-actions">
          <label className="switch-label"><input type="checkbox" checked={live.autoRefresh} onChange={(event) => live.setAutoRefresh(event.target.checked)} />Auto-refresh</label>
          <button className="square-button" title="Refresh matches" aria-label="Refresh matches" onClick={live.refresh} disabled={live.loading}>{live.loading ? <Loader2 size={17} className="spin" /> : <RefreshCw size={17} />}</button>
        </div>
      </div>
      {live.error && <div className="error-banner" role="alert">{live.error.message}{live.feed ? " Last received scores are shown below." : ""}</div>}
      {live.feed?.partial && <div className="hint-banner" role="status">Some days could not be loaded just now; they will reappear on the next refresh.</div>}
      {days.length > 0 && (
        <div className="day-strip" role="group" aria-label="Match day" ref={stripRef}>
          <button className={day === "all" ? "selected" : ""} aria-pressed={day === "all"} onClick={() => setDay("all")}><small>Every day</small><strong>All</strong><span>{selected.length}</span></button>
          {days.map(([value, count]) => {
            const [weekday, ...rest] = dayLabel(value).split(" / ");
            return <button key={value} data-today={weekday === "Today" || undefined} className={day === value ? "selected" : ""} aria-pressed={day === value} onClick={() => setDay(value)}><small>{rest.length ? weekday : new Intl.DateTimeFormat("en", { weekday: "short" }).format(new Date(`${value}T12:00`))}</small><strong>{new Date(`${value}T12:00`).getDate()} {new Intl.DateTimeFormat("en", { month: "short" }).format(new Date(`${value}T12:00`))}</strong><span>{count}</span></button>;
          })}
        </div>
      )}
      <div className="live-filters">
        <div className="segmented-control" aria-label="Match status">
          {[["all", "All matches"], ["live", "Live"], ["upcoming", "Upcoming"], ["finished", "Results"]].map(([value, label]) => (
            <button key={value} aria-pressed={filter === value} className={filter === value ? "selected" : ""} onClick={() => setFilter(value)}>{label}<span>{value === "all" ? [...stateCounts.values()].reduce((sum, count) => sum + count, 0) : stateCounts.get(value) || 0}</span></button>
          ))}
        </div>
        <div className="live-search-row">
          <div className="search-field"><Search size={15} /><input aria-label="Search matches" placeholder="Search teams, leagues or venues" value={query} onChange={(event) => { setQuery(event.target.value); setDay("all"); }} /></div>
          <select aria-label="League" value={series} onChange={(event) => { setSeries(event.target.value); setDay("all"); }}>
            <option value="all">All competitions</option>
            <option value="international">International ({matches.filter((match) => match.international).length})</option>
            {Object.entries(leagues).map(([id, { label }]) => <option value={label} key={id}>{id.toUpperCase()} ({seriesCounts.get(label) || 0})</option>)}
          </select>
        </div>
      </div>
      {live.loading && !live.feed ? (
        <div className="fixtures-grid" aria-label="Loading matches">{[0, 1, 2].map((value) => <div className="skeleton-block" key={value} />)}</div>
      ) : visible.length ? (
        <>
          {sections.map((section) => (
            <section className="fixture-section" key={section.key} aria-label={section.title}>
              <h3 className="fixture-section-title">{section.key === "live" && <span className="pulse-dot" />}{section.title}<span>{section.matches.length}</span></h3>
              <div className="fixtures-grid">{section.matches.map((match, index) => <MatchCard key={match.id || `${match.name}-${index}`} match={match} onSimulate={onSimulate} onOpen={onOpenMatch} />)}</div>
            </section>
          ))}
          {visible.length > limit && <button className="btn btn-secondary show-more" onClick={() => setLimit((value) => value + PAGE_SIZE)}>Show more matches ({visible.length - limit} left)</button>}
        </>
      ) : (
        <div className="empty-state"><Radio size={32} /><h4>{live.feed ? "No matches in this view" : "Waiting for the match feed"}</h4>{filtered && <button className="text-button" onClick={clearFilters}>Clear filters</button>}</div>
      )}
      <p className="data-footnote">Source: {live.feed?.source || "ESPNcricinfo"}. Internationals, IPL, BBL and SA20. Delivery timing depends on the provider.</p>
    </section>
  );
}
