import { ordinal } from "../lib/dreamFormat.js";
import { matchState } from "../lib/liveMatches.js";
import { jerseyColor, readableTextColor } from "./jerseyColors.js";
import "./MatchBoard.css";

export const STATE_LABELS = { live: "Live", upcoming: "Upcoming", finished: "Result", unknown: "Status pending" };

const scoreText = (entry) => `${entry.r ?? 0}${entry.w != null && entry.w < 10 ? `/${entry.w}` : ""}`;

/**
 * Team-coloured score header. `chance` is the live win chance of the batting side ({ team, percent }); `preMatch` maps
 * team name to the pre-match win probability. The split follows the live chance, else the pre-match call.
 */
export function MatchHero({ match, chance, preMatch }) {
  const info = match.team_info?.length === 2 ? match.team_info : (match.teams || []).map((name) => ({ name }));
  if (info.length !== 2) return null;
  const roles = info.some((team) => team.home) ? (match.international ? ["Hosts", "Tourists"] : ["Home", "Away"]) : null;
  const upcoming = matchState(match) === "upcoming";
  const sides = info.map((team) => {
    const color = team.color || jerseyColor(team.name) || "#2f4237";
    const innings = (match.score || []).filter((entry) => entry.inning?.startsWith(`${team.name} Inning `));
    const pre = preMatch?.[team.name] != null ? Math.round(preMatch[team.name] * 100) : null;
    return {
      ...team, color, ink: readableTextColor(color), innings, pre,
      live: chance ? (chance.team === team.name ? chance.percent : 100 - chance.percent) : null,
      // Before the first ball the pre-match call is the headline number.
      headline: upcoming && pre != null && !innings.length,
    };
  });
  const lead = sides[0].live ?? sides[0].pre ?? 50;
  // Both sides get the same rows, so the scores line up.
  const calls = sides.some((side) => side.winner || side.live != null);
  const pres = sides.some((side) => side.pre != null && !side.headline);
  return (
    <section className="lm-hero" style={{ "--split": `${Math.min(66, Math.max(34, lead))}%` }} aria-label="Score summary">
      {sides.map((side) => {
        const latest = side.innings.at(-1);
        const earlier = side.innings.slice(0, -1);
        return (
          <div key={side.name} className="lm-side" style={{ background: side.color, color: side.ink }}>
            <span className="lm-team">{side.name}</span>
            {roles && <span className="lm-role">{side.home ? roles[0] : roles[1]}</span>}
            <strong className="lm-score">
              {earlier.length > 0 && <small>{earlier.map(scoreText).join(" & ")} &amp;</small>}
              {latest ? scoreText(latest) : side.headline ? `${side.pre}%` : "-"}
            </strong>
            <span className="lm-overs">{latest?.o != null ? `${latest.o} overs` : latest ? "" : side.headline ? "to win" : "Yet to bat"}</span>
            {calls && <span className="lm-call">{side.winner ? "Won" : side.live != null && <><b>{side.live}%</b> to win</>}</span>}
            {pres && <span className="lm-pre">{side.pre != null && !side.headline && `Pre-match call ${side.pre}%`}</span>}
          </div>
        );
      })}
      <span className="lm-v" aria-hidden="true">v</span>
    </section>
  );
}

function split(text, pattern) {
  return pattern.exec(text || "")?.slice(1) ?? [text];
}

