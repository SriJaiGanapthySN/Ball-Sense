import { useEffect, useRef } from "react";
import { Brain } from "lucide-react";
import { BarChart3, BookOpen, FlaskConical, Gavel, Grid2x2, Hand, Home, LayoutDashboard, Radio, Target, Trophy, Users, UserSearch } from "lucide-react";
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

export default function Navbar({ tab, setTab }) {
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
                {id === "live" && <span className="rail-live-dot" aria-hidden="true" />}
              </button>
            ))}
          </div>
        ))}
      </div>
    </nav>
  );
}
