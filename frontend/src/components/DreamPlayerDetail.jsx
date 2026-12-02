import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Bar, CartesianGrid, ComposedChart, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Info } from "lucide-react";
import { Avatar, Flag, Meter, Rating, RoleBadge } from "./DreamPrimitives.jsx";
import { int, mainTeams } from "./DreamPlayerList.jsx";
import { cardLabel, fmt, oversOf, phaseLabel } from "../lib/dreamFormat.js";
import { phaseSplits } from "../lib/dreamModel.js";

const HAND = { R: "Right-hand bat", L: "Left-hand bat" };
const AXIS = "#a5afa8";
const TIP = { background: "#191d1b", border: "1px solid #343c37", borderRadius: 5, fontSize: 11 };
const COLORS = { OVR: "#71c9a0", BAT: "#89abd3", BOWL: "#d7b779" };

// [header, tooltip, value of one card]
const BAT = [
  ["M", "Matches", (c) => int(c.m)],
  ["Inns", "Innings batted", (c) => int(c.bat.inns)],
  ["NO", "Not outs", (c) => int(c.bat.no)],
  ["Runs", "Runs scored", (c) => int(c.bat.runs)],
  ["HS", "Highest score (* not out)", (c) => `${c.bat.hs}${c.bat.hsno ? "*" : ""}`],
  ["Avg", "Batting average", (c) => fmt(c.bat.avg, 2)],
  ["SR", "Strike rate", (c) => fmt(c.bat.sr, 1)],
  ["4s", "Fours", (c) => int(c.bat.fours)],
  ["6s", "Sixes", (c) => int(c.bat.sixes)],
  ["50s", "Scores of 50 to 99", (c) => int(c.bat.fifties)],
  ["100s", "Scores of 100 or more", (c) => int(c.bat.hundreds)],
  ["Ducks", "Dismissed for 0", (c) => int(c.bat.ducks)],
];
const BOWL = [
  ["M", "Matches", (c) => int(c.m)],
  ["Overs", "Overs bowled", (c) => c.bowl.overs],
  ["Mdns", "Maidens", (c) => int(c.bowl.maidens)],
  ["Runs", "Runs conceded", (c) => int(c.bowl.runs)],
  ["Wkts", "Wickets", (c) => int(c.bowl.wkts)],
  ["Avg", "Bowling average", (c) => fmt(c.bowl.avg, 2)],
  ["Econ", "Economy, runs per over", (c) => fmt(c.bowl.econ, 2)],
  ["SR", "Balls per wicket", (c) => fmt(c.bowl.sr, 1)],
  ["Best", "Best figures in an innings", (c) => c.bowl.best],
  ["3w", "Innings with 3 or more wickets", (c) => int(c.bowl.w3)],
  ["5w", "Innings with 5 or more wickets", (c) => int(c.bowl.w5)],
  ["Dots", "Dot balls", (c) => int(c.bowl.dots)],
  ["Wd", "Wides", (c) => int(c.bowl.wides)],
  ["Nb", "No-balls", (c) => int(c.bowl.noballs)],
];
const FIELD = [
  ["Ct", "Catches", (c) => int(c.field.ct)],
  ["St", "Stumpings", (c) => int(c.field.st)],
  ["RO", "Run-outs", (c) => int(c.field.ro)],
];
const TABLES = { bat: ["Batting", BAT], bowl: ["Bowling", BOWL], field: ["Fielding", FIELD] };

