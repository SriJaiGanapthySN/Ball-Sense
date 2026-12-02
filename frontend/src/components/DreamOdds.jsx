import { useEffect, useRef, useState } from "react";
import { Loader2, Play } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { fmt, ordinal, pct } from "../lib/dreamFormat.js";
import { leagueFormat } from "../lib/dreamSeason.js";
import { QUALIFIERS, TeamName } from "./DreamTable.jsx";

const RUNS = [100, 300, 1000];
const TOOLTIP = { background: "#191d1b", border: "1px solid #343c37", borderRadius: 5, fontSize: 11 };

const digitsFor = (share) => (share < 0.095 ? 1 : 0);
const share = (value) => pct(value, digitsFor(value));
const chance = (value, [low, high]) => `${share(value)} (${fmt(low * 100, digitsFor(value))}-${fmt(high * 100, digitsFor(value))})`;

const COLUMNS = [
  ["Final", (team) => share(team.finalPct), "Reached the final"],
  ["Playoffs", (team) => chance(team.playoffPct, team.playoffCi), "Reached the playoffs"],
  ["Avg wins", (team) => fmt(team.avgWins, 1)],
  ["Avg pts", (team) => fmt(team.avgPoints, 1), "Average points"],
  ["Avg pos", (team) => fmt(team.avgPosition, 1), "Average league position"],
];

export function OddsResults({ model, data }) {
  const teams = data.teams.slice().sort((a, b) => b.titlePct - a.titlePct);
  const top = Math.max(teams[0].titlePct, 0.001);
  const me = teams.find((team) => team.user);
  const cut = QUALIFIERS[leagueFormat(model, teams.length).playoff];
  const finish = me?.finish.map((value, index) => ({ position: index + 1, share: value * 100 }));
  const likely = me ? me.finish.indexOf(Math.max(...me.finish)) + 1 : 0;

  return (
    <>
      <div className="dr-scroll">
        <table className="dr-table dr-sticky dr-se-t">
          <thead>
            <tr>
              <th scope="col">Team</th>
              <th scope="col" className="num" title="Won the title, with the 95% interval">Title</th>
              {COLUMNS.map(([label, , title]) => <th key={label} scope="col" className="num" title={title}>{label}</th>)}
            </tr>
          </thead>
          <tbody>
            {teams.map((team) => (
              <tr key={team.id} className={team.user ? "dr-row-user" : ""}>
                <th scope="row"><TeamName model={model} team={team} /></th>
                <td className="num dr-se-title-cell">
                  <span><strong>{share(team.titlePct)}</strong> <span className="dr-muted">({fmt(team.titleCi[0] * 100, digitsFor(team.titlePct))}-{fmt(team.titleCi[1] * 100, digitsFor(team.titlePct))})</span></span>
                  <span className="dr-se-bar" aria-hidden="true"><span style={{ width: `${(team.titlePct / top) * 100}%` }} /></span>
                </td>
                {COLUMNS.map(([label, value]) => <td key={label} className="num">{value(team)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {me && (
        <div className="dr-se-chart">
          <h4>Where your XI finishes the league phase</h4>
          <ResponsiveContainer width="100%" height={210}>
            <BarChart data={finish} margin={{ top: 8, right: 8, left: -14, bottom: 20 }}>
              <CartesianGrid stroke="#343c37" vertical={false} strokeDasharray="3 5" />
              <XAxis dataKey="position" stroke="#a5afa8" fontSize={10} label={{ value: "League position", position: "insideBottom", offset: -12, fill: "#a5afa8", fontSize: 11 }} />
              <YAxis stroke="#a5afa8" fontSize={10} unit="%" />
              <Tooltip cursor={{ fill: "#ffffff0d" }} contentStyle={TOOLTIP} labelFormatter={(position) => `${ordinal(position)} in the league`} formatter={(value) => [`${value.toFixed(1)}%`, "Share of seasons"]} />
              <Bar dataKey="share" radius={[3, 3, 0, 0]} isAnimationActive={false}>
                {finish.map((row) => <Cell key={row.position} fill={row.position <= cut ? "#71c9a0" : "#89abd3"} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
          <p className="dr-sub">Green bars are playoff places (top {cut}). Most likely finish: {ordinal(likely)}. Top {cut} in {share(me.playoffPct)} of seasons.</p>
        </div>
      )}
      <p className="dr-sub dr-se-caption">Odds from {data.runs} simulated seasons of this exact league (seed base "{data.seed}"). They describe the model, not the real world.</p>
    </>
  );
}

/** Title odds: replays the league many times and tallies titles, finals, playoffs and finishing places. `onBusy(true|false)` tells the screen when the worker is occupied. */
export default function Odds({ model, client, payload, disabled, onBusy }) {
  const key = JSON.stringify(payload);
  const [runs, setRuns] = useState(300);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const job = useRef(0);
  const busy = useRef(false);

  useEffect(() => () => { if (busy.current) client.cancel(); }, [client]);
  useEffect(() => { onBusy?.(running); }, [running, onBusy]);

  function start() {
    const id = ++job.current;
    busy.current = true;
    setRunning(true);
    setError(null);
    setProgress(0);
    client.request("odds", { ...payload, seed: payload.seed ? `odds:${payload.seed}` : "odds", runs }, (value) => { if (id === job.current) setProgress(value); })
      .then((data) => { if (id === job.current) setResult({ key, data }); })
      .catch((failure) => { if (id === job.current && failure.message !== "cancelled") setError(failure.message); })
      .finally(() => { if (id === job.current) { busy.current = false; setRunning(false); } });
  }

  function cancel() {
    job.current += 1;
    busy.current = false;
    setRunning(false);
    client.cancel();
  }

  const current = result?.key === key ? result.data : null;
  return (
    <section className="dr-panel dr-se-odds" aria-labelledby="dr-se-odds-title">
      <div className="dr-panel-head">
        <h3 id="dr-se-odds-title">Title odds</h3>
        <span className="dr-sub">Replay the season many times. Simulation, not a forecast.</span>
      </div>
      <div className="dr-fields">
        <label className="dr-field">Seasons
          <select value={runs} onChange={(event) => setRuns(Number(event.target.value))} disabled={running}>
            {RUNS.map((count) => <option key={count} value={count}>{count}</option>)}
          </select>
        </label>
        <button className="btn" onClick={start} disabled={disabled || running}>
          {running ? <><Loader2 size={15} className="spin" aria-hidden="true" />Running</> : <><Play size={14} aria-hidden="true" />Run {runs} seasons</>}
        </button>
        {running && <button className="btn btn-secondary" onClick={cancel}>Cancel</button>}
      </div>
      {running && (
        <div className="dr-se-odds-progress">
          <div className="dr-progress" role="progressbar" aria-label="Seasons simulated" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}><span style={{ width: `${progress * 100}%` }} /></div>
          <span className="dr-sub" aria-live="polite">{Math.round(progress * runs)} of {runs} seasons</span>
        </div>
      )}
      {error && <div className="error-banner dr-se-gap" role="alert">{error}<button className="text-button" onClick={start}>Try again</button></div>}
      {result && !current && !running && <p className="hint-banner dr-se-gap">Setup changed. Run the odds again for this XI and league.</p>}
      {!result && !running && !error && <p className="dr-muted dr-se-gap">Plays this exact league again and again with different seeds, then counts titles, finals and playoff places. Longer runs are steadier but take longer, and you can cancel at any time.</p>}
      {current && <OddsResults model={model} data={current} />}
    </section>
  );
}
