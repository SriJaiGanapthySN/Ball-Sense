import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, BarChart3, CheckCircle2, Crown, Dices, Trophy, Users } from "lucide-react";
import { COMPETITIONS, loadModel } from "../lib/dreamData.js";
import { draftCards, draftRules, emptyDraft } from "../lib/dreamDraft.js";
import { validateXI } from "../lib/dreamRules.js";
import { createDreamClient } from "../lib/dreamClient.js";
import { guideFor, joinList, stillNeeds } from "../lib/dreamGuide.js";
import { sharedSettings } from "../lib/gameShare.js";
import GameShare from "./GameShare.jsx";
import { Loading } from "./DreamPrimitives.jsx";
import DreamCaptain from "./DreamCaptain.jsx";
import DreamDraft from "./DreamDraft.jsx";
import "./Dream.css";
import "./DreamPlayers.css";
import "./DreamSeason.css";

const DreamPlayers = lazy(() => import("./DreamPlayers.jsx"));
const DreamSeason = lazy(() => import("./DreamSeason.jsx"));
const DreamStats = lazy(() => import("./DreamStats.jsx"));

const PLAY = [
  { id: "draft", label: "Build your XI", icon: Dices },
  { id: "captain", label: "Pick a captain", icon: Crown },
  { id: "season", label: "Play the season", icon: Trophy },
];
const EXPLORE = [
  { id: "players", label: "Players", icon: Users },
  { id: "stats", label: "Stats", icon: BarChart3 },
];

