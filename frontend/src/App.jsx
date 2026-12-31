import { lazy, Suspense, useEffect, useState } from "react";
import { BackgroundMusic } from './components/MatchAudio.jsx';
import Navbar from "./components/Navbar.jsx";
import LandingPage from "./components/LandingPage.jsx";
import ScoreTicker from "./components/ScoreTicker.jsx";
import { STAT_GAMES } from "./components/statGameLinks.js";
import { getStatus } from "./api.js";
import useLiveMatches from "./hooks/useLiveMatches.js";
import { matchState } from "./lib/liveMatches.js";
import { scenarioFromMatch } from "./lib/chaseScenario.js";
import { inviteCode } from "./lib/handMultiplayer.js";
import { linkedTab, pageLink } from "./lib/siteLinks.js";

const LiveTab = lazy(() => import("./components/LiveTab.jsx"));
const MatchDetail = lazy(() => import("./components/LiveTab.jsx").then((module) => ({ default: module.MatchDetail })));
const PredictorTab = lazy(() => import("./components/PredictorTab.jsx"));
const PlayerComparisonTab = lazy(() => import("./components/PlayerComparisonTab.jsx"));
const DashboardTab = lazy(() => import("./components/DashboardTab.jsx"));
const HandCricketTab = lazy(() => import("./components/HandCricketTab.jsx"));
const BookCricketTab = lazy(() => import("./components/BookCricketTab.jsx"));
const WhatIfTab = lazy(() => import("./components/WhatIfTab.jsx"));
const DreamTab = lazy(() => import("./components/DreamTab.jsx"));
const IplAuctionTab = lazy(() => import("./components/IplAuctionTab.jsx"));
const GuessPlayerTab = lazy(() => import("./components/GuessPlayerTab.jsx"));
const FoursTab = lazy(() => import("./components/FoursTab.jsx"));
const AkinatorTab = lazy(() => import("./components/AkinatorTab.jsx"));
const ChaseTab = lazy(() => import("./components/ChaseTab.jsx"));
const StatGamesTab = lazy(() => import("./components/StatGamesTab.jsx"));

const PAGES = {
  home: { title: "Match Centre", category: "Your cricket workspace" },
  predict: { title: "Series Predictor", category: "Intelligence" },
  live: { title: "Live Matches", category: "Match Centre" },
  compare: { title: "Player Comparison", category: "Intelligence" },
  dashboard: { title: "Analytics", category: "Intelligence" },
  handcricket: { title: "Hand Cricket", category: "The Pavilion" },
  bookcricket: { title: "Book Cricket", category: "The Pavilion" },
  whatif: { title: "What If Lab", category: "The Pavilion" },
  dream: { title: "Dream XI Season Sim", category: "The Pavilion" },
  auction: { title: "IPL Auction", category: "The Pavilion" },
  guess: { title: "Guess the Player", category: "The Pavilion" },
  fours: { title: "Cricket Fours", category: "The Pavilion" },
  akinator: { title: "Cricket Akinator", category: "The Pavilion" },
  chase: { title: "Chase Challenge", category: "The Pavilion" },
  ...Object.fromEntries(STAT_GAMES.map(({ id, title }) => [id, { title, category: "IPL quick games" }])),
};

const GAME_TABS = ["handcricket", "bookcricket", "whatif", "dream", "auction", "chase", ...STAT_GAMES.map(({ id }) => id)];

// A shared page link (?tab=bingo) opens that page, with any room invite on it; a bare room invite opens Hand Cricket.
const firstTab = () => linkedTab(window.location.search, PAGES, window.location.pathname) || (inviteCode(window.location.search) ? "handcricket" : "home");

