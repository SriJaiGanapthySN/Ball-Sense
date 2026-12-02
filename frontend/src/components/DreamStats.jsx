import { useMemo, useState } from "react";
import { Trophy } from "lucide-react";
import { Flag, Person, Rating, RoleBadge, TeamChip } from "./DreamPrimitives.jsx";
import { int, mainTeams } from "./DreamPlayerList.jsx";
import { fmt, oversOf, pct, phaseLabel, signed } from "../lib/dreamFormat.js";

// Minimum sample before a rate stat is ranked, as [season, career] per format. The bar is relaxed (never below a quarter)
// when fewer than 20 players reach it, so short competitions and thin seasons still get a list.
const MIN = {
  bat: { T20: [100, 500], ODI: [150, 1000], Test: [300, 2000] },
  bowl: { T20: [60, 600], ODI: [180, 1200], Test: [480, 2400] },
  inns: { T20: [5, 20], ODI: [5, 20], Test: [5, 20] },
  m: { T20: [5, 30], ODI: [5, 40], Test: [5, 30] },
};
// step: bars move in whole overs for balls
const NEEDS = {
  bat: { step: 6, of: (card) => card.bat?.balls ?? 0, text: (n) => `${int(n)} balls faced` },
  bowl: { step: 6, of: (card) => card.bowl?.balls ?? 0, text: (n) => `${oversOf(n)} overs bowled` },
  inns: { step: 1, of: (card) => card.bat?.inns ?? 0, text: (n) => `${n} innings` },
  m: { step: 1, of: (card) => card.m, text: (n) => `${n} matches` },
};

// get: ranking value (null leaves a card out); show: display; low: smaller is better; min: key of NEEDS
const STATS = {
  runs: { title: "Most runs", get: (c) => c.bat?.runs },
  wickets: { title: "Most wickets", get: (c) => c.bowl?.wkts },
  highScore: { title: "Highest score", get: (c) => (c.bat ? c.bat.hs + (c.bat.hsno ? 0.5 : 0) : null), show: (c) => `${c.bat.hs}${c.bat.hsno ? "*" : ""}` },
  average: { title: "Best batting average", get: (c) => c.bat?.avg, show: (c, v) => fmt(v, 2), min: "inns" },
  strikeRate: { title: "Best strike rate", get: (c) => c.bat?.sr, show: (c, v) => fmt(v, 1), min: "bat" },
  economy: { title: "Best economy", get: (c) => c.bowl?.econ, show: (c, v) => fmt(v, 2), min: "bowl", low: true },
  bowlAverage: { title: "Best bowling average", get: (c) => c.bowl?.avg, show: (c, v) => fmt(v, 2), min: "bowl", low: true },
  sixes: { title: "Most sixes", get: (c) => c.bat?.sixes },
  hundreds: { title: "Most hundreds", get: (c) => c.bat?.hundreds },
  fifties: { title: "Most fifties", get: (c) => c.bat?.fifties },
  fiftyPlus: { title: "Most fifties and hundreds", get: (c) => (c.bat ? c.bat.fifties + c.bat.hundreds : null) },
  dismissals: { title: "Most catches and stumpings", get: (c) => c.field.ct + c.field.st },
  catches: { title: "Most catches", get: (c) => c.field.ct },
  rated: { title: "Highest rated", get: (c) => (c.limited ? null : c.rating.ovr), show: (c) => <Rating value={c.rating.ovr} />, min: "m" },
};
const SEASON_LISTS = [STATS.runs, STATS.wickets, STATS.strikeRate, STATS.economy, STATS.sixes, STATS.average, STATS.fiftyPlus, STATS.dismissals];
const ALL_TIME_LISTS = [STATS.runs, STATS.wickets, STATS.highScore, STATS.average, STATS.strikeRate, STATS.economy, STATS.bowlAverage, STATS.sixes, STATS.hundreds, STATS.fifties, STATS.catches, STATS.rated];
const BEST_SEASONS = [{ ...STATS.runs, title: "Most runs in a season" }, { ...STATS.wickets, title: "Most wickets in a season" }];

function barsFor(cards, format, career) {
  return Object.fromEntries(Object.entries(NEEDS).map(([key, need]) => {
    const fixed = MIN[key][format][career ? 1 : 0];
    const reach = cards.map(need.of).sort((a, b) => b - a)[19] ?? 0;
    const floor = Math.ceil(fixed / 4 / need.step) * need.step;
    return [key, reach >= fixed ? fixed : Math.max(floor, reach - (reach % need.step))];
  }));
}