export default function DreamTab() {
  const [shared] = useState(() => sharedSettings(window.location.search, { league: COMPETITIONS.map(({ id }) => id) }));
  const [competition, setCompetition] = useState(shared.league ?? "ipl");
  const [models, setModels] = useState({});
  const [loadError, setLoadError] = useState(null);
  const [section, setSection] = useState("draft");
  const [visited, setVisited] = useState(["draft"]);
  const [drafts, setDrafts] = useState({});
  const clientRef = useRef(null);
  if (!clientRef.current) clientRef.current = createDreamClient();
  const client = clientRef.current;
  useEffect(() => () => client.terminate(), [client]);

  useEffect(() => {
    if (models[competition]) return undefined;
    let current = true;
    setLoadError(null);
    loadModel(competition)
      .then((model) => { if (current) setModels((previous) => ({ ...previous, [competition]: model })); })
      .catch((error) => { if (current) setLoadError(error.message || "The data could not be loaded."); });
    return () => { current = false; };
  }, [competition, models]);

  const model = models[competition];
  const rules = useMemo(() => (model ? draftRules(model) : null), [model]);
  const draft = drafts[competition] || emptyDraft();
  const xi = useMemo(() => (model ? draftCards(model, draft) : []), [model, draft]);
  const verdict = useMemo(() => (model ? validateXI(xi, rules) : null), [model, xi, rules]);
  const captain = xi.some((card) => card.pid === draft.captain) ? draft.captain : null;
  const played = !!draft.run;

  const setDraft = useCallback((update) => setDrafts((previous) => ({ ...previous, [competition]: update(previous[competition] || emptyDraft()) })), [competition]);

  function go(next) {
    setSection(next);
    setVisited((previous) => (previous.includes(next) ? previous : [...previous, next]));
  }
  // The play steps belong to one competition's draft, so a switch starts again at its draft; Explore stays put.
  function choose(id) {
    setCompetition(id);
    if (PLAY.some((item) => item.id === section)) go("draft");
  }
  // A team plays one season: the next draft starts from scratch (the team's name is the one thing kept), and the screens keyed by `game` start with it.
  function newDraft() {
    setDraft((current) => emptyDraft(current.game + 1, current.name));
    go("draft");
  }
  const meta = COMPETITIONS.find((item) => item.id === competition);
  const hint = {
    draft: model && (played ? "Played" : `${xi.length}/11 drafted`),
    captain: model && (captain ? model.players[captain].name : xi.length === 11 ? "Choose one" : "After the draft"),
    season: model && (played ? "Finished" : captain ? "Simulate" : "After the captain"),
  };
  const done = { draft: xi.length === 11, captain: !!captain, season: played };
  const guide = model && PLAY.some((item) => item.id === section) ? guideFor({ section, picked: xi.length, size: rules.size, captain, played }) : null;
  const needs = model && section === "draft" && !played ? stillNeeds(verdict) : [];
  // The one obvious next move, when it lives on another step.
  const nextAction = !guide ? null
    : section === "draft" && done.draft && !played ? { label: "Pick a captain", to: "captain" }
    : section === "season" && !captain ? { label: done.draft ? "Pick a captain" : "Back to your XI", to: done.draft ? "captain" : "draft" }
    : null;

  return (
    <section className="dr-page" aria-labelledby="dr-title">
      <header className="dr-hero">
        <div className="dr-hero-main">
          <span className="game-label amber"><Trophy size={15} />DREAM XI SEASON SIM</span>
          <h2 id="dr-title" className="dr-title">Spin. Draft. Win the season.</h2>
          <p className="dr-intro">Build an eleven from real players, name a captain, then watch them play a whole season against the real teams.</p>
        </div>
        <span className="simulation-tag">SIMULATION / NOT A FORECAST</span>
        {!played && <GameShare game="dream" settings={{ league: competition }} />}
      </header>
      {shared.warning && <p className="hint-banner" role="alert">{shared.warning}</p>}

      <span className="dr-label">League</span>
      <div className="dr-competitions" role="radiogroup" aria-label="League">
        {COMPETITIONS.map((item) => (
          <button key={item.id} role="radio" aria-checked={competition === item.id} className={`dr-comp ${competition === item.id ? "active" : ""}`} onClick={() => choose(item.id)}>
            <strong>{item.short}</strong><span>{item.home}</span>
          </button>
        ))}
      </div>

      <nav className="dr-steps" aria-label="Dream XI sections">
        {PLAY.map((item, index) => {
          const Icon = item.icon;
          return (
            <button key={item.id} className={`dr-step ${section === item.id ? "active" : ""}${done[item.id] ? " done" : ""}`} onClick={() => go(item.id)} aria-current={section === item.id ? "step" : undefined}>
              <span className="dr-step-no">{done[item.id] ? <CheckCircle2 size={15} aria-label="done" /> : index + 1}</span>
              <span className="dr-step-text"><strong><Icon size={14} />{item.label}</strong><small>{hint[item.id]}</small></span>
            </button>
          );
        })}
      </nav>

      {guide && (
        <div className="dr-guide" role="status">
          <span className="dr-guide-step">Step {guide.step} of 3</span>
          <div>
            <strong>{guide.title}</strong>
            <p>{guide.text}</p>
            {needs.length > 0 && <p className="dr-guide-needs">Your XI still needs {joinList(needs)}.</p>}
          </div>
          {nextAction && <button className="btn" onClick={() => go(nextAction.to)}>{nextAction.label}<ArrowRight size={16} /></button>}
        </div>
      )}
      {!guide && (
        <div className="dr-guide browse">
          <span className="dr-guide-step">Browsing</span>
          <div><strong>{section === "players" ? "Every player, every rating" : "The numbers behind the ratings"}</strong><p>Nothing here affects your XI.</p></div>
          <button className="btn btn-secondary" onClick={() => go(done.draft ? (captain ? "season" : "captain") : "draft")}>Back to the game<ArrowRight size={16} /></button>
        </div>
      )}

      {loadError && <div className="error-banner" role="alert">{loadError} <button className="text-button" onClick={() => { setLoadError(null); setModels((previous) => ({ ...previous })); }}>Try again</button></div>}
      {!model && !loadError && <Loading label={`Loading ${meta.short} data`} />}
      {model && (
        <div className="dr-sections" key={competition}>
          <div hidden={section !== "draft"}><DreamDraft key={draft.game} model={model} rules={rules} draft={draft} setDraft={setDraft} xi={xi} verdict={verdict} active={section === "draft"} onNext={() => go("captain")} onSeason={() => go("season")} onNew={newDraft} /></div>
          <div hidden={section !== "captain"}>{visited.includes("captain") && <DreamCaptain key={draft.game} model={model} xi={xi} draft={draft} setDraft={setDraft} played={played} onNext={() => go("season")} onBack={() => go("draft")} onNew={newDraft} />}</div>
          <Suspense fallback={<Loading label="Loading XI section" />}>
            <div hidden={section !== "season"}>{visited.includes("season") && <DreamSeason key={draft.game} model={model} xi={xi} verdict={verdict} client={client} captain={captain} name={draft.name} onName={(name) => setDraft((current) => ({ ...current, name }))} run={draft.run} onRun={(result) => setDraft((current) => ({ ...current, run: result }))} onBuild={() => go("draft")} onCaptain={() => go("captain")} onNew={newDraft} />}</div>
            <div hidden={section !== "players"}>{visited.includes("players") && <DreamPlayers model={model} />}</div>
            <div hidden={section !== "stats"}>{visited.includes("stats") && <DreamStats model={model} />}</div>
          </Suspense>
        </div>
      )}
      <div className="dr-explore-row">
        <span>Just browsing?</span>
        {EXPLORE.map((item) => {
          const Icon = item.icon;
          return <button key={item.id} className={`text-button ${section === item.id ? "active" : ""}`} onClick={() => go(item.id)} aria-current={section === item.id ? "page" : undefined}><Icon size={14} />{item.id === "players" ? "Look up any player" : "See the stats"}</button>;
        })}
      </div>
      <details className="dr-about">
        <summary>About the data</summary>
        <p className="data-footnote">{meta.label}{model ? ` / ${model.data.source.matches.toLocaleString()} matches through ${model.data.source.to}` : ""}. {competition !== "ipl" && "Seasons are labelled by their finishing year. "}Ratings use Cricsheet ball-by-ball data (ODC-BY). Opponents use representative XIs from the season you pick. Matches abandoned without a ball bowled are not included. Simulations are not predictions.</p>
      </details>
    </section>
  );
}
