import { ArrowRight, ArrowUpRight, BarChart3, BookOpen, FlaskConical, Hand, LayoutDashboard, Radio, Trophy, Users } from "lucide-react";
import { FeedStatus, MatchCard } from "./LiveTab.jsx";
import { matchState, orderMatches } from "../lib/liveMatches.js";
import Wordmark from "./Wordmark.jsx";

const WORKSPACE = [
  { id: "dashboard", icon: LayoutDashboard, label: "Analytics", meta: "The numbers" },
  { id: "predict", icon: BarChart3, label: "Series Predictor", meta: "The next contest" },
  { id: "compare", icon: Users, label: "Player Comparison", meta: "Head to head" },
];

function scoreLine(match) {
  return (match.team_info || []).map((team) => `${team.abbreviation || team.name} ${team.score?.split(" (")[0] || ""}`.trim()).join(" v ");
}

/** The two feed stories worth leading with: the next international and the latest international result. */
export function headlineMatches(matches, now = Date.now()) {
  const internationals = matches.filter((match) => match.international && match.teams?.length === 2);
  const time = (match) => Date.parse(match.start_time || match.date || "") || 0;
  const live = internationals.find((match) => matchState(match) === "live");
  const next = internationals.filter((match) => matchState(match) === "upcoming" && time(match) >= now - 3_600_000).sort((a, b) => time(a) - time(b))[0];
  const result = internationals.filter((match) => matchState(match) === "finished").sort((a, b) => time(b) - time(a))[0];
  return { lead: live || next || null, result: result || null };
}