function board(spec, cards, bars, subOf, size) {
  const need = spec.min && NEEDS[spec.min];
  const entries = [];
  for (const card of cards) {
    const value = spec.get(card);
    if (value == null || !Number.isFinite(value) || (!spec.low && value <= 0) || (need && need.of(card) < bars[spec.min])) continue;
    entries.push({ card, value });
  }
  entries.sort((a, b) => (spec.low ? 1 : -1) * (a.value - b.value) || b.card.value - a.card.value);
  return {
    title: spec.title,
    note: need ? `Min ${need.text(bars[spec.min])}` : null,
    rows: entries.slice(0, size).map(({ card, value }) => ({ key: card.id, player: card.player, sub: subOf(card), value: spec.show ? spec.show(card, value) : int(value) })),
  };
}

function Leaderboard({ title, note, rows, preview = rows.length }) {
  const [open, setOpen] = useState(false);
  const shown = open ? rows : rows.slice(0, preview);
  return (
    <section className="dr-st-board" aria-label={title}>
      <header><h4>{title}</h4>{note && <span className="dr-sub">{note}</span>}</header>
      {shown.length ? (
        <ol>
          {shown.map((row, index) => (
            <li key={row.key}>
              <span className="dr-st-rank">{index + 1}</span>
              <Person player={row.player} size={28} sub={row.sub} />
              <strong className="dr-st-value">{row.value}</strong>
            </li>
          ))}
        </ol>
      ) : <p className="dr-st-none">No qualifying players.</p>}
      {rows.length > preview && <button type="button" className="text-button" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? `Show top ${preview}` : `Top ${rows.length}`}</button>}
    </section>
  );
}

function Boards({ boards, preview }) {
  return <div className="dr-st-grid">{boards.map((entry) => <Leaderboard key={entry.title} {...entry} preview={preview} />)}</div>;
}

