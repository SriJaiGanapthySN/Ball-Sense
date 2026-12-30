import { useMemo, useState } from "react";
import { ArrowRight, ArrowUpRight, BarChart3, BookOpen, Brain, FlaskConical, Gavel, Grid2x2, Hand, LayoutDashboard, Radio, Target, Trophy, Users, UserSearch } from "lucide-react";
import { FeedStatus, MatchCard } from "./MatchCard.jsx";
import { STAT_GAMES } from "./statGameLinks.js";
import { matchState, orderMatches } from "../lib/liveMatches.js";
import Wordmark from "./Wordmark.jsx";
import smallGround from "../assets/cricket-ground-800.webp";
import largeGround from "../assets/cricket-ground-1440.webp";

const GAMES = [
  { id: "dream", group: "Simulators", icon: Trophy, kicker: "Season sim", title: "Dream XI Season Sim", blurb: "Spin a team and a year, draft your eleven with a captain, then play the whole season ball by ball.", action: "Pick, simulate, win" },
  { id: "auction", group: "Simulators", icon: Gavel, kicker: "Solo or 2-10 owners", title: "IPL Auction", blurb: "Bid for your XI, name a captain and play all 74 matches of the season.", action: "Enter the auction" },
  ...STAT_GAMES.map((game) => ({ ...game, group: "Quick play" })),
  { id: "guess", group: "Puzzles", icon: UserSearch, kicker: "Daily game", title: "Guess the Player", blurb: "One current international a day, new at midnight India time.", action: "Today's puzzle" },
  { id: "fours", group: "Puzzles", icon: Grid2x2, kicker: "Unlimited rounds", title: "Cricket Fours", blurb: "Connect four players by stats, achievements, teams or playing styles.", action: "Play Fours" },
  { id: "akinator", group: "Puzzles", icon: Brain, kicker: "Reverse quiz", title: "Cricket Akinator", blurb: "Think of a player. Can I guess who it is?", action: "Play Akinator" },
  { id: "chase", group: "Stadium", icon: Target, kicker: "3D scenario", title: "Chase Challenge", blurb: "Pick Easy, Medium or Hard chases and bat ball by ball in the 3D arena.", action: "Start a chase" },
  { id: "handcricket", group: "Stadium", icon: Hand, kicker: "Solo or online", title: "Hand Cricket", action: "Play a match" },
  { id: "bookcricket", group: "Stadium", icon: BookOpen, kicker: "Between the pages", title: "Book Cricket", action: "Open the book" },
  { id: "whatif", group: "Simulators", icon: FlaskConical, kicker: "Alternate outcomes", title: "What If Lab", action: "Set the scenario" },
];
const FILTERS = ["All games", ...new Set(GAMES.map((game) => game.group))];

const FEATURES = [
  { id: "live", label: "Matches", icon: Radio, title: <><em>Three</em> leagues.<br />One scoreboard.</>,
    blurb: "Follow the IPL, Big Bash League and SA20 with live scores, ball-by-ball commentary and full scorecards.", action: "Match centre" },
  { ...GAMES.find((game) => game.id === "blind"), label: "Stat Ranking", title: <><em>Six</em> players.<br />Put them in order.</>, action: "Play Stat Ranking" },
  { ...GAMES.find((game) => game.id === "dream"), label: "Dream XI", title: <>Your <em>eleven.</em><br />A whole season.</>, action: "Draft your XI" },
];

const DESK = [
  { id: "dashboard", icon: LayoutDashboard, label: "Analytics", meta: "The numbers", blurb: "Leaderboards, runs by year and team records." },
  { id: "predict", icon: BarChart3, label: "Series Predictor", meta: "The next contest", blurb: "Two sides and a format in, a series forecast out." },
  { id: "compare", icon: Users, label: "Player Comparison", meta: "Head to head", blurb: "Any two players side by side, format by format." },
];

function scoreLine(match) {
  return (match.team_info || []).map((team) => `${team.abbreviation || team.name} ${team.score?.split(" (")[0] || ""}`.trim()).join(" v ");
}

const startsAt = (match) => new Date(match.start_time).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Lead with a live fixture or the next start, alongside the latest league result. */
export function headlineMatches(matches, now = Date.now()) {
  const fixtures = matches.filter((match) => match.teams?.length === 2);
  const time = (match) => Date.parse(match.start_time || match.date || "") || 0;
  const live = fixtures.find((match) => matchState(match) === "live");
  const next = fixtures.filter((match) => matchState(match) === "upcoming" && time(match) >= now - 3_600_000).sort((a, b) => time(a) - time(b))[0];
  const result = fixtures.filter((match) => matchState(match) === "finished").sort((a, b) => time(b) - time(a))[0];
  return { lead: live || next || null, result: result || null };
}