export default function LandingPage({ onNavigate, live, onOpenMatch }) {
  const matches = orderMatches(live.feed?.matches || []);
  const { lead, result } = headlineMatches(matches);
  const today = new Intl.DateTimeFormat("en", { weekday: "long", day: "numeric", month: "long" }).format(new Date());
  const count = (state) => (live.feed ? matches.filter((match) => matchState(match) === state).length : null);

  return (
    <div className="overview-page">
      <section className="hero">
        <img className="hero-photo" src="/cricket-ground.jpg" alt="" />
        <div className="hero-copy">
          <span className="kicker">{today}</span>
          <h2>{live.feed ? <><em>{matches.length}</em> matches.</> : <><em>Every</em> match.</>}<br />Every ground.</h2>
          <p>Scores and full scorecards from internationals to the domestic circuit, alongside the numbers, the models and a few games to fill the rain delays.</p>
          <div className="hero-actions">
            <button className="pill-button primary" onClick={() => onNavigate("live")}><Radio size={16} />Match centre</button>
            <button className="pill-button" onClick={() => onNavigate("guess")}>Today's puzzle<ArrowRight size={16} /></button>
          </div>
        </div>
      </section>

      <dl className="stat-strip">
        {[["Live now", count("live")], ["Fixtures", count("upcoming")], ["Results", count("finished")], ["Internationals", live.feed ? matches.filter((match) => match.international).length : null]].map(([label, value]) => (
          <div key={label}><dt>{label}</dt><dd>{value ?? "--"}</dd></div>
        ))}
      </dl>

      <section className="overview-section">
        <h2 className="section-kicker">Up next</h2>
        <div className="up-next">
          {lead && (
            <button className="up-next-card featured" onClick={() => onOpenMatch(lead)}>
              <span className="kicker">{matchState(lead) === "live" ? "Live now" : "Next international"}</span>
              <strong>{lead.name}</strong>
              <span>{[lead.description, lead.series].filter(Boolean).join(" / ")}</span>
              <small>{matchState(lead) === "live" ? scoreLine(lead) : new Date(lead.start_time).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}{lead.venue ? ` / ${lead.venue}` : ""}</small>
            </button>
          )}
          {result && (
            <button className="up-next-card" onClick={() => onOpenMatch(result)}>
              <span className="kicker">Latest result</span>
              <strong>{result.status || result.name}</strong>
              <span>{scoreLine(result)}</span>
              <small>{[result.description, result.series].filter(Boolean).join(" / ")}. Scorecard and player of the match.</small>
            </button>
          )}
          <button className="up-next-card" onClick={() => onNavigate("guess")}>
            <span className="kicker">Daily game</span>
            <strong>Guess the player</strong>
            <span>A current international every day. No clues: each guess tells you which way to look. Eight guesses.</span>
          </button>
          <button className="up-next-card" onClick={() => onNavigate("dream")}>
            <span className="kicker">Season sim</span>
            <strong>Spin a Dream XI</strong>
            <span>Draft from IPL, WPL and international sides, then play a whole season ball by ball.</span>
          </button>
        </div>
      </section>

      <section className="overview-section">
        <div className="section-toolbar">
          <h2 className="section-kicker">On the scoreboard</h2>
          <button className="text-button" onClick={() => onNavigate("live")}>All matches<ArrowUpRight size={16} /></button>
        </div>
        <FeedStatus live={live} />
        {live.error && <div className="error-banner" role="alert">{live.error.message}</div>}
        {matches.length
          ? <div className="fixtures-grid overview-fixtures">{matches.slice(0, 3).map((match, index) => <MatchCard key={match.id || index} match={match} onOpen={onOpenMatch} />)}</div>
          : live.loading
            ? <div className="fixtures-grid overview-fixtures">{[0, 1, 2].map((value) => <div className="skeleton-block" key={value} />)}</div>
            : <div className="overview-empty"><Radio size={24} /><div><strong>{live.feed ? "No current matches" : "The live feed is unavailable"}</strong><span>{live.feed ? "No fixtures in the live feed right now." : "Games and historical analytics are still available."}</span></div><button className="text-button" onClick={() => onNavigate("live")}>Match centre<ArrowRight size={16} /></button></div>}
      </section>

      <section className="overview-section">
        <div className="section-toolbar"><h2 className="section-kicker">The pavilion</h2><span className="quiet-label">5 games / no sign-up</span></div>
        <div className="pavilion-grid">
          <button className="pavilion-item hand" onClick={() => onNavigate("handcricket")}><div><span className="eyebrow">01 / You vs computer</span><h3>Hand Cricket</h3><span className="pavilion-action">Play a match<ArrowUpRight size={18} /></span></div><Hand size={80} strokeWidth={1.2} /></button>
          <button className="pavilion-item whatif" onClick={() => onNavigate("whatif")}><div><span className="eyebrow">02 / Alternate outcomes</span><h3>What If Lab</h3><span className="pavilion-action">Set the scenario<ArrowUpRight size={18} /></span></div><FlaskConical size={76} strokeWidth={1.2} /></button>
          <button className="pavilion-item book" onClick={() => onNavigate("bookcricket")}><div><span className="eyebrow">03 / Between the pages</span><h3>Book Cricket</h3><span className="pavilion-action">Open the book<ArrowUpRight size={18} /></span></div><BookOpen size={76} strokeWidth={1.2} /></button>
          <button className="pavilion-item dream" onClick={() => onNavigate("dream")}><div><span className="eyebrow">04 / Your eleven, the season</span><h3>Dream XI Season Sim</h3><span className="pavilion-action">Pick, simulate, win<ArrowUpRight size={18} /></span></div><Trophy size={76} strokeWidth={1.2} /></button>
        </div>
      </section>

      <section className="overview-section">
        <h2 className="section-kicker">The analyst's desk</h2>
        <div className="workspace-shortcuts">{WORKSPACE.map(({ id, icon: Icon, label, meta }) => <button key={id} onClick={() => onNavigate(id)}><Icon size={20} /><span><small>{meta}</small><strong>{label}</strong></span><ArrowUpRight size={16} /></button>)}</div>
      </section>
      <footer className="overview-footer"><Wordmark /><span>Live scores. Historical records. New possibilities.</span></footer>
    </div>
  );
}