export default function App() {
  const [tab, updateTab] = useState(firstTab);
  const [openedGames, setOpenedGames] = useState(() => GAME_TABS.includes(tab) ? [tab] : []);
  const [status, setStatus] = useState(null);
  const [importedScenario, setImportedScenario] = useState(null);
  const [openMatch, setOpenMatch] = useState(null);
  // The ticker runs everywhere except the 3D/animated games, where a background refresh isn't worth the jank.
  const live = useLiveMatches(!["handcricket", "bookcricket", "dream", "auction", "chase"].includes(tab));

  function setTab(next) {
    if (!PAGES[next]) return;
    updateTab(next);
    if (GAME_TABS.includes(next)) {
      setOpenedGames((previous) => previous.includes(next) ? previous : [...previous, next]);
    }
    // The address bar always holds this page's own link, ready to share or reload.
    window.history.replaceState(window.history.state, "", pageLink(window.location, next));
    window.scrollTo({ top: 0, left: 0 });
  }

  useEffect(() => { document.title = `${PAGES[tab].title} | Ballsense`; }, [tab]);

  useEffect(() => {
    getStatus()
      .then(setStatus)
      .catch(() => setStatus(null));
  }, []);

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <Navbar tab={tab} setTab={setTab} hasLive={live.feed?.matches.some((match) => matchState(match) === "live")} />
      <div className={`workspace-main${tab === "chase" ? " chase-workspace" : ""}`}>
        <header className="workspace-header">
          <div className="workspace-title" key={tab}>
            <span className="workspace-eyebrow">{PAGES[tab].category}</span>
            <h1>{PAGES[tab].title}</h1>
          </div>
          <BackgroundMusic />
          <div className="workspace-date">
            <span className={`connection-dot ${status ? "connected" : ""}`} />
            {new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric" }).format(new Date())}
          </div>
        </header>
        {tab !== "chase" && tab !== "handcricket" && <ScoreTicker live={live} onOpen={setOpenMatch} />}
        <main id="main-content" tabIndex={-1}>
          <Suspense fallback={<div className="content"><div className="skeleton-block" role="status" aria-label="Loading section" /></div>}>
          {tab === "home" ? (
            <LandingPage onNavigate={setTab} live={live} onOpenMatch={setOpenMatch} />
          ) : !GAME_TABS.includes(tab) ? (
            <div className="content" key={tab}>
              {tab === "predict" && <PredictorTab />}
              {tab === "live" && <LiveTab live={live} onOpenMatch={setOpenMatch} onSimulate={(match) => { setImportedScenario(scenarioFromMatch(match)); setTab("whatif"); }} />}
              {tab === "compare" && <PlayerComparisonTab />}
              {tab === "dashboard" && <DashboardTab />}
              {tab === "guess" && <GuessPlayerTab />}
              {tab === "fours" && <FoursTab />}
              {tab === "akinator" && <AkinatorTab />}
            </div>
          ) : null}
          <div key="handcricket" className="content" hidden={tab !== "handcricket"}>{openedGames.includes("handcricket") && <HandCricketTab active={tab === "handcricket"} />}</div>
          <div key="bookcricket" className="content" hidden={tab !== "bookcricket"}>{openedGames.includes("bookcricket") && <BookCricketTab active={tab === "bookcricket"} />}</div>
          <div key="whatif" className="content" hidden={tab !== "whatif"}>{openedGames.includes("whatif") && <WhatIfTab importedScenario={importedScenario} active={tab === "whatif"} />}</div>
          <div key="dream" className="content" hidden={tab !== "dream"}>{openedGames.includes("dream") && <DreamTab />}</div>
          <div key="auction" className="content" hidden={tab !== "auction"}>{openedGames.includes("auction") && <IplAuctionTab />}</div>
          <div key="chase" className="content" hidden={tab !== "chase"}>{openedGames.includes("chase") && <ChaseTab active={tab === "chase"} />}</div>
          {STAT_GAMES.map(({ id }) => (
            <div key={id} className="content" hidden={tab !== id}>
              {openedGames.includes(id) && <StatGamesTab mode={id} active={tab === id && !openMatch} />}
            </div>
          ))}
          </Suspense>
        </main>
        {openMatch && (
          <Suspense fallback={<div className="match-detail-backdrop"><button className="btn" onClick={() => setOpenMatch(null)}>Opening scorecard... Cancel</button></div>}>
            <MatchDetail key={`${openMatch.league_id}:${openMatch.id}`} match={openMatch} onUpdate={live.updateMatch} onClose={() => setOpenMatch(null)} />
          </Suspense>
        )}
      </div>
    </div>
  );
}
