import { useState } from "react";
import { ArrowLeft, ArrowRight, Crown, RotateCcw } from "lucide-react";
import { captainCandidates, isComplete } from "../lib/dreamDraft.js";
import { ROLE_LABEL } from "../lib/dreamFormat.js";
import { Avatar, Flag, Rating, tierOf } from "./DreamPrimitives.jsx";
import "./DreamDraft.css";

const UNIT = { ipl: "IPL matches", wpl: "WPL matches", t20i: "T20Is", odi: "ODIs", test: "Tests" };
const rated = (card, side) => (card.qualified[side] ? card.rating[side] : "-");

export default function DreamCaptain({ model, xi, draft, setDraft, played, onNext, onBack, onNew }) {
  const [picked, setPicked] = useState(null);
  const ranked = isComplete(draft) ? captainCandidates(model, xi) : [];
  // The suggested captain is pre-selected, so a newcomer can carry straight on; any other pick overrides it.
  const choice = ranked.find((entry) => entry.card.pid === (picked ?? draft.captain)) || ranked.find((entry) => entry.suggested) || null;
  const unit = UNIT[model.id];

  if (!ranked.length) {
    return (
      <div className="dr-empty dr-cp-gate" role="status">
        <Crown size={28} aria-hidden="true" />
        <h3>Draft your XI first</h3>
        <p>{xi.length} of 11 players drafted. The captain comes from your eleven.</p>
        <button type="button" className="btn" onClick={onBack}><ArrowLeft size={15} aria-hidden="true" />Back to the draft</button>
      </div>
    );
  }

  const most = ranked[0];
  const top = Math.max(1, most.matches);
  const confirm = () => {
    setDraft((d) => ({ ...d, captain: choice.card.pid }));
    onNext();
  };

  return (
    <section className="dr-panel dr-cp" aria-labelledby="dr-cp-title">
      <div className="dr-panel-head">
        <h3 id="dr-cp-title">{played ? "Your captain" : "Choose your captain"}</h3>
        <span className="dr-sub">{most.matches ? `${most.card.player.name} has led a side in ${most.matches} ${unit}, the most in your XI` : "Nobody in this XI has captained before: the best-rated player is suggested"}</span>
      </div>
      <fieldset className="dr-cp-fieldset" disabled={played}>
        <legend className="dr-vh">Captain</legend>
        <ul className="dr-cp-grid">
          {ranked.map(({ card, matches, suggested }, index) => {
            const { player } = card;
            const on = choice?.card.pid === card.pid;
            return (
              <li key={card.pid} style={{ "--i": index }}>
                <label className={`dr-cp-option${on ? " on" : ""}${played ? " locked" : ""}`} data-tier={tierOf(card.rating.ovr)}>
                  <input type="radio" name="captain" className="dr-vh" checked={on} onChange={() => setPicked(card.pid)} />
                  <span className="dr-cp-card">
                    {suggested && !played && <span className="dr-cp-sug">Suggested</span>}
                    {on && <Crown className="dr-cp-crown" size={18} aria-hidden="true" />}
                    <span className="dr-dd-photo"><Avatar player={player} size={60} eager /></span>
                    <span className="dr-cp-name">{player.name}</span>
                    <span className="dr-cp-role">{model.kind === "national" ? null : <Flag country={player.country} size={14} />}{ROLE_LABEL[player.role]} · {card.year}</span>
                    <span className="dr-cp-rating"><Rating value={card.rating.ovr} /><small>BAT {rated(card, "bat")} · BOWL {rated(card, "bowl")}</small></span>
                    <span className="dr-cp-led">
                      <b>{matches}</b>
                      <small>{matches ? `${unit} as captain` : "Never captained"}</small>
                      <span className="dr-cp-bar" aria-hidden="true"><span style={{ width: `${(matches / top) * 100}%` }} /></span>
                    </span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </fieldset>
      <div className="dr-dd-bar dr-cp-bar-row">
        <span>{choice ? <>Captain: <strong>{choice.card.player.name}</strong>, rated {choice.card.rating.ovr}, {choice.matches ? `${choice.matches} ${unit} as captain` : "no captaincy record"}</> : <span className="dr-muted">Pick your captain</span>}</span>
        <div className="dr-actions">
          {played ? (
            <button type="button" className="btn" onClick={onNew}><RotateCcw size={16} aria-hidden="true" />Draft a new team</button>
          ) : (
            <>
              <button type="button" className="text-button" onClick={onBack}><ArrowLeft size={14} aria-hidden="true" />Back to the draft</button>
              <button type="button" className="btn" disabled={!choice} onClick={confirm}>Play the season<ArrowRight size={16} aria-hidden="true" /></button>
            </>
          )}
        </div>
      </div>
      <p className="data-footnote">The captain is named on every scorecard and in the season story; results come from the players' ratings, not from who leads. Records are matches as captain from Wikipedia's captain lists{model.id === "wpl" ? " (counted from the captain's matches for her franchise in 2023-26)" : ""}, so they can include matches before this data begins.</p>
    </section>
  );
}