function InningsCard({ innings, live }) {
  const [extras, extrasDetail] = split(innings.extras, /^(\d+)(?: \((.+)\))?$/);
  const [total, overs] = split(innings.total, /^(\S+)(?: \((.+) ov\))?$/);
  const totalDetail = [overs && `${overs} overs`, innings.run_rate && `RR ${innings.run_rate.toFixed(2)}`].filter(Boolean).join(", ");
  return (
    <div className="lm-innings">
      {innings.target && <p className="lm-line"><b>Target</b> {innings.target}</p>}
      {innings.batting.length > 0 && (
        <div className="lm-table-wrap">
          <table className="lm-table">
            <caption>{innings.batting_team ? `${innings.batting_team} batting` : "Batting"}</caption>
            <thead><tr><th scope="col">Batter</th><th scope="col">R</th><th scope="col">B</th><th scope="col">4s</th><th scope="col">6s</th><th scope="col">SR</th></tr></thead>
            <tbody>
              {innings.batting.map((row) => (
                <tr key={row.player} className={row.dismissal === "not out" ? "not-out" : ""}>
                  <th scope="row"><strong>{row.player}</strong><small>{row.dismissal}</small></th>
                  <td className="lm-runs">{row.runs ?? "-"}</td><td>{row.balls ?? "-"}</td><td>{row.fours ?? "-"}</td><td>{row.sixes ?? "-"}</td>
                  <td>{row.strike_rate != null ? row.strike_rate.toFixed(2) : row.balls ? ((row.runs / row.balls) * 100).toFixed(2) : "-"}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              {innings.extras && <tr><th scope="row">Extras {extrasDetail && <small>({extrasDetail})</small>}</th><td className="lm-runs">{extras}</td><td colSpan={4} /></tr>}
              {innings.total && <tr className="lm-total"><th scope="row">Total {totalDetail && <small>({totalDetail})</small>}</th><td className="lm-runs">{total}</td><td colSpan={4} /></tr>}
            </tfoot>
          </table>
        </div>
      )}
      {innings.did_not_bat?.length > 0 && <p className="lm-line"><b>{live ? "Yet to bat" : "Did not bat"}</b> {innings.did_not_bat.join(", ")}</p>}
      {innings.fall_of_wickets?.length > 0 && (
        <p className="lm-line"><b>Fall of wickets</b> {innings.fall_of_wickets.map((fow, index) => (
          <span key={fow.wicket ?? index}>{index > 0 && ", "}<em>{fow.wicket}-{fow.runs}</em>{fow.player && ` (${fow.player}${fow.over != null ? `, ${fow.over} ov` : ""})`}</span>
        ))}</p>
      )}
      {innings.bowling.length > 0 && (
        <div className="lm-table-wrap">
          <table className="lm-table">
            <caption>{innings.bowling_team ? `${innings.bowling_team} bowling` : "Bowling"}</caption>
            <thead><tr><th scope="col">Bowler</th><th scope="col">O</th><th scope="col">M</th><th scope="col">R</th><th scope="col">W</th><th scope="col">Econ</th><th scope="col">0s</th></tr></thead>
            <tbody>
              {innings.bowling.map((row) => (
                <tr key={row.player}>
                  <th scope="row"><strong>{row.player}</strong>{row.extras && <small>{row.extras}</small>}</th>
                  <td>{row.overs ?? "-"}</td><td>{row.maidens ?? "-"}</td><td>{row.runs ?? "-"}</td><td className="lm-runs">{row.wickets ?? "-"}</td><td>{row.economy != null ? row.economy.toFixed(2) : "-"}</td><td>{row.dots ?? "-"}</td>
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
    </div>
  );
}

/** The scorecard board: state, one innings at a time (the latest unless one is picked). */
export function ScoreBoard({ match, scorecard, selected, onSelect }) {
  const state = matchState(match);
  const counts = {};
  const tabs = scorecard.map((innings) => {
    const team = innings.batting_team || "Innings";
    counts[team] = (counts[team] || 0) + 1;
    return { id: String(innings.innings), label: `${team} ${ordinal(counts[team])} innings`, total: innings.total?.split(" (")[0] };
  });
  const current = scorecard.find((innings) => String(innings.innings) === selected) ?? scorecard.at(-1);
  return (
    <section className="lm-board" aria-label="Scorecard">
      <div className="lm-board-head">
        <h3>Scorecard</h3>
        <span className={`lm-state ${state}`}>{state === "live" && <span className="pulse-dot" />}{STATE_LABELS[state]}</span>
      </div>
      {tabs.length > 1 && (
        <div className="lm-pills" role="tablist" aria-label="Innings">
          {tabs.map((tab) => (
            <button key={tab.id} type="button" role="tab" aria-selected={tab.id === String(current.innings)} onClick={() => onSelect(tab.id)}>
              {tab.label} {tab.total && <b>{tab.total}</b>}
            </button>
          ))}
        </div>
      )}
      {current ? <InningsCard innings={current} live={state === "live" && current === scorecard.at(-1)} />
        : <p className="muted">{state === "upcoming" ? "The scorecard appears once the match starts." : "No scorecard published for this match yet."}</p>}
    </section>
  );
}
