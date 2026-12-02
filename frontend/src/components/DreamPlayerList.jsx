import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Badge, Flag, Person, Rating, RoleBadge, TeamChip } from "./DreamPrimitives.jsx";
import { fmt } from "../lib/dreamFormat.js";
import { isOverseas, rulesFor } from "../lib/dreamRules.js";

const PAGE = 40;
const ROLES = ["ALL", "BAT", "BOWL", "AR", "WK"];
const FULL = ["name", "team", "ovr", "bat", "bowl", "m", "runs", "avg", "sr", "wkts", "econ"];

export const int = (value) => (value == null ? "-" : value.toLocaleString("en-US"));
const plain = (text) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const mains = new WeakMap();
/** Player id -> team key where he appeared most that season (roster usage). Cached per model and year. */
export function mainTeams(model, year) {
  if (!mains.has(model)) mains.set(model, new Map());
  const byYear = mains.get(model);
  if (!byYear.has(year)) {
    const best = new Map();
    for (const team of model.season(year)?.teams || []) {
      for (const { pid, apps } of model.roster(team, year)) if (apps > (best.get(pid)?.[1] ?? 0)) best.set(pid, [team, apps]);
    }
    byYear.set(year, new Map([...best].map(([pid, [team]]) => [pid, team])));
  }
  return byYear.get(year);
}

const rated = (id, label, side) => ({
  id, label, num: true, first: -1, title: `${label} rating (1-99). A dash means too few balls to rate.`,
  get: (card) => (card.qualified[side] ? card.rating[side] : null),
  cell: (card) => (card.qualified[side] ? <Rating value={card.rating[side]} /> : <span className="dr-muted">-</span>),
});
const stat = (id, label, title, get, digits = 0, first = -1) => ({
  id, label, title, get, first, num: true, cell: (card) => (digits ? fmt(get(card), digits) : int(get(card))),
});

function playerCell(card, { rules, onSelect, selectedId }) {
  const { player } = card;
  const sub = (
    <span className="dr-pl-sub">
      <RoleBadge role={player.role} />
      <span className="dr-pl-country"><Flag country={player.country} size={14} /><span className="dr-pl-cname">{player.country}</span></span>
      {card.limited && <Badge tone="warn" title="Few balls faced or bowled: ratings lean on league averages">Limited</Badge>}
      {isOverseas(card, rules) && <Badge tone="info" title="Counts as an overseas player">Overseas</Badge>}
    </span>
  );
  const person = <Person player={player} size={32} sub={sub} />;
  return onSelect ? <button type="button" className="dr-pl-name" aria-current={selectedId === card.id ? "true" : undefined}>{person}</button> : person;
}

function teamCell(card, { model, teams, year }) {
  const key = teams?.get(card.pid);
  return key ? <TeamChip model={model} teamKey={key} name={model.teamName(key, year)} size={22} /> : <span className="dr-muted">-</span>;
}

const COLUMNS = Object.fromEntries([
  { id: "name", label: "Player", get: (card) => card.player.name, first: 1, cell: playerCell },
  { id: "team", label: "Team", cell: teamCell },
  { id: "ovr", label: "OVR", title: "Overall rating (1-99)", get: (card) => card.rating.ovr, num: true, first: -1, cell: (card) => <Rating value={card.rating.ovr} /> },
  rated("bat", "BAT", "bat"),
  rated("bowl", "BOWL", "bowl"),
  stat("m", "M", "Matches", (card) => card.m),
  stat("runs", "Runs", "Runs scored", (card) => card.bat?.runs),
  stat("avg", "Avg", "Batting average", (card) => card.bat?.avg, 2),
  stat("sr", "SR", "Batting strike rate", (card) => card.bat?.sr, 1),
  stat("wkts", "Wkts", "Wickets taken", (card) => card.bowl?.wkts),
  stat("econ", "Econ", "Bowling economy, runs per over (lower is better)", (card) => card.bowl?.econ, 2, 1),
].map((column) => [column.id, column]));

