import { useEffect, useState } from "react";
import { getMatchPreview } from "../api.js";
import "./MatchPreview.css";

const pct = (value) => `${Math.round(value * 100)}%`;
const signed = (value, digits = 1) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(digits)}`;
const tone = (value) => (value > 0.05 ? "up" : value < -0.05 ? "down" : "");
const initials = (name) => name.split(" ").map((part) => part[0]).slice(0, 2).join("");

function WinBar({ names, win, compact = false }) {
  return (
    <div className="mp-winbar" role="img" aria-label={names.map((name) => `${name} ${pct(win[name])}`).join(", ")}>
      {names.map((name, index) => (
        <span key={name} className={`mp-side-${index}`} style={{ flexGrow: win[name] }}>
          <strong>{pct(win[name])}</strong>{!compact && ` ${name}`}
        </span>
      ))}
    </div>
  );
}

function Photo({ name, src }) {
  const [failed, setFailed] = useState(false);
  return src && !failed
    ? <img className="mp-photo" src={src} alt="" loading="lazy" onError={() => setFailed(true)} />
    : <span className="mp-photo mp-initials" aria-hidden="true">{initials(name)}</span>;
}

function Sides({ teams }) {
  const rows = [
    ["T20s between the XI", (team) => team.t20s.toLocaleString()],
    ["Top-7 batting average", (team) => team.top7_average ?? "–"],
    ["Top-7 strike rate", (team) => team.top7_strike_rate ?? "–"],
    ["Batting vs average", (team) => `${signed(team.batting_runs)} runs`],
    ["Bowling vs average", (team) => `${signed(team.bowling_runs)} runs`],
    ["Team strength", (team) => `${signed(team.strength)} runs`],
  ];
  return (
    <section className="mp-card">
      <h3>The sides</h3>
      <table className="mp-table">
        <thead><tr><th scope="col">Measure</th>{teams.map((team, index) => <th key={team.name} scope="col" className={`num mp-side-text-${index}`}>{team.name}</th>)}</tr></thead>
        <tbody>{rows.map(([label, value]) => <tr key={label}><th scope="row">{label}</th>{teams.map((team) => <td key={team.name} className="num">{value(team)}</td>)}</tr>)}</tbody>
      </table>
    </section>
  );
}

function Phases({ teams }) {
  return (
    <section className="mp-card">
      <h3>Phase by phase</h3>
      <p className="mp-note">Runs an over above par when each side bats against the other's attack.</p>
      <div className="mp-phase-grid">
        {teams.map((team, index) => (
          <div key={team.name} className="mp-phase-team">
            <h4><span>When <span className={`mp-side-text-${index}`}>{team.name}</span> bat</span> <strong className={tone(team.per_over)}>{signed(team.per_over, 2)} an over</strong></h4>
            <ol className="mp-phases">
              {team.phases.map((phase) => (
                <li key={phase.name}>
                  <span>{phase.name}<small>{phase.overs}</small></span>
                  <span className="mp-meter" aria-hidden="true"><span className={tone(phase.edge)} style={{ width: `${Math.min(50, Math.abs(phase.edge) * 40)}%`, [phase.edge < 0 ? "right" : "left"]: "50%" }} /></span>
                  <strong className={tone(phase.edge)}>{signed(phase.edge, 2)}</strong>
                </li>
              ))}
            </ol>
          </div>
        ))}
      </div>
    </section>
  );
}

function Scenarios({ preview, names }) {
  return (
    <section className="mp-scenarios">
      {preview.scenarios.map((scenario) => (
        <article key={scenario.bat_first} className="mp-card">
          <h3>{scenario.bat_first} bat first</h3>
          <dl className="mp-facts">
            <div><dt>First innings</dt><dd>{scenario.first_innings}</dd></div>
            <div><dt>If {scenario.favourite} win</dt><dd>{scenario.margin}</dd></div>
          </dl>
          <WinBar names={names} win={scenario.win} compact />
        </article>
      ))}
    </section>
  );
}

function SafeTotals({ safe }) {
  return (
    <section className="mp-card">
      <h3>What total is safe?</h3>
      <p className="mp-note">{safe.competition} first innings since 2023 and how often they were defended.</p>
      <table className="mp-table mp-safe">
        <thead><tr><th scope="col">First innings</th><th scope="col">Defended</th><th scope="col" className="num">Matches</th></tr></thead>
        <tbody>
          {safe.rows.map((row) => {
            const share = row.total ? row.defended / row.total : null;
            return (
              <tr key={row.range}>
                <th scope="row">{row.range}</th>
                <td>{share == null ? "–" : <span className="mp-bar"><span style={{ width: pct(share) }} /><strong>{pct(share)}</strong></span>}</td>
                <td className="num">{row.defended} of {row.total}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

function Case({ item, index }) {
  return (
    <section className="mp-card">
      <h3>The case for <span className={`mp-side-text-${index}`}>{item.team}</span></h3>
      <ul className="mp-bullets">{item.bullets.map((bullet) => <li key={bullet}>{bullet}</li>)}</ul>
      <div className="mp-standouts">
        {item.standouts.map((pick) => (
          <article key={pick.label} className={`mp-standout ${pick.label.includes("weakness") ? "weak" : ""}`}>
            <Photo name={pick.name} src={pick.photo} />
            <div>
              <small>{pick.label}</small>
              <h4>{pick.name}</h4>
              <p>{pick.line}</p>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

export default function MatchPreview({ match }) {
  const [state, setState] = useState({});

  useEffect(() => {
    const controller = new AbortController();
    setState({});
    getMatchPreview(match.league_id, match.id, controller.signal)
      .then((preview) => setState({ preview }))
      .catch((error) => { if (!controller.signal.aborted) setState({ error: error.message }); });
    return () => controller.abort();
  }, [match.league_id, match.id]);

  if (state.error) return <p className="muted">{state.error}</p>;
  if (!state.preview) return <div className="skeleton-block" role="status" aria-label="Loading preview" />;
  const { preview } = state;
  const names = preview.teams.map((team) => team.name);
  const confirmed = preview.teams.every((team) => team.xi_confirmed);
  const { validation } = preview.model;

  return (
    <div className="mp">
      <section className="mp-card mp-hero">
        <span className="mp-pill">{confirmed ? "Confirmed XIs" : "Likely XIs from the squads"}</span>
        <h3>{preview.headline}</h3>
        <WinBar names={names} win={preview.win} />
        <p>{preview.summary}</p>
      </section>
      <Sides teams={preview.teams} />
      <Phases teams={preview.teams} />
      <Scenarios preview={preview} names={names} />
      <SafeTotals safe={preview.safe} />
      {preview.cases.map((item, index) => <Case key={item.team} item={item} index={index} />)}
      <details className="mp-card mp-xis">
        <summary>{confirmed ? "Playing XIs" : "Likely XIs"}</summary>
        <div className="mp-phase-grid">
          {preview.teams.map((team, index) => (
            <ol key={team.name}>
              <li className={`mp-side-text-${index}`}><strong>{team.name}</strong></li>
              {team.xi.map((player) => <li key={player.id ?? player.name}>{player.name}{player.captain && " (c)"}{player.keeper && " (wk)"}{!player.known && <small> · no T20 data</small>}</li>)}
            </ol>
          ))}
        </div>
      </details>
      <p className="data-footnote">
        Ratings from Cricsheet T20s since {preview.model.since.slice(0, 4)} (to {preview.model.updated}), measured against each competition's average.
        Tested on {validation.matches.toLocaleString()} matches from {validation.from.slice(0, 4)} the ratings never saw, it picked {pct(validation.accuracy)} of winners.
        {!confirmed && " Until the toss, the XIs are a guess from who has played most for each side."}
      </p>
    </div>
  );
}