function StatTable({ label, columns, cards, selectedId, onPick, teamCode }) {
  return (
    <div className="dr-scroll">
      <table className="dr-table dr-sticky dr-pl-stats">
        <caption className="dr-pl-vh">{label} by season</caption>
        <thead>
          <tr><th scope="col">Season</th>{columns.map(([name, title]) => <th key={name} scope="col" className="num" title={title}>{name}</th>)}</tr>
        </thead>
        <tbody>
          {cards.map((card) => {
            const code = teamCode(card);
            return (
              <tr key={card.id} className={`dr-row-click${card.id === selectedId ? " dr-row-selected" : ""}${card.year === "career" ? " dr-pl-total" : ""}`} onClick={() => onPick(card.id)}>
                <td><button type="button" className="dr-pl-link" aria-current={card.id === selectedId ? "true" : undefined}>{cardLabel(card)}</button>{code && <span className="dr-muted dr-pl-team">{code}</span>}</td>
                {columns.map(([name, , value]) => <td key={name} className="num">{value(card)}</td>)}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function PhaseTable({ model, title, columns, rows }) {
  return (
    <div className="dr-scroll">
      <table className="dr-table">
        <caption className="dr-pl-cap">{title}</caption>
        <thead><tr><th scope="col">Phase</th>{columns.map((name) => <th key={name} scope="col" className="num">{name}</th>)}</tr></thead>
        <tbody>
          {rows.map((cells, phase) => <tr key={phase}><td>{phaseLabel(model, phase)}</td>{cells.map((value, i) => <td key={columns[i]} className="num">{value}</td>)}</tr>)}
        </tbody>
      </table>
    </div>
  );
}

function Phases({ model, card }) {
  const splits = useMemo(() => phaseSplits(card), [card]);
  const batted = splits.some((split) => split.batBalls > 0), bowled = splits.some((split) => split.bowlBalls > 0);
  if (!batted && !bowled) return <div className="dr-empty">No ball-by-ball data for this card.</div>;
  return (
    <div className="dr-stack">
      {batted && <PhaseTable model={model} title="Batting by phase" columns={["Balls", "Runs", "SR", "Outs"]} rows={splits.map((s) => [int(s.batBalls), int(s.batRuns), fmt(s.batSr, 1), int(s.batOuts)])} />}
      {bowled && <PhaseTable model={model} title="Bowling by phase" columns={["Overs", "Runs", "Wkts", "Econ"]} rows={splits.map((s) => [oversOf(s.bowlBalls), int(s.bowlRuns), int(s.bowlWkts), fmt(s.econ, 2)])} />}
      <p className="dr-sub">Rebuilt from ball-by-ball outcome counts, so totals can differ slightly from the season tables.</p>
    </div>
  );
}

function Charts({ cards }) {
  const data = cards.map((card) => ({
    year: String(card.year), OVR: card.rating.ovr, BAT: card.qualified.bat ? card.rating.bat : null, BOWL: card.qualified.bowl ? card.rating.bowl : null,
    Runs: card.bat?.runs ?? null, Wickets: card.bowl?.wkts ?? null,
  }));
  const lines = cards.length > 1 ? ["OVR", "BAT", "BOWL"].filter((key) => data.some((row) => row[key] != null)) : [];
  const runs = data.some((row) => row.Runs > 0), wickets = data.some((row) => row.Wickets > 0);
  if (!lines.length && !runs && !wickets) return <div className="dr-empty">Not enough seasons to chart.</div>;
  const axis = { stroke: AXIS, fontSize: 10, tickLine: false };
  return (
    <div className="dr-stack">
      {lines.length > 0 && (
        <figure className="dr-pl-chart">
          <figcaption>Rating by season</figcaption>
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={data} margin={{ top: 4, right: 12, left: -14, bottom: 0 }}>
              <CartesianGrid stroke="#343c37" vertical={false} strokeDasharray="3 5" />
              <XAxis dataKey="year" {...axis} />
              <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} {...axis} />
              <Tooltip contentStyle={TIP} />
              <Legend verticalAlign="top" wrapperStyle={{ fontSize: 10 }} />
              {lines.map((key) => <Line key={key} type="monotone" dataKey={key} stroke={COLORS[key]} strokeWidth={2} dot={{ r: 2.5 }} connectNulls isAnimationActive={false} />)}
            </LineChart>
          </ResponsiveContainer>
        </figure>
      )}
      {(runs || wickets) && (
        <figure className="dr-pl-chart">
          <figcaption>{runs && wickets ? "Runs and wickets by season" : runs ? "Runs by season" : "Wickets by season"}</figcaption>
          <ResponsiveContainer width="100%" height={220}>
            <ComposedChart data={data} margin={{ top: 4, right: 4, left: -14, bottom: 0 }}>
              <CartesianGrid stroke="#343c37" vertical={false} strokeDasharray="3 5" />
              <XAxis dataKey="year" {...axis} />
              {runs && <YAxis yAxisId="runs" {...axis} />}
              {wickets && <YAxis yAxisId="wickets" orientation={runs ? "right" : "left"} allowDecimals={false} {...axis} />}
              <Tooltip contentStyle={TIP} cursor={{ fill: "#ffffff10" }} />
              <Legend verticalAlign="top" wrapperStyle={{ fontSize: 10 }} />
              {runs && <Bar yAxisId="runs" dataKey="Runs" fill={COLORS.BAT} radius={[2, 2, 0, 0]} isAnimationActive={false} />}
              {wickets && <Line yAxisId="wickets" type="monotone" dataKey="Wickets" stroke={COLORS.BOWL} strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />}
            </ComposedChart>
          </ResponsiveContainer>
        </figure>
      )}
    </div>
  );
}

export default function PlayerDetail({ model, pid, cardId, onCardChange }) {
  const [tab, setTab] = useState("bat");
  const uid = useId();
  const picker = useRef(null);
  const seasons = useMemo(() => model.playerCards(pid), [model, pid]);
  useEffect(() => {
    const box = picker.current, active = box?.querySelector("[aria-pressed=true]");
    if (active) box.scrollTop += active.getBoundingClientRect().top - box.getBoundingClientRect().top - 4;
  }, [pid, cardId]);
  const player = model.players[pid];
  const career = model.careers.get(pid);
  if (!player || !career) return <div className="dr-empty">Pick a player to see ratings and stats.</div>;

  const picked = model.card(cardId);
  const card = picked?.pid === pid ? picked : career;
  const teamCode = (item) => {
    const key = item.year === "career" ? null : mainTeams(model, item.year)?.get(pid);
    return key ? model.teamCode(key) : null;
  };
  const first = seasons[0].year, last = seasons[seasons.length - 1].year;
  const phaseName = (phase) => phaseLabel(model, phase).replace(/ \(.*/, "");
  const groups = [
    ["Batting", [["power", "Power hitting"], ["consistency", "Consistency"], ["powerplay", phaseName(0)], ["death", phaseName(2)]]],
    ["Bowling", [["economy", "Economy"], ["wickets", "Wicket taking"]]],
  ].map(([title, items]) => [title, items.filter(([key]) => card.traits[key] != null)]).filter(([, items]) => items.length);
  const tabs = [career.bat && ["bat", "Batting"], career.bowl && ["bowl", "Bowling"], ["field", "Fielding"], ["phases", "Phases"], ["trend", "Trends"]].filter(Boolean);
  const active = tabs.some(([id]) => id === tab) ? tab : tabs[0][0];
  const onKeyDown = (event) => {
    const at = tabs.findIndex(([id]) => id === active);
    const next = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[event.key];
    if (next == null) return;
    event.preventDefault();
    const [id] = tabs[(next + tabs.length) % tabs.length];
    setTab(id);
    document.getElementById(`${uid}-${id}`)?.focus();
  };

  return (
    <div className="dr-stack dr-pl-detail-body">
      <header className="dr-pl-head">
        <Avatar player={player} size={64} />
        <div className="dr-pl-id">
          <h3>{player.full}</h3>
          <div className="dr-pl-meta">
            <RoleBadge role={player.role} />
            {player.country && <span className="dr-pl-country"><Flag country={player.country} size={16} />{player.country}</span>}
          </div>
          {(HAND[player.hand] || player.style) && <p className="dr-sub">{[HAND[player.hand], player.style].filter(Boolean).join(" · ")}</p>}
          <p className="dr-sub">{first === last ? first : `${first}-${last}`} · {seasons.length} {seasons.length === 1 ? "season" : "seasons"}</p>
        </div>
      </header>

      <div ref={picker} className="dr-pills dr-pl-picker" role="group" aria-label="Choose a card">
        {[career, ...seasons].map((item) => (
          <button key={item.id} type="button" className="dr-pill" aria-pressed={item.id === card.id} onClick={() => onCardChange(item.id)}>
            {cardLabel(item)}{teamCode(item) && <span className="dr-pl-pill-team">{teamCode(item)}</span>}<b>{item.rating.ovr}</b>
          </button>
        ))}
      </div>

      <dl className="dr-tiles dr-pl-tiles">
        <div className="dr-tile dr-pl-ovr"><dt>OVR</dt><dd><Rating value={card.rating.ovr} /><small>{card.year === "career" ? "career" : `${card.year} season`}</small></dd></div>
        {[
          ["BAT", card.qualified.bat ? card.rating.bat : "-", card.qualified.bat ? "batting" : "not rated"],
          ["BOWL", card.qualified.bowl ? card.rating.bowl : "-", card.qualified.bowl ? "bowling" : "not rated"],
          ["Matches", card.m, "played"],
        ].map(([label, value, hint]) => <div key={label} className="dr-tile"><dt>{label}</dt><dd>{value}<small>{hint}</small></dd></div>)}
      </dl>

      {card.limited && (
        <div className="hint-banner" role="note">
          <Info size={16} aria-hidden="true" />
          <span>Limited data: few balls faced or bowled, so these ratings lean on league averages. The stats below are exact.</span>
        </div>
      )}

      {groups.length > 0 && (
        <div className="dr-pl-traits">
          {groups.map(([title, items]) => (
            <div key={title} className="dr-pl-trait-group">
              <h4>{title}</h4>
              {items.map(([key, label]) => <Meter key={key} label={label} value={card.traits[key]} />)}
            </div>
          ))}
        </div>
      )}

      <div>
        <div className="dr-tabs" role="tablist" aria-label="Player stats" onKeyDown={onKeyDown}>
          {tabs.map(([id, label]) => (
            <button key={id} type="button" role="tab" id={`${uid}-${id}`} className="dr-tab" aria-selected={active === id} aria-controls={`${uid}-panel`} tabIndex={active === id ? 0 : -1} onClick={() => setTab(id)}>{label}</button>
          ))}
        </div>
        <div role="tabpanel" id={`${uid}-panel`} aria-labelledby={`${uid}-${active}`}>
          {TABLES[active] && (
            <StatTable
              label={TABLES[active][0]}
              columns={TABLES[active][1]}
              cards={[...seasons.filter((item) => item[active]), career]}
              selectedId={card.id}
              onPick={onCardChange}
              teamCode={teamCode}
            />
          )}
          {active === "phases" && <Phases model={model} card={card} />}
          {active === "trend" && <Charts cards={seasons} />}
        </div>
      </div>
    </div>
  );
}