export default function LandingPage({ onNavigate, live, onOpenMatch }) {
  const [feature, setFeature] = useState(FEATURES[0]);
  const [filter, setFilter] = useState(FILTERS[0]);
  const games = filter === FILTERS[0] ? GAMES : GAMES.filter((game) => game.group === filter);
  const FeatureIcon = feature.icon;
  const matches = useMemo(() => orderMatches(live.feed?.matches || []), [live.feed]);
  const { lead, result } = headlineMatches(matches);
  const today = new Intl.DateTimeFormat("en", { weekday: "long", day: "numeric", month: "long" }).format(new Date());
  const count = (state) => (live.feed ? matches.filter((match) => matchState(match) === state).length : null);
  const stats = [["Live now", count("live")], ["Fixtures", count("upcoming")], ["Results", count("finished")], ["Total matches", live.feed ? matches.length : null]];

  return (
    <div className="overview-page home">
      <section className="home-lead" data-feature={feature.id}>
        <picture className="home-lead-photo">
          <source type="image/webp" media="(max-width: 800px)" srcSet={smallGround} />
          <source type="image/webp" srcSet={largeGround} />
          <img src="/cricket-ground.jpg" fetchpriority="high" alt="" />
        </picture>
        <div className="home-spotlights" role="group" aria-label="Featured experiences">
          {FEATURES.map((item) => (
            <button key={item.id} aria-pressed={feature.id === item.id} onClick={() => setFeature(item)}>{item.label}</button>
          ))}
        </div>
        <div className="home-lead-copy" aria-live="polite">
          <div key={feature.id}>
            <span className="kicker">{today}</span>
            <h2>{feature.title}</h2>
            <p>{feature.blurb}</p>
          </div>
          <div className="hero-actions">
            <button className="pill-button primary" onClick={() => onNavigate(feature.id)}><FeatureIcon size={16} />{feature.action}</button>
            <button className="pill-button" onClick={() => onNavigate("guess")}>Today's puzzle<ArrowRight size={16} /></button>
          </div>
        </div>
        {lead && (
          <button className="home-lead-match" onClick={() => onOpenMatch(lead)}>
            <span className="kicker">{matchState(lead) === "live" ? "Live now" : "Next match"} / {lead.series}</span>
            <strong>{lead.name}</strong>
            <small>{[lead.description, matchState(lead) === "live" ? scoreLine(lead) : startsAt(lead), lead.venue].filter(Boolean).join(" / ")}</small>
            <ArrowUpRight className="home-lead-arrow" size={20} aria-hidden="true" />
          </button>
        )}
      </section>

      <aside className="home-today" aria-label="Today's feed">
        <span className="kicker">{live.feed?.current_only ? "Current scores only" : "Today's feed"}</span>
        <dl className="home-stats">
          {stats.map(([label, value]) => <div key={label}><dt>{label}</dt><dd key={value}>{value ?? "--"}</dd></div>)}
        </dl>
        {result ? (
          <button className="home-result" onClick={() => onOpenMatch(result)}>
            <span className="kicker">Latest result</span>
            <strong>{result.status || result.name}</strong>
            <span>{scoreLine(result)}</span>
            <small>{[result.description, result.series].filter(Boolean).join(" / ")}</small>
          </button>
        ) : <p className="home-today-note">Results appear here when a league match finishes.</p>}
      </aside>

      <section className="home-board">
        <div className="section-toolbar">
          <h2 className="home-heading">On the scoreboard</h2>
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

      <section className="home-pavilion">
        <div className="section-toolbar"><h2 className="home-heading">The pavilion</h2><span className="quiet-label" role="status">{games.length} games / no sign-up</span></div>
        <div className="home-filters segmented-control" role="group" aria-label="Filter games">
          {FILTERS.map((label) => (
            <button key={label} className={filter === label ? "selected" : ""} aria-pressed={filter === label} onClick={() => setFilter(label)}>{label}</button>
          ))}
        </div>
        <div className={`bento${games === GAMES ? "" : " filtered"}`} key={filter}>
          {games.map(({ id, icon: Icon, kicker, title, blurb, action, group }, index) => (
            <button key={id} className={`bento-tile ${id}`} data-group={group} style={{ "--step": index }} onClick={() => onNavigate(id)}>
              <span className="kicker">{kicker}</span>
              <h3>{title}</h3>
              {blurb && <p>{blurb}</p>}
              <span className="bento-action">{action}<ArrowUpRight size={16} /></span>
              <Icon className="bento-art" size={160} strokeWidth={1} aria-hidden="true" />
            </button>
          ))}
        </div>
      </section>

      <section className="home-desk">
        <div className="section-toolbar"><h2 className="home-heading">The analyst's desk</h2></div>
        <div className="desk-grid">
          {DESK.map(({ id, icon: Icon, label, meta, blurb }) => (
            <button key={id} className="desk-tile" onClick={() => onNavigate(id)}>
              <Icon className="desk-icon" size={22} aria-hidden="true" />
              <span className="kicker">{meta}</span>
              <strong>{label}</strong>
              <small>{blurb}</small>
              <ArrowUpRight className="desk-arrow" size={18} aria-hidden="true" />
            </button>
          ))}
        </div>
      </section>
      <footer className="overview-footer"><Wordmark /><span>Live scores. Historical records. New possibilities.</span></footer>
    </div>
  );
}