function Squad({ model, team, year, defaultOpen }) {
  const [open, setOpen] = useState(defaultOpen);
  const name = model.teamName(team, year);
  const roster = useMemo(() => model.roster(team, year).slice(0, 15), [model, team, year]);
  return (
    <details className="dr-st-squad" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary><TeamChip model={model} teamKey={team} name={name} size={22} /><strong>{name}</strong><span className="dr-sub">{roster.length} most-used players</span></summary>
      {open && (
        <div className="dr-scroll">
          <table className="dr-table dr-sticky">
            <thead>
              <tr>
                <th scope="col">Player</th>
                <th scope="col" className="num" title="Matches played for the team">Apps</th>
                <th scope="col" className="num" title="Overall rating (1-99)">OVR</th>
                <th scope="col" className="num">Runs</th>
                <th scope="col" className="num">Wkts</th>
              </tr>
            </thead>
            <tbody>
              {roster.map(({ pid, apps, card }) => (
                <tr key={pid}>
                  <td><Person player={card.player} size={28} sub={<RoleBadge role={card.player.role} />} /></td>
                  <td className="num">{apps}</td>
                  <td className="num"><Rating value={card.rating.ovr} /></td>
                  <td className="num">{int(card.bat?.runs)}</td>
                  <td className="num">{int(card.bowl?.wkts)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </details>
  );
}

function Standings({ model, year, season }) {
  const test = model.format === "Test";
  const columns = [["P", "Played"], ["W", "Won"], ["L", "Lost"], ["T", "Tied"], test ? ["D", "Drawn"] : ["NR", "No result"], ["Pts", "Points"], ...(test ? [] : [["NRR", "Net run rate"]])];
  const note = model.kind === "club" ? "League stage. 2 points for a win, 1 for no result." : `All matches that year. ${test ? "12 points for a win, 6 for a tie, 4 for a draw." : "2 points for a win, 1 for no result."}`;
  return (
    <section className="dr-panel" aria-label="Standings">
      <div className="dr-panel-head"><h3>Standings</h3><span className="dr-sub">{note}</span></div>
      {season.table.length ? (
        <div className="dr-scroll">
          <table className="dr-table dr-st-table">
            <thead>
              <tr>
                <th scope="col">Pos</th><th scope="col">Team</th>
                {columns.map(([label, title]) => <th key={label} scope="col" className="num" title={title}>{label}</th>)}
              </tr>
            </thead>
            <tbody>
              {season.table.map(([team, played, won, lost, tied, other, points, nrr], index) => {
                const name = model.teamName(team, year);
                return (
                  <tr key={team} className={team === season.champ ? "dr-row-champ" : undefined}>
                    <td>{index + 1}</td>
                    <td><span className="dr-st-team"><TeamChip model={model} teamKey={team} name={name} size={22} /><span className="dr-st-team-name">{name}</span></span></td>
                    {[played, won, lost, tied, other].map((value, i) => <td key={i} className="num">{value}</td>)}
                    <td className="num"><strong>{points}</strong></td>
                    {!test && <td className="num">{signed(nrr, 3)}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : <div className="dr-empty">No table for this season.</div>}
    </section>
  );
}

const one = (value) => fmt(value, 1);
const two = (value) => fmt(value, 2);

function SeasonStats({ model, year, setYear }) {
  const season = model.season(year);
  const real = season.real || {};
  const leaders = useMemo(() => {
    const cards = model.seasonCards(year);
    const bars = barsFor(cards, model.format, false);
    const teams = mainTeams(model, year);
    const subOf = (card) => (teams.has(card.pid) ? model.teamCode(teams.get(card.pid)) : null);
    return SEASON_LISTS.map((spec) => board(spec, cards, bars, subOf, 8));
  }, [model, year]);
  const tiles = [
    ["Matches", real.m, int],
    ["Avg first innings", real.avg1, one, "runs"],
    ...(real.rr || []).map((rate, phase) => [phaseLabel(model, phase), rate, two, "runs per over"]),
    ["Boundaries", real.bnd, pct, "of balls"],
    ["Dot balls", real.dot, pct, "of balls"],
    ["Sixes", real.six, pct, "of balls"],
    ["Wickets per innings", real.wpi, one],
    ["Balls per wicket", real.bpw, one],
    ["Chasing side wins", real.chase, pct],
    ["Chose to bat first", real.tossbat, pct, "after winning the toss"],
    ["Drawn", real.draw, pct, "of matches"],
  ].filter(([, value]) => value != null);
  const years = [...model.years].reverse();

  return (
    <>
      <div className="dr-fields dr-st-controls">
        <label className="dr-field">Season
          <select value={year} onChange={(event) => setYear(Number(event.target.value))}>
            {years.map((value) => {
              const item = model.season(value);
              return <option key={value} value={value}>{`${value}${item.partial ? " (partial)" : !item.ok ? " (few matches)" : ""}`}</option>;
            })}
          </select>
        </label>
        {(season.partial || !season.ok) && <span className="dr-sub">{season.partial ? "Season in progress: everything below is the story so far." : "Few matches that year, so the lists are thin."}</span>}
      </div>

      {season.champ && (
        <div className="dr-st-champ" role="group" aria-label="Season result">
          <Trophy size={26} className="dr-gold" aria-hidden="true" />
          {[["Champions", season.champ], ["Runners-up", season.runner]].filter(([, team]) => team).map(([label, team]) => (
            <div key={label}>
              <small>{label}</small>
              <span className="dr-st-team"><TeamChip model={model} teamKey={team} name={model.teamName(team, year)} size={26} /><strong>{model.teamName(team, year)}</strong></span>
            </div>
          ))}
        </div>
      )}

      {tiles.length > 0 && (
        <section className="dr-panel" aria-label="League profile">
          <div className="dr-panel-head"><h3>How the season played</h3><span className="dr-sub">Real figures from every ball bowled</span></div>
          <dl className="dr-tiles">
            {tiles.map(([label, value, show, hint]) => <div key={label} className="dr-tile"><dt>{label}</dt><dd>{show(value)}{hint && <small>{hint}</small>}</dd></div>)}
          </dl>
        </section>
      )}

      <Standings model={model} year={year} season={season} />

      <section className="dr-panel" aria-label="Season leaders">
        <div className="dr-panel-head"><h3>Season leaders</h3><span className="dr-sub">Top 8 in each list. Rate stats need a minimum sample, shown under each title.</span></div>
        <Boards boards={leaders} />
      </section>

      <section className="dr-panel" aria-label="Squads">
        <div className="dr-panel-head"><h3>Squads</h3><span className="dr-sub">The most-used players of each side, by appearances</span></div>
        {season.teams.length
          ? <div className="dr-st-squads">{season.teams.map((team, index) => <Squad key={`${year}-${team}`} model={model} team={team} year={year} defaultOpen={index === 0} />)}</div>
          : <div className="dr-empty">No squads for this season.</div>}
      </section>
    </>
  );
}

function Titles({ model }) {
  const rows = useMemo(() => {
    const tally = {};
    const entry = (key) => tally[key] ?? (tally[key] = { key, titles: [], runnerUps: [] });
    for (const year of model.years) {
      const { champ, runner } = model.season(year);
      if (champ) entry(champ).titles.push(year);
      if (runner) entry(runner).runnerUps.push(year);
    }
    return Object.values(tally).sort((a, b) => b.titles.length - a.titles.length || b.runnerUps.length - a.runnerUps.length);
  }, [model]);
  const latest = model.years[model.years.length - 1];
  return (
    <section className="dr-panel" aria-label="Titles by team">
      <div className="dr-panel-head"><h3>Titles by team</h3><span className="dr-sub">Every completed season</span></div>
      {rows.length ? (
        <div className="dr-scroll">
          <table className="dr-table dr-st-table">
            <thead><tr><th scope="col">Team</th><th scope="col" className="num">Titles</th><th scope="col" className="num">Runner-up</th><th scope="col">Title years</th></tr></thead>
            <tbody>
              {rows.map(({ key, titles, runnerUps }) => {
                const name = model.teamName(key, latest);
                return (
                  <tr key={key}>
                    <td><span className="dr-st-team"><TeamChip model={model} teamKey={key} name={name} size={22} /><span className="dr-st-team-name">{name}</span></span></td>
                    <td className="num"><strong>{titles.length}</strong></td>
                    <td className="num">{runnerUps.length}</td>
                    <td className="dr-muted">{titles.join(", ") || "-"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : <div className="dr-empty">No completed seasons yet.</div>}
    </section>
  );
}

function AllTimeStats({ model }) {
  const { career, seasons } = useMemo(() => {
    const careers = [...model.careers.values()];
    const singles = [...model.cards.values()].filter((card) => card.year !== "career");
    const bars = barsFor(careers, model.format, true);
    const careerSub = (card) => {
      const list = model.playerCards(card.pid);
      const first = list[0]?.year, last = list[list.length - 1]?.year;
      return <><Flag country={card.player.country} size={12} /> {card.player.country} · {first === last ? first : `${first}-${last}`}</>;
    };
    const seasonSub = (card) => {
      const team = mainTeams(model, card.year).get(card.pid);
      return `${card.year}${team ? ` · ${model.teamCode(team)}` : ""}`;
    };
    return {
      career: ALL_TIME_LISTS.map((spec) => board(spec, careers, bars, careerSub, 25)),
      seasons: BEST_SEASONS.map((spec) => board(spec, singles, bars, seasonSub, 25)),
    };
  }, [model]);

  return (
    <>
      <section className="dr-panel" aria-label="All-time leaders">
        <div className="dr-panel-head"><h3>All-time leaders</h3><span className="dr-sub">Career totals across every season. Rate stats need a minimum sample, shown under each title.</span></div>
        <Boards boards={career} preview={10} />
      </section>
      <section className="dr-panel" aria-label="Best single seasons">
        <div className="dr-panel-head"><h3>Best single seasons</h3><span className="dr-sub">One season, one player</span></div>
        <Boards boards={seasons} preview={10} />
      </section>
      {model.kind === "club" && <Titles model={model} />}
    </>
  );
}

export default function Stats({ model }) {
  const [view, setView] = useState("seasons");
  const [year, setYear] = useState(model.years[model.years.length - 1]);
  return (
    <div className="dr-stack dr-st-root">
      <div className="dr-st-bar">
        <div className="segmented-control" role="group" aria-label="Stats view">
          {[["seasons", "Seasons"], ["alltime", "All-time"]].map(([id, label]) => (
            <button key={id} type="button" className={view === id ? "selected" : ""} aria-pressed={view === id} onClick={() => setView(id)}>{label}</button>
          ))}
        </div>
        {model.kind === "national" && <span className="dr-sub">Counts matches between the 11 Full Member teams only.</span>}
      </div>
      {view === "seasons" ? <SeasonStats model={model} year={year} setYear={setYear} /> : <AllTimeStats model={model} />}
    </div>
  );
}
