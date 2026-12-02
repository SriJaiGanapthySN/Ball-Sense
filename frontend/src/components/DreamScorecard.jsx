import { useEffect, useRef, useState } from "react";
import { Star, X } from "lucide-react";
import { fmt, ordinal, oversOf, resultText } from "../lib/dreamFormat.js";
import { Badge } from "./DreamPrimitives.jsx";
import { TeamName } from "./DreamTable.jsx";

/** "182/6 (20)" for a limited-overs side; Tests list every innings of the side: "412 & 210/5d". */
export function sideScore(match, side, limited) {
  const parts = match.inns.filter((inn) => inn.side === side).map((inn) => (limited
    ? `${inn.runs}/${inn.wkts} (${oversOf(inn.balls)})`
    : `${inn.runs}${inn.wkts < 10 ? `/${inn.wkts}` : ""}${inn.end === "declared" ? "d" : ""}`));
  return parts.join(" & ") || "-";
}

/** Result line; a drawn or tied Test final also names the side that takes the title. */
export function outcome(match, teams) {
  const text = resultText(match, teams);
  return match.resolved != null && match.winner === null ? `${text}. ${teams[match.resolved].name} take the title as the higher-placed side` : text;
}

const nthInnings = (match, k) => match.cards.slice(0, k + 1).filter((card) => card.side === match.cards[k].side).length;