export default function PlayerList({ model, onSelect, selectedId }) {
  const rules = useMemo(() => rulesFor(model), [model]);
  const [view, setView] = useState(() => ({ scope: "career", team: "", role: "ALL", country: "", query: "", hideLimited: true, sort: "ovr", dir: -1, shown: PAGE }));
  const { scope, team, role, country, query, hideLimited, sort, dir, shown } = view;
  const update = (patch) => setView((previous) => ({ ...previous, shown: PAGE, ...patch }));
  const set = (name) => (event) => update({ [name]: event.target.value });
  const year = scope === "career" ? null : Number(scope);
  const teams = year == null ? [] : model.season(year).teams;

  const pool = useMemo(() => (year == null ? [...model.careers.values()] : model.seasonCards(year)), [model, year]);
  const names = useMemo(() => new Map(Object.values(model.players).map((player) => [player.id, plain(`${player.name} ${player.full}`)])), [model]);
  const countries = useMemo(() => [...new Set(pool.map((card) => card.player.country))].filter(Boolean).sort(), [pool]);
  const squad = useMemo(() => (year != null && team ? new Set(model.roster(team, year).map((entry) => entry.pid)) : null), [model, year, team]);
  const activeCountry = countries.includes(country) ? country : "";

  const rows = useMemo(() => {
    const words = plain(query).split(/\s+/).filter(Boolean);
    const column = COLUMNS[sort];
    return pool
      .filter((card) => (!hideLimited || !card.limited) && (role === "ALL" || card.player.role === role) && (!activeCountry || card.player.country === activeCountry)
        && (!squad || squad.has(card.pid)) && words.every((word) => names.get(card.pid).includes(word)))
      .sort((a, b) => {
        const x = column.get(a), y = column.get(b);
        if (x == null || y == null) return x == null && y == null ? b.rating.ovr - a.rating.ovr : x == null ? 1 : -1;
        return (typeof x === "string" ? x.localeCompare(y) : x - y) * dir || b.rating.ovr - a.rating.ovr;
      });
  }, [pool, names, squad, role, activeCountry, query, hideLimited, sort, dir]);

  const columns = FULL.filter((id) => id !== "team" || year != null).map((id) => COLUMNS[id]);
  const context = { model, rules, onSelect, selectedId, year, teams: year == null ? null : mainTeams(model, year) };
  const toggleSort = (column) => update(sort === column.id ? { dir: -dir } : { sort: column.id, dir: column.first });

  return (
    <div className="dr-pl-list">
      <div className="dr-fields dr-pl-filters" role="group" aria-label="Filters">
        <label className="dr-field dr-pl-search">Search<input type="search" value={query} placeholder="Player name" autoComplete="off" onChange={set("query")} /></label>
        <label className="dr-field">Season
          <select value={scope} onChange={(event) => update({ scope: event.target.value, team: "" })}>
            <option value="career">Career</option>
            {[...model.years].reverse().map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
        {year != null && (
          <label className="dr-field">Team
            <select value={team} onChange={set("team")}>
              <option value="">All teams</option>
              {teams.map((key) => <option key={key} value={key}>{model.teamName(key, year)}</option>)}
            </select>
          </label>
        )}
        <label className="dr-field">Country
          <select value={activeCountry} onChange={set("country")}>
            <option value="">All countries</option>
            {countries.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
      </div>
      <div className="dr-pl-toolbar">
        <div className="dr-pills" role="group" aria-label="Role">
          {ROLES.map((value) => <button key={value} type="button" className="dr-pill" aria-pressed={role === value} onClick={() => update({ role: value })}>{value === "ALL" ? "All" : value}</button>)}
        </div>
        <label className="dr-pl-check"><input type="checkbox" checked={hideLimited} onChange={(event) => update({ hideLimited: event.target.checked })} />Hide limited-data players</label>
        <span className="dr-sub dr-pl-count" role="status">{rows.length} {rows.length === 1 ? "player" : "players"}</span>
      </div>
      {rows.length ? (
        <div className="dr-scroll">
          <table className="dr-table dr-sticky">
            <thead>
              <tr>
                {columns.map((column) => {
                  const active = sort === column.id;
                  return (
                    <th key={column.id} scope="col" className={`${column.num ? "num " : ""}dr-pl-col-${column.id}`} title={column.title} aria-sort={column.get ? (active ? (dir > 0 ? "ascending" : "descending") : "none") : undefined}>
                      {column.get
                        ? <button type="button" className="dr-sort" aria-pressed={active} onClick={() => toggleSort(column)}>{column.label}{active && (dir > 0 ? <ArrowUp size={11} aria-hidden="true" /> : <ArrowDown size={11} aria-hidden="true" />)}</button>
                        : column.label}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, shown).map((card) => (
                <tr key={card.id} className={[onSelect && "dr-row-click", selectedId === card.id && "dr-row-selected"].filter(Boolean).join(" ")} onClick={onSelect && (() => onSelect(card))}>
                  {columns.map((column) => <td key={column.id} className={`${column.num ? "num " : ""}dr-pl-col-${column.id}`}>{column.cell(card, context)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length > shown && (
            <div className="dr-pl-foot">
              <span className="dr-sub">Showing {shown} of {rows.length}</span>
              <button type="button" className="dr-pl-more" onClick={() => setView((previous) => ({ ...previous, shown: previous.shown + PAGE }))}>Show more</button>
            </div>
          )}
        </div>
      ) : (
        <div className="dr-empty">
          <span>No players match these filters.</span>
          <button type="button" className="text-button" onClick={() => update({ role: "ALL", country: "", query: "", team: "", hideLimited: false })}>Show everyone</button>
        </div>
      )}
    </div>
  );
}
