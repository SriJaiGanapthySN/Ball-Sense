import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, BarChart3, BookOpen, Brain, FlaskConical, Gavel, Grid2x2, Hand, Home, LayoutDashboard, Radio, Search, Target, Trophy, Users, UserSearch, X } from "lucide-react";
import { STAT_GAMES } from "./statGameLinks.js";

const TABS = [
  { id: "home", label: "Overview", icon: Home, group: "Match centre" },
  { id: "live", label: "Live Matches", icon: Radio, group: "Match centre" },
  { id: "dashboard", label: "Analytics", icon: LayoutDashboard, group: "Intelligence" },
  { id: "predict", label: "Series Predictor", icon: BarChart3, group: "Intelligence" },
  { id: "compare", label: "Player Comparison", icon: Users, group: "Intelligence" },
  { id: "handcricket", label: "Hand Cricket", icon: Hand, group: "The pavilion" },
  { id: "bookcricket", label: "Book Cricket", icon: BookOpen, group: "The pavilion" },
  { id: "whatif", label: "What If Lab", icon: FlaskConical, group: "The pavilion" },
  { id: "dream", label: "Dream XI Sim", icon: Trophy, group: "The pavilion" },
  { id: "auction", label: "IPL Auction", icon: Gavel, group: "The pavilion" },
  ...STAT_GAMES.map(({ id, title, icon }) => ({ id, label: title, icon, group: "The pavilion" })),
  { id: "guess", label: "Guess the Player", icon: UserSearch, group: "The pavilion" },
  { id: "fours", label: "Cricket Fours", icon: Grid2x2, group: "The pavilion" },
  { id: "akinator", label: "Cricket Akinator", icon: Brain, group: "The pavilion" },
  { id: "chase", label: "Chase Challenge", icon: Target, group: "The pavilion" },
];
const GROUPS = ["Match centre", "Intelligence", "The pavilion"];

function PageFinder({ tab, setTab }) {
  const dialog = useRef(null);
  const [query, setQuery] = useState("");
  const matches = TABS.filter(({ label }) => label.toLowerCase().includes(query.trim().toLowerCase()));

  useEffect(() => {
    function shortcut(event) {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k" || event.altKey || event.shiftKey || event.repeat) return;
      if (document.fullscreenElement || document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')) return;
      event.preventDefault();
      dialog.current.showModal();
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);

  function jump(id) {
    dialog.current.close();
    setTab(id);
  }

  return (
    <>
      <button className="rail-find" aria-label="Find a page" aria-haspopup="dialog" aria-keyshortcuts="Control+k Meta+k"
        title="Find a page (Ctrl or Cmd + K)" onClick={() => dialog.current.showModal()}>
        <Search size={17} /><span>Find a page</span><kbd>Ctrl K</kbd>
      </button>
      <dialog ref={dialog} aria-label="Find a page" className="page-finder" onClose={() => setQuery("")}
        onKeyDown={(event) => { if (event.key === "Escape") event.currentTarget.close(); }}
        onClick={(event) => { if (event.target === event.currentTarget) dialog.current.close(); }}>
        <form onSubmit={(event) => { event.preventDefault(); if (matches.length) jump(matches[0].id); }}>
          <Search size={20} />
          <input type="search" aria-label="Search pages" placeholder="Search games and pages" autoComplete="off"
            value={query} onChange={(event) => setQuery(event.target.value)} />
          <button type="button" className="square-button" aria-label="Close page finder" onClick={() => dialog.current.close()}><X size={16} /></button>
        </form>
        <div className="page-choices" key={query}>
          {!matches.length && <p role="status">No matching pages. Try a shorter name.</p>}
          {matches.map(({ id, label, icon: Icon, group }) => (
            <button key={id} aria-current={id === tab ? "page" : undefined} onClick={() => jump(id)}>
              <Icon size={18} /><span>{label}</span><small>{group}</small><ArrowUpRight size={16} />
            </button>
          ))}
        </div>
      </dialog>
    </>
  );
}

export default function Navbar({ tab, setTab, hasLive }) {
  const rail = useRef(null);
  const activeTab = useRef(null);

  useEffect(() => {
    const button = activeTab.current;
    // Font loading and switching between sidebar and top bar can move the active tab off-screen.
    const observer = new ResizeObserver(() => button.scrollIntoView({ block: "nearest", inline: "center" }));
    observer.observe(rail.current);
    observer.observe(button);
    return () => observer.disconnect();
  }, [tab]);

  return (
    <nav className="rail" ref={rail} aria-label="Main navigation">
      <button className="rail-brand" onClick={() => setTab("home")} aria-label="Ballsense overview">
        <span className="rail-mark" aria-hidden="true" />
        <strong className="rail-wordmark" aria-hidden="true">Ball<span>sense</span></strong>
      </button>
      <PageFinder tab={tab} setTab={setTab} />
      <div className="rail-links">
        {GROUPS.map((group) => (
          <div className="rail-group" role="group" aria-label={group} key={group}>
            <span className="rail-group-label" aria-hidden="true">{group}</span>
            {TABS.filter((item) => item.group === group).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                ref={tab === id ? activeTab : null}
                className={`rail-link ${tab === id ? "active" : ""}`}
                onClick={() => setTab(id)}
                aria-current={tab === id ? "page" : undefined}
              >
                <Icon size={20} aria-hidden="true" />
                <span className="rail-label">{label}</span>
                {id === "live" && hasLive && <span className="rail-live-dot" aria-hidden="true" />}
              </button>
            ))}
          </div>
        ))}
      </div>
    </nav>
  );
}
