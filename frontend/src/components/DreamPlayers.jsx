import { useRef, useState } from "react";
import PlayerList from "./DreamPlayerList.jsx";
import PlayerDetail from "./DreamPlayerDetail.jsx";

const STACKED = "(max-width: 1100px)";
const topCareer = (model) => [...model.careers.values()].filter((card) => !card.limited).sort((a, b) => b.rating.ovr - a.rating.ovr || b.value - a.value)[0];

export default function Players({ model }) {
  const [selectedId, setSelectedId] = useState(() => topCareer(model)?.id ?? null);
  const detail = useRef(null);
  const selected = selectedId ? model.card(selectedId) : null;

  const select = (card) => {
    setSelectedId(card.id);
    if (window.matchMedia(STACKED).matches) {
      detail.current?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    }
  };

  return (
    <div className="dr-stack dr-pl-root">
      <p className="dr-pl-intro">
        Ratings run from 1 to 99 and are percentiles computed from ball-by-ball data: 50 is typical, 90 and above is elite. Pick a row for the full stats. These are the same ratings you will see on the draft cards.
      </p>
      <div className="dr-pl-layout">
        <section className="dr-panel" aria-label="All players">
          <PlayerList model={model} onSelect={select} selectedId={selectedId} />
        </section>
        <aside className="dr-panel dr-pl-detail" ref={detail} aria-label="Player detail">
          <PlayerDetail model={model} pid={selected?.pid} cardId={selectedId} onCardChange={setSelectedId} />
        </aside>
      </div>
    </div>
  );
}