export function Innings({ model, match, card, teams, limited }) {
  const bowlSide = card.side === match.a ? match.b : match.a;
  const batting = teams[card.side];
  const bowling = teams[bowlSide];
  const isMom = (side, pid) => match.mom.team === side && match.mom.pid === pid;
  const star = <span role="img" aria-label="Player of the match" title="Player of the match" className="dr-gold"><Star size={12} aria-hidden="true" /></span>;
  const notes = [card.target != null && `Target ${card.target}`, card.end === "declared" && "Declared", card.end === "target" && "Target reached", card.end === "overs" && !limited && "Time ran out"].filter(Boolean);
  const rate = card.balls ? card.runs / (card.balls / 6) : null;

  return (
    <>
      <section className={`dr-se-block ${batting.user ? "mine" : ""}`} aria-label={`${batting.name} batting`}>
        <div className="dr-se-block-head">
          <TeamName model={model} team={batting} size={24} />
          <span className="dr-se-total"><strong>{card.runs}/{card.wkts}</strong> ({card.overs} ov)</span>
        </div>
        <div className="dr-scroll">
          <table className="dr-table dr-sticky dr-se-t">
            <thead>
              <tr>
                <th scope="col">Batter</th>
                {["R", "B", "4s", "6s", "SR"].map((label) => <th key={label} scope="col" className="num">{label}</th>)}
              </tr>
            </thead>
            <tbody>
              {card.batters.map((batter) => (
                <tr key={batter.idx} className={batter.out ? "" : "dr-se-notout"}>
                  <th scope="row">
                    <span className="dr-se-name"><strong>{batter.name}{isMom(card.side, batter.pid) && star}</strong><small>{batter.how}</small></span>
                  </th>
                  <td className={`num dr-se-strong ${batter.runs >= 100 ? "dr-gold" : ""}`}>{batter.runs}{!batter.out && "*"}</td>
                  <td className="num">{batter.balls}</td>
                  <td className="num">{batter.fours}</td>
                  <td className="num">{batter.sixes}</td>
                  <td className="num">{fmt(batter.sr, 1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <dl className="dr-se-lines">
          <div><dt>Extras</dt><dd>{card.extras.total} <span className="dr-muted">(wd {card.extras.wd}, nb {card.extras.nb}, lb {card.extras.lb})</span></dd></div>
          <div><dt>Total</dt><dd><strong>{card.runs}/{card.wkts}</strong> ({card.overs} ov){rate != null && <span className="dr-muted"> · RR {fmt(rate, 2)}</span>}</dd></div>
          {notes.length > 0 && <div><dt>Innings</dt><dd>{notes.join(" · ")}</dd></div>}
          {card.didNotBat.length > 0 && <div><dt>Did not bat</dt><dd>{card.didNotBat.map((player) => player.name).join(", ")}</dd></div>}
          {card.fow.length > 0 && <div><dt>Fall of wickets</dt><dd className="dr-muted">{card.fow.map((wicket) => `${wicket.w}-${wicket.runs} (${wicket.name}, ${wicket.overs} ov)`).join(", ")}</dd></div>}
        </dl>
      </section>

      <section className={`dr-se-block ${bowling.user ? "mine" : ""}`} aria-label={`${bowling.name} bowling`}>
        <div className="dr-se-block-head">
          <TeamName model={model} team={bowling} size={24} />
          <span className="dr-muted">bowling</span>
        </div>
        <div className="dr-scroll">
          <table className="dr-table dr-sticky dr-se-t">
            <thead>
              <tr>
                <th scope="col">Bowler</th>
                {[["O", "Overs"], ["M", "Maidens"], ["R", "Runs"], ["W", "Wickets"], ["Econ", "Economy"], ["0s", "Dot balls"], ["Wd", "Wides"], ["Nb", "No-balls"]].map(([label, title]) => <th key={label} scope="col" className="num" title={title}>{label}</th>)}
              </tr>
            </thead>
            <tbody>
              {card.bowlers.map((bowler) => (
                <tr key={bowler.idx}>
                  <th scope="row"><span className="dr-se-name"><strong>{bowler.name}{isMom(bowlSide, bowler.pid) && star}</strong></span></th>
                  <td className="num">{bowler.overs}</td>
                  <td className="num">{bowler.maidens}</td>
                  <td className="num">{bowler.runs}</td>
                  <td className={`num dr-se-strong ${bowler.wkts >= 3 ? "dr-gold" : ""}`}>{bowler.wkts}</td>
                  <td className="num">{fmt(bowler.econ, 2)}</td>
                  <td className="num">{bowler.dots}</td>
                  <td className="num">{bowler.wd}</td>
                  <td className="num">{bowler.nb}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

/** The scorecard itself: scoreboard, result, toss, player of the match and one card per innings. */
export function ScorecardBody({ model, match, teams }) {
  const [k, setK] = useState(0);
  const limited = model.data.overs != null;
  const scoreOf = (card) => (limited || card.wkts < 10 ? `${card.runs}/${card.wkts}` : String(card.runs));

  return (
    <>
      <div className="dr-se-board">
        {[match.a, match.b].map((side) => (
          <div key={side} className={`dr-se-board-row ${(match.resolved ?? match.winner) === side ? "won" : ""}`}>
            <TeamName model={model} team={teams[side]} size={26} />
            <strong>{sideScore(match, side, limited)}</strong>
          </div>
        ))}
      </div>
      <p className="dr-se-result">{outcome(match, teams)}</p>
      <p className="dr-se-facts">
        <span>{teams[match.toss.team].name} won the toss and chose to {match.toss.decision}.</span>
        <span><Star size={13} aria-hidden="true" /> Player of the match: <strong>{match.mom.name}</strong> ({teams[match.mom.team].name})</span>
      </p>
      {match.cards.length > 1 && (
        <div className="dr-pills dr-se-inns" role="group" aria-label="Innings">
          {match.cards.map((card, index) => (
            <button key={index} className="dr-pill" aria-pressed={index === k} onClick={() => setK(index)}>
              {teams[card.side].code}{limited ? "" : ` ${ordinal(nthInnings(match, index))} inns`} {scoreOf(card)}
            </button>
          ))}
        </div>
      )}
      <Innings model={model} match={match} card={match.cards[k]} teams={teams} limited={limited} />
    </>
  );
}

/** Modal scorecard for one simulated match. Open while `match` is set; Esc, the backdrop and the close button call onClose. */
export default function Scorecard({ model, match, teams, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    if (match && !dialog.open) dialog.showModal();
    else if (!match && dialog.open) dialog.close();
  }, [match]);

  return (
    <dialog ref={ref} className="dr-se-dialog" aria-labelledby="dr-se-card-title" onClose={onClose} onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
      {match && (
        <div className="dr-se-sheet">
          <div className="dr-se-topbar">
            <h2 id="dr-se-card-title">{match.round ? `Round ${match.round}` : match.stage} · Match {match.id}</h2>
            {match.followOn && <Badge tone="warn">Follow-on</Badge>}
            <button className="square-button" aria-label="Close scorecard" title="Close" onClick={() => ref.current.close()}><X size={18} /></button>
          </div>
          <ScorecardBody key={match.id} model={model} match={match} teams={teams} />
        </div>
      )}
    </dialog>
  );
}
