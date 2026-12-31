import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronsRight, Crown, Dices, FastForward, Info, Loader2, Lock, Play, RotateCcw, SkipForward, StepForward, Star, Trophy } from "lucide-react";
import { fmt, int, ordinal, oversOf, pct, ROLE_LABEL, signed } from "../lib/dreamFormat.js";
import { computeTable, leagueFormat, seasonStory } from "../lib/dreamSeason.js";
import { DEFAULT_NAME } from "../lib/dreamDraft.js";
import { Badge, Person, XiStrip } from "./DreamPrimitives.jsx";
import Odds from "./DreamOdds.jsx";
import Scorecard, { outcome, sideScore } from "./DreamScorecard.jsx";
import Table, { QUALIFIERS, TeamName } from "./DreamTable.jsx";
import GameShare from "./GameShare.jsx";

const STORE = "ballsense-dream-season-v1";
const TABS = [["table", "Table"], ["results", "Results"], ["playoffs", "Playoffs"], ["awards", "Awards"], ["records", "Records"], ["squad", "My XI"]];

const randomSeed = () => `s${Math.random().toString(36).slice(2, 8)}`;
const codeOf = (name) => name.replace(/[^a-z]/gi, "").slice(0, 3).toUpperCase() || "XI";
const winnerOf = (match) => match.resolved ?? match.winner;
const stageOf = (match) => (match.round ? `Round ${match.round}` : match.stage);

const stored = () => {
  try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; }
};

/** The side that finished bottom of the real table: the natural underdog slot to take over. */
function bottomTeam(model, year) {
  const season = model.season(year);
  const row = (season.table || []).filter(([key]) => season.teams.includes(key)).pop();
  return row ? row[0] : season.teams[0];
}

/** Last setup for this competition, checked against the model (a stale year or team falls back to the defaults). */
function loadSetup(model) {
  const saved = stored()[model.id];
  const year = model.playableYears.includes(saved?.year) ? saved.year : model.playableYears[model.playableYears.length - 1];
  return {
    year,
    slot: model.season(year).teams.includes(saved?.slot) ? saved.slot : bottomTeam(model, year),
    seed: typeof saved?.seed === "string" && saved.seed ? saved.seed : randomSeed(),
  };
}

function formatSummary(model, n) {
  const { schedule, playoff, points } = leagueFormat(model, n);
  const matches = schedule === "ipl10" ? 70 : schedule === "double" ? n * (n - 1) : (n * (n - 1)) / 2;
  const league = { ipl10: `${matches} league matches (14 each)`, bbl8: "40 league matches (10 each)", double: `double round robin (${matches} league matches)`, single: `single round robin (${matches} matches)` }[schedule];
  const then = { page: "Qualifier 1, the Eliminator, Qualifier 2 and the Final", elim3: "an Eliminator and the Final", semis: "semi-finals and the Final", final2: "the top two meet in the Final" }[playoff];
  return `${n} teams · ${league}, then ${then}.${playoff === "final2" ? ` WTC points: win ${points.win}, tie ${points.tie}, draw ${points.draw}.` : ""}`;
}

/** Quick win-rate estimate for the XI in the chosen league; waits 400 ms after the last change. */
function Strength({ model, client, year, slot, ids }) {
  const [state, setState] = useState({ loading: true });
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let live = true;
    setState({ loading: true });
    const timer = setTimeout(() => {
      client.request("strength", { competition: model.id, year, user: { cardIds: ids.split(","), slot, name: "Strength check", code: "STR" }, seed: "strength", matches: 300 })
        .then((data) => { if (live) setState({ data }); })
        .catch((error) => { if (live) { if (error.message === "cancelled") setRetry((count) => count + 1); else setState({ error: error.message }); } });
    }, 400);
    return () => { live = false; clearTimeout(timer); };
  }, [client, model.id, year, slot, ids, retry]);

  if (state.loading) return <div className="skeleton-block dr-se-skeleton" role="status" aria-label="Estimating strength" />;
  if (state.error) return <p className="dr-muted">The strength estimate is unavailable. <button type="button" className="text-button" onClick={() => setRetry((count) => count + 1)}>Try again</button></p>;
  const { winPct, avgScore, avgConceded, interval } = state.data;
  const range = `${fmt(interval[0] * 100, 0)}-${fmt(interval[1] * 100, 0)}%`;
  return (
    <>
      <p className="dr-se-strength">
        <strong>Wins {pct(winPct, 0)}</strong> of matches against this league's sides <span className="dr-muted">(95% interval {range})</span> · avg score {fmt(avgScore, 0)}, conceded {fmt(avgConceded, 0)}
      </p>
      <div className="dr-se-meter" role="img" aria-label={`Win rate ${pct(winPct, 0)}, 95% interval ${range}`}>
        <span className="dr-se-meter-fill" style={{ width: `${winPct * 100}%` }} />
        <span className="dr-se-meter-range" style={{ left: `${interval[0] * 100}%`, width: `${(interval[1] - interval[0]) * 100}%` }} />
        <span className="dr-se-meter-mid" title="Even strength" />
      </div>
    </>
  );
}

/** End index of every "next round" step: a league round, or one playoff match. */
const stepEnds = (matches) => matches.flatMap((match, index) => (!matches[index + 1] || match.round === 0 || matches[index + 1].round !== match.round ? [index + 1] : []));

export function Banner({ model, result, onNew, game }) {
  const champion = result.teams[result.champion];
  const me = result.teams.findIndex((team) => team.user);
  const position = result.table.findIndex((row) => row.index === me) + 1;
  const mine = result.table[position - 1];
  const final = result.matches[result.matches.length - 1];
  const draws = mine.t + mine.n;
  const record = `${mine.w}-${mine.l}${draws ? `-${draws}` : ""}`;
  const competition = game === "auction" ? "IPL Auction" : `Dream XI ${model.id.toUpperCase()}`;
  return (
    <section className={`dr-se-champion ${champion.user ? "mine" : ""}`} aria-label="Champions">
      <Trophy size={46} className="dr-gold" aria-hidden="true" />
      <div className="dr-se-champion-main">
        <span className="eyebrow">{result.year} CHAMPIONS</span>
        <h3>{champion.user ? "Your XI won the title!" : <TeamName model={model} team={champion} size={34} />}</h3>
        <p>Final: {outcome(final, result.teams)}.</p>
        <p className="dr-muted">{seasonStory(result)}</p>
        <GameShare game={game} settings={{ league: model.id }} result={champion.user ? "champions" : "season"}
          text={`Ballsense ${competition} ${result.year}: ${champion.user ? "My XI won the title!" : "Season complete!"}\nLeague: ${ordinal(position)} of ${result.teams.length}, ${record}, ${mine.pts} points.\nCan you win the title?`} />
        {onNew && <button type="button" className="btn dr-se-new" onClick={onNew}><RotateCcw size={16} aria-hidden="true" />Draft a new team</button>}
      </div>
      <dl className="dr-tiles">
        <div className="dr-tile"><dt>League finish</dt><dd>{ordinal(position)}</dd><small>of {result.teams.length} teams</small></div>
        <div className="dr-tile"><dt>Record</dt><dd>{record}</dd><small>won-lost{draws ? "-drawn" : ""}</small></div>
        <div className="dr-tile"><dt>Points</dt><dd>{mine.pts}</dd><small>{result.overs ? `NRR ${signed(mine.nrr)}` : "WTC points"}</small></div>
      </dl>
    </section>
  );
}

function Locked({ what, left, onShowAll }) {
  return (
    <div className="dr-empty">
      <Lock size={20} aria-hidden="true" />
      <p>{what} are revealed after the final ({left} {left === 1 ? "match" : "matches"} to go).</p>
      {onShowAll && <button type="button" className="btn btn-secondary" onClick={onShowAll}>Show all</button>}
    </div>
  );
}

/** Revealed matches, newest round first; older rounds fold away. */
export function ResultsTab({ model, result, matches, onOpen }) {
  const [mineOnly, setMineOnly] = useState(false);
  const [toggled, setToggled] = useState({});
  const me = result.teams.findIndex((team) => team.user);
  const limited = result.overs != null;
  const groups = useMemo(() => {
    const list = [];
    for (const match of matches) {
      if (mineOnly && match.a !== me && match.b !== me) continue;
      const key = match.round || match.stage;
      if (list.length && list[list.length - 1].key === key) list[list.length - 1].matches.push(match);
      else list.push({ key, title: stageOf(match), matches: [match] });
    }
    return list.reverse();
  }, [matches, mineOnly, me]);
  const isOpen = (group, index) => toggled[group.key] ?? index < 2;
  const allOpen = groups.every(isOpen);

  return (
    <>
      <div className="dr-actions dr-se-filter">
        <button type="button" className="dr-pill" aria-pressed={mineOnly} onClick={() => setMineOnly(!mineOnly)}><Star size={12} aria-hidden="true" />Only my matches</button>
        {groups.length > 2 && <button type="button" className="text-button" onClick={() => setToggled(Object.fromEntries(groups.map((group) => [group.key, !allOpen])))}>{allOpen ? "Collapse all" : "Expand all"}</button>}
      </div>
      {groups.length === 0 && <div className="dr-empty">{matches.length ? "Your XI has not played yet." : "No matches yet. Use Next match or Next round to start the season."}</div>}
      {groups.map((group, index) => (
        <section key={group.key} className="dr-se-group">
          <button type="button" className="dr-se-group-head" aria-expanded={isOpen(group, index)} onClick={() => setToggled({ ...toggled, [group.key]: !isOpen(group, index) })}>
            <ChevronDown size={15} aria-hidden="true" />
            <strong>{group.title}</strong>
            <span className="dr-sub">{group.matches.length} {group.matches.length === 1 ? "match" : "matches"}</span>
          </button>
          {isOpen(group, index) && (
            <ul className="dr-se-matches">
              {group.matches.map((match) => {
                const mine = match.a === me || match.b === me;
                return (
                  <li key={match.id}>
                    <button type="button" className={`dr-se-match ${mine ? "mine" : ""}`} onClick={() => onOpen(match)} title="Open scorecard">
                      <span className="dr-se-sides">
                        {[match.a, match.b].map((side) => (
                          <span key={side} className={`dr-se-side ${winnerOf(match) === side ? "won" : ""}`}>
                            <TeamName model={model} team={result.teams[side]} size={20} />
                            <span className="dr-se-score">{sideScore(match, side, limited)}</span>
                          </span>
                        ))}
                      </span>
                      <span className="dr-se-meta">
                        {mine && <span role="img" aria-label="Your match" title="Your match" className="dr-gold"><Star size={12} aria-hidden="true" /></span>}
                        {outcome(match, result.teams)} · Player of the match: {match.mom.name}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ))}
    </>
  );
}

const fromWinner = (stage) => ({ of: stage, as: "Winner" });
const fromLoser = (stage) => ({ of: stage, as: "Loser" });
/** Who plays whom in each playoff stage: a league place (number) or the winner or loser of an earlier stage. */
const BRACKET = {
  page: { "Qualifier 1": [1, 2], Eliminator: [3, 4], "Qualifier 2": [fromLoser("Qualifier 1"), fromWinner("Eliminator")], Final: [fromWinner("Qualifier 1"), fromWinner("Qualifier 2")] },
  elim3: { Eliminator: [2, 3], Final: [1, fromWinner("Eliminator")] },
  semis: { "Semi-final 1": [1, 4], "Semi-final 2": [2, 3], Final: [fromWinner("Semi-final 1"), fromWinner("Semi-final 2")] },
  final2: { Final: [1, 2] },
};

/** Bracket cards that only show what the revealed matches have already settled. */
export function Playoffs({ model, result, shown, table, leagueDone, onOpen }) {
  const bracket = BRACKET[result.format.playoff];
  const depth = (stage) => Math.max(0, ...bracket[stage].filter((source) => typeof source === "object").map((source) => depth(source.of) + 1));
  const columns = [];
  for (const stage of Object.keys(bracket)) {
    const level = depth(stage);
    columns[level] = [...(columns[level] || []), stage];
  }
  const indexOf = (stage) => result.matches.findIndex((match) => match.stage === stage);
  const teamAt = (source) => {
    if (typeof source === "number") return leagueDone ? table[source - 1].index : null;
    const index = indexOf(source.of);
    if (index < 0 || index >= shown) return null;
    const match = result.matches[index];
    return source.as === "Winner" ? winnerOf(match) : winnerOf(match) === match.a ? match.b : match.a;
  };
  const cut = QUALIFIERS[result.format.playoff];
  const limited = result.overs != null;

  return (
    <>
      {leagueDone
        ? <p className="dr-se-qualified"><span className="dr-sub">After the league</span>{table.slice(0, cut).map((row, position) => <span key={row.index} className="dr-se-qualifier"><span className="dr-se-rank">{position + 1}</span><TeamName model={model} team={row} size={20} /></span>)}</p>
        : <p className="dr-sub dr-se-note">Places are settled when the league ends.</p>}
      <div className="dr-se-bracket" style={{ "--columns": columns.length }}>
        {columns.map((stages, level) => (
          <ol key={level} className="dr-se-column">
            {stages.map((stage) => {
              const index = indexOf(stage);
              const match = result.matches[index];
              const played = index < shown;
              return (
                <li key={stage} className={`dr-se-card ${played ? "played" : ""}`}>
                  <h4>{stage}</h4>
                  {[0, 1].map((slot) => {
                    const source = bracket[stage][slot];
                    const team = played ? (slot === 0 ? match.a : match.b) : teamAt(source);
                    return (
                      <div key={slot} className={`dr-se-slot ${played && winnerOf(match) === team ? "won" : ""}`}>
                        {team != null ? <TeamName model={model} team={result.teams[team]} size={20} /> : <span className="dr-muted">{typeof source === "number" ? `${ordinal(source)} in the league` : `${source.as} of ${source.of}`}</span>}
                        {played && <strong>{sideScore(match, team, limited)}</strong>}
                      </div>
                    );
                  })}
                  {played
                    ? <p className="dr-se-card-foot">{outcome(match, result.teams)} <button type="button" className="text-button" onClick={() => onOpen(match)}>Scorecard</button>{stage === "Final" && <span className="dr-gold"> <Trophy size={13} aria-hidden="true" /></span>}</p>
                    : <p className="dr-sub dr-se-card-foot">To be played</p>}
                </li>
              );
            })}
          </ol>
        ))}
      </div>
    </>
  );
}

const average = (line) => (line.inns - line.no > 0 ? line.runs / (line.inns - line.no) : null);
const strikeRate = (line) => (line.balls ? (line.runs / line.balls) * 100 : null);
const economy = (line) => (line.bowlBalls ? line.bowlRuns / (line.bowlBalls / 6) : null);
const best = (line) => (line.wkts ? `${line.bestW}/${line.bestR}` : "-");

/** Season award panels: [key, title, club-only cap name, [label, value] columns (the first is the ranked stat), qualification note]. */
const AWARDS = (overs) => [
  ["runs", "Most runs", "Orange Cap", [["Runs", (l) => l.runs], ["Inns", (l) => l.inns], ["HS", (l) => l.hs], ["Avg", (l) => fmt(average(l), 1)], ["SR", (l) => fmt(strikeRate(l), 1)]]],
  ["wickets", "Most wickets", "Purple Cap", [["Wkts", (l) => l.wkts], ["Ov", (l) => oversOf(l.bowlBalls)], ["Runs", (l) => l.bowlRuns], ["Econ", (l) => fmt(economy(l), 2)], ["Best", best]]],
  ["mvp", "Most valuable player", null, [["Pts", (l) => fmt(l.points, 0)], ["Runs", (l) => l.runs], ["Wkts", (l) => l.wkts], ["MoM", (l) => l.mom]], "Impact points from batting, bowling and fielding"],
  ["sixes", "Most sixes", null, [["6s", (l) => l.sixes], ["Runs", (l) => l.runs], ["SR", (l) => fmt(strikeRate(l), 1)]]],
  ["fours", "Most fours", null, [["4s", (l) => l.fours], ["Runs", (l) => l.runs], ["SR", (l) => fmt(strikeRate(l), 1)]]],
  ["strikeRate", "Best strike rate", null, [["SR", (l) => fmt(strikeRate(l), 1)], ["Runs", (l) => l.runs], ["Balls", (l) => l.balls]], `Minimum ${overs ? overs * 3 : 300} balls faced`],
  ["economy", "Best economy", null, [["Econ", (l) => fmt(economy(l), 2)], ["Ov", (l) => oversOf(l.bowlBalls)], ["Wkts", (l) => l.wkts]], `Minimum ${oversOf(overs ? overs * 1.5 : 300)} overs bowled`],
  ["catches", "Most catches", null, [["Total", (l) => l.ct + l.st], ["Ct", (l) => l.ct], ["St", (l) => l.st]], "Catches and stumpings"],
  ["highScores", "Highest scores", null, [["HS", (l) => l.hs], ["Runs", (l) => l.runs], ["Inns", (l) => l.inns]]],
  ["average", "Best average", null, [["Avg", (l) => fmt(average(l), 1)], ["Runs", (l) => l.runs], ["Inns", (l) => l.inns], ["NO", (l) => l.no]], "Minimum 3 innings and 60 runs"],
];

export function Awards({ model, result }) {
  const mine = result.teams.find((team) => team.user)?.id;
  return (
    <div className="dr-cols-2 dr-se-awards">
      {AWARDS(result.overs).map(([key, title, cap, columns, note]) => {
        const lines = result.awards[key] || [];
        return (
          <section key={key} className="dr-se-award" aria-label={title}>
            <h4>{title}{cap && model.kind === "club" && <span className={`dr-se-cap ${key}`}>{cap}</span>}</h4>
            {note && <p className="dr-sub">{note}</p>}
            {lines.length === 0 ? <p className="dr-muted">Nobody qualified.</p> : (
              <div className="dr-scroll">
                <table className="dr-table dr-se-t">
                  <thead>
                    <tr><th scope="col">Player</th>{columns.map(([label], index) => <th key={label} scope="col" className={`num ${index === 0 ? "dr-se-main" : ""}`}>{label}</th>)}</tr>
                  </thead>
                  <tbody>
                    {lines.map((line, position) => (
                      <tr key={line.key} className={line.team === mine ? "dr-row-user" : ""}>
                        <th scope="row"><span className="dr-se-rank">{position + 1}</span><span className="dr-se-name"><strong>{line.name}</strong><small>{line.teamName}</small></span></th>
                        {columns.map(([label, value], index) => <td key={label} className={`num ${index === 0 ? "dr-se-strong" : ""}`}>{value(line)}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

function seasonFacts(result) {
  const { matches, overs, lines } = result;
  const big = overs === 20 ? 200 : overs === 50 ? 300 : 500;
  const decided = matches.filter((match) => match.winner !== null);
  const share = (count, of) => pct(count / Math.max(of, 1), 0);
  const battingFirst = decided.filter((match) => match.winner === match.inns[0].side).length;
  const tossWon = decided.filter((match) => match.winner === match.toss.team).length;
  const batted = matches.filter((match) => match.toss.decision === "bat").length;
  const total = (key) => lines.reduce((sum, line) => sum + line[key], 0);
  return [
    [`${big}+ totals`, matches.flatMap((match) => match.inns).filter((inn) => inn.runs >= big).length, "innings"],
    ["Average first innings", fmt(matches.reduce((sum, match) => sum + match.inns[0].runs, 0) / matches.length, 0), "runs"],
    ["Won batting first", share(battingFirst, decided.length), `${battingFirst} of ${decided.length} decided`],
    ["Toss winners won", share(tossWon, decided.length), `${tossWon} of ${decided.length} decided`],
    ["Chose to bat", share(batted, matches.length), `${batted} of ${matches.length} tosses`],
    overs ? ["Super overs", matches.filter((match) => match.tie).length, "tied matches"] : ["Draws", matches.filter((match) => match.draw).length, "of the season"],
    overs ? ["Sixes", total("sixes"), "all teams"] : ["Hundreds", total("hundreds"), "all teams"],
  ];
}

export function Records({ result, onOpen }) {
  const { highest, lowest, biggestWin } = result.records;
  const score = (record) => `${record.runs}${record.wkts != null && record.wkts < 10 ? `/${record.wkts}` : ""}`;
  const records = [
    highest && ["Highest total", score(highest), `${highest.team} v ${highest.against}`, highest.match],
    lowest && ["Lowest total", score(lowest), `${lowest.team} v ${lowest.against}`, lowest.match],
    biggestWin && ["Biggest win", biggestWin.text, `${biggestWin.team} beat ${biggestWin.against}`, biggestWin.match],
  ].filter(Boolean);
  const facts = useMemo(() => seasonFacts(result), [result]);
  return (
    <div className="dr-stack">
      {records.length > 0 && (
        <dl className="dr-tiles dr-se-records">
          {records.map(([label, value, sub, id]) => (
            <div key={label} className="dr-tile">
              <dt>{label}</dt>
              <dd>{value}</dd>
              <small>{sub}</small>
              <button type="button" className="text-button" onClick={() => onOpen(result.matches.find((match) => match.id === id))}>Scorecard</button>
            </div>
          ))}
        </dl>
      )}
      <h4 className="dr-se-subhead">Season in numbers</h4>
      <dl className="dr-tiles">
        {facts.map(([label, value, sub]) => <div key={label} className="dr-tile"><dt>{label}</dt><dd>{value}</dd><small>{sub}</small></div>)}
      </dl>
    </div>
  );
}

const SQUAD = [
  ["Batting", (l) => l.inns > 0, [["Runs", (l) => l.runs], ["Inns", (l) => l.inns], ["NO", (l) => l.no], ["HS", (l) => l.hs], ["Avg", (l) => fmt(average(l), 1)], ["SR", (l) => fmt(strikeRate(l), 1)], ["4s", (l) => l.fours], ["6s", (l) => l.sixes], ["50/100", (l) => `${l.fifties}/${l.hundreds}`]]],
  ["Bowling", (l) => l.bowlBalls > 0, [["Wkts", (l) => l.wkts], ["Ov", (l) => oversOf(l.bowlBalls)], ["Runs", (l) => l.bowlRuns], ["Econ", (l) => fmt(economy(l), 2)], ["Best", best]]],
  ["Fielding", () => true, [["Ct", (l) => l.ct], ["St", (l) => l.st], ["RO", (l) => l.ro]]],
  ["Awards", () => true, [["MoM", (l) => l.mom], ["Pts", (l) => Math.round(l.points)]]],
];

export function Squad({ model, result }) {
  const mine = result.teams.find((team) => team.user)?.id;
  const lines = result.lines.filter((line) => line.team === mine).sort((a, b) => b.points - a.points);
  if (!lines.length) return <div className="dr-empty">No player lines for your XI.</div>;
  const leader = (key) => lines.reduce((top, line) => (line[key] > top[key] ? line : top), lines[0]);
  const badges = (line) => [
    line === leader("runs") && line.runs > 0 && <Badge key="runs" tone="warn">Top scorer</Badge>,
    line === leader("wkts") && line.wkts > 0 && <Badge key="wkts" tone="info">Top wickets</Badge>,
    line === lines[0] && <Badge key="mvp" tone="good">MVP</Badge>,
  ].filter(Boolean);
  return (
    <div className="dr-scroll">
      <table className="dr-table dr-sticky dr-se-t dr-se-squad">
        <thead>
          <tr>
            <th scope="col" rowSpan={2}>Player</th>
            <th scope="col" rowSpan={2} className="num" title="Matches">M</th>
            {SQUAD.map(([group, , columns]) => <th key={group} scope="colgroup" colSpan={columns.length} className="ctr dr-se-group-label">{group}</th>)}
          </tr>
          <tr>{SQUAD.flatMap(([group, , columns]) => columns.map(([label]) => <th key={`${group}-${label}`} scope="col" className="num">{label}</th>))}</tr>
        </thead>
        <tbody>
          {lines.map((line) => {
            const player = { ...model.players[line.pid], name: line.name.replace(/ \(c\)$/, "") };
            return (
              <tr key={line.key}>
                <th scope="row"><Person player={player} size={28} sub={<>{ROLE_LABEL[player.role]} {badges(line)}</>} /></th>
                <td className="num">{int(line.m)}</td>
                {SQUAD.flatMap(([group, has, columns]) => columns.map(([label, value]) => {
                  const stat = has(line) ? value(line) : "-";
                  return <td key={`${group}-${label}`} className="num">{typeof stat === "number" ? int(stat) : stat}</td>;
                }))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** A simulated season: reveal controls, live table, results, bracket, awards, records and the user's player lines.
 * By default the reveal is local. An auction season passes `played` (matches the server has played) and, for the host
 * only, `onPlay(target)`; played matches cannot be hidden again. */
export function Results({ model, result, onOpen, restored = false, onNew, children, played, onPlay, game = "dream" }) {
  const idPrefix = useId();
  const total = result.matches.length;
  const controlled = played !== undefined;
  const [own, setOwn] = useState(restored ? total : 0);
  const shown = controlled ? played : own;
  const setShown = controlled ? onPlay : setOwn;
  const [tab, setTab] = useState("table");
  const heading = useRef(null);
  const leagueCount = useMemo(() => result.matches.filter((match) => match.stage === "League").length, [result]);
  const ends = useMemo(() => stepEnds(result.matches), [result]);
  const revealed = useMemo(() => result.matches.slice(0, shown), [result, shown]);
  const table = useMemo(() => computeTable(revealed, result.teams, result.format, result.overs), [revealed, result]);
  const done = shown === total;
  const leagueDone = shown >= leagueCount;
  const showAll = setShown && (() => setShown(total));
  const last = result.matches[shown - 1];
  const status = shown === 0 ? `Season not started · ${total} matches` : done ? `Season complete · ${total} matches` : `Match ${shown} of ${total} · ${stageOf(last)}`;
  const mine = result.teams.find((team) => team.user);
  const meIndex = result.teams.indexOf(mine);
  const nextMine = result.matches.findIndex((match, index) => index >= shown && (match.a === meIndex || match.b === meIndex));
  useEffect(() => { heading.current.focus({ preventScroll: true }); }, []);
  function onTabKey(event) {
    const current = TABS.findIndex(([id]) => id === tab);
    const target = { Home: 0, End: TABS.length - 1, ArrowRight: (current + 1) % TABS.length, ArrowLeft: (current + TABS.length - 1) % TABS.length }[event.key];
    if (target == null) return;
    event.preventDefault();
    setTab(TABS[target][0]);
    document.getElementById(`${idPrefix}-tab-${TABS[target][0]}`)?.focus();
  }

  return (
    <section className="dr-panel dr-se-results" aria-labelledby={`${idPrefix}-results-title`}>
      <div className="dr-panel-head">
        <h3 id={`${idPrefix}-results-title`} ref={heading} tabIndex={-1}>{result.year} season</h3>
        <span className="dr-sub">{mine?.key && (mine.id === mine.key ? `Your franchise: ${mine.name}` : `Your XI took the place of ${model.teamName(mine.key, result.year)}`)}{mine?.captain && ` / captain ${mine.captain.replace(" (c)", "")}`}</span>
      </div>
      {setShown && <div className="dr-actions dr-se-controls">
        <button type="button" className="btn" onClick={showAll} disabled={done}><ChevronsRight size={16} aria-hidden="true" />{shown ? "Skip to the end" : "Show the whole season"}</button>
        <button type="button" className="btn btn-secondary" onClick={() => setShown(shown + 1)} disabled={done}><StepForward size={15} aria-hidden="true" />{shown ? "Next match" : "Watch match by match"}</button>
        <button type="button" className="btn btn-secondary" onClick={() => setShown(nextMine + 1)} disabled={nextMine < 0}><Star size={15} aria-hidden="true" />My next match</button>
      </div>}
      {setShown && <div className="dr-se-jump">
        <span>Jump to</span>
        <button type="button" className="text-button" onClick={() => setShown(ends.find((end) => end > shown) ?? total)} disabled={done}><SkipForward size={14} aria-hidden="true" />Next round</button>
        <button type="button" className="text-button" onClick={() => setShown(leagueCount)} disabled={leagueDone}><FastForward size={14} aria-hidden="true" />End of the league</button>
        {!controlled && <button type="button" className="text-button" onClick={() => setShown(0)} disabled={shown === 0}><RotateCcw size={14} aria-hidden="true" />Start again</button>}
      </div>}
      <div className="dr-se-progress">
        <div className="dr-progress" role="progressbar" aria-label="Season progress" aria-valuemin={0} aria-valuemax={total} aria-valuenow={shown}><span style={{ width: `${(shown / total) * 100}%` }} /></div>
        <span className="dr-sub" aria-live="polite">{status}</span>
      </div>
      {done && <Banner model={model} result={result} onNew={onNew} game={game} />}
      {done && children}
      <div className="dr-tabs" role="tablist" aria-label="Season views" onKeyDown={onTabKey}>
        {TABS.map(([id, label]) => (
          <button key={id} id={`${idPrefix}-tab-${id}`} type="button" role="tab" className="dr-tab" aria-selected={tab === id} aria-controls={`${idPrefix}-panel`} tabIndex={tab === id ? 0 : -1} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      <div id={`${idPrefix}-panel`} role="tabpanel" aria-labelledby={`${idPrefix}-tab-${tab}`}>
        {tab === "table" && <Table model={model} rows={table} format={result.format} overs={result.overs} champion={done ? result.champion : undefined} />}
        {tab === "results" && <ResultsTab model={model} result={result} matches={revealed} onOpen={onOpen} />}
        {tab === "playoffs" && <Playoffs model={model} result={result} shown={shown} table={table} leagueDone={leagueDone} onOpen={onOpen} />}
        {tab === "awards" && (done ? <Awards model={model} result={result} /> : <Locked what="Awards" left={total - shown} onShowAll={showAll} />)}
        {tab === "records" && (done ? <Records result={result} onOpen={onOpen} /> : <Locked what="Records" left={total - shown} onShowAll={showAll} />)}
        {tab === "squad" && (done ? <Squad model={model} result={result} /> : <Locked what="Your players' season lines" left={total - shown} onShowAll={showAll} />)}
      </div>
    </section>
  );
}

export default function Season({ model, xi, verdict, client, captain, name, onName, run, onRun, onBuild, onCaptain, onNew }) {
  const [setup, setSetup] = useState(() => loadSetup(model));
  const [busy, setBusy] = useState(false);
  const [oddsBusy, setOddsBusy] = useState(false);
  const [error, setError] = useState(null);
  const [match, setMatch] = useState(null);
  // A season that was already played when this screen opened (after a competition switch) shows its results in full.
  const [restored] = useState(() => !!run);
  const { year, slot, seed } = setup;
  const season = model.season(year);
  // Order matters: it is the batting order the engine plays, so the key must not be sorted.
  const ids = useMemo(() => xi.map((card) => card.id).join(","), [xi]);
  const user = useMemo(() => {
    const teamName = name.trim() || DEFAULT_NAME; // the code comes from the name actually used, so the default stays "My XI (MYX)"
    return { cardIds: ids ? ids.split(",") : [], slot, name: teamName, code: codeOf(teamName), captain };
  }, [ids, slot, name, captain]);
  const payload = useMemo(() => ({ competition: model.id, year, user, seed }), [model.id, year, user, seed]);

  useEffect(() => {
    try { localStorage.setItem(STORE, JSON.stringify({ ...stored(), [model.id]: setup })); } catch {}
  }, [model.id, setup]);

  const patch = (changes) => setSetup((previous) => ({ ...previous, ...changes }));
  const years = useMemo(() => model.playableYears.slice().reverse(), [model]);

  function simulate() {
    setBusy(true);
    setError(null);
    client.request("season", payload)
      .then((result) => {
        setMatch(null);
        onRun(result);
      })
      .catch((failure) => setError(failure.message === "cancelled" ? "The simulation was interrupted. Please try again." : failure.message))
      .finally(() => setBusy(false));
  }

  if (!verdict.ok || !captain) {
    return (
      <div className="dr-empty dr-se-gate" role="status">
        <Trophy size={28} aria-hidden="true" />
        <h3>{verdict.ok ? "Choose a captain first" : "Your XI is not ready for a season"}</h3>
        <ul>{(verdict.ok ? ["Your XI is complete. Pick who leads it."] : verdict.errors).map((message) => <li key={message}>{message}</li>)}</ul>
        <button type="button" className="btn" onClick={verdict.ok ? onCaptain : onBuild}>{verdict.ok ? "Choose your captain" : "Back to the draft"}</button>
      </div>
    );
  }

  const blocked = busy || oddsBusy || !seed.trim();
  return (
    <div className="dr-stack dr-se">
      <section className="dr-panel dr-se-setup" aria-labelledby="dr-se-setup-title">
        <div className="dr-panel-head">
          <h3 id="dr-se-setup-title">{run ? "Your season" : "Season setup"}</h3>
        </div>
        <XiStrip cards={xi} captain={captain} />
        {run ? (
          <div className="dr-se-summary">
            <p><strong>{user.name}</strong> played the <strong>{run.year}</strong> season in place of {model.teamName(run.teams.find((team) => team.user).key, run.year)}, captained by <strong>{model.players[captain].name}</strong>.</p>
            <button type="button" className="btn" onClick={onNew}><RotateCcw size={15} aria-hidden="true" />Draft a new team</button>
          </div>
        ) : (
          <form className="dr-stack" onSubmit={(event) => { event.preventDefault(); if (!blocked) simulate(); }}>
            <div className="dr-fields">
              <label className="dr-field">Season to play
                <select value={year} onChange={(event) => { const next = Number(event.target.value); patch({ year: next, slot: model.season(next).teams.includes(slot) ? slot : bottomTeam(model, next) }); }}>
                  {years.map((value) => <option key={value} value={value}>{value} · {model.season(value).teams.length} teams{model.season(value).partial ? " (partial)" : ""}</option>)}
                </select>
              </label>
              <label className="dr-field">Your XI takes the place of
                <select value={slot} onChange={(event) => patch({ slot: event.target.value })}>
                  {season.teams.map((key) => <option key={key} value={key}>{model.teamName(key, year)}</option>)}
                </select>
              </label>
              <label className="dr-field">Team name
                <input value={name} placeholder={DEFAULT_NAME} maxLength={24} onChange={(event) => onName(event.target.value)} />
              </label>
            </div>
            <p className="dr-se-format"><Crown size={14} aria-hidden="true" /><span>Captain <strong>{model.players[captain].name}</strong>, rated {xi.find((card) => card.pid === captain).rating.ovr}. <button type="button" className="text-button" onClick={onCaptain}>Change captain</button></span></p>
            <p className="dr-se-format"><Info size={14} aria-hidden="true" />{formatSummary(model, season.teams.length)} You play the real sides of {year}, each with its usual XI.</p>
            <div className="dr-se-strength-box">
              <span className="dr-se-kicker">How strong is your XI in this league?</span>
              <Strength model={model} client={client} year={year} slot={slot} ids={ids} />
            </div>
            <div className="dr-actions">
              <button type="submit" className="btn" disabled={blocked}>
                {busy ? <><Loader2 size={16} className="spin" aria-hidden="true" />Playing the season</> : <><Play size={15} aria-hidden="true" />Play the season</>}
              </button>
              <span className="dr-sub">One season per team: afterwards you draft a new XI from scratch.{oddsBusy && " The odds run is using the simulator; cancel it to start sooner."}</span>
            </div>
            <details className="dr-more">
              <summary>More options</summary>
              <div className="dr-field dr-se-seed-field">
                <label htmlFor="dr-se-seed">Seed <small>(the same seed replays the same season)</small></label>
                <div className="dr-se-seed">
                  <input id="dr-se-seed" value={seed} maxLength={24} spellCheck={false} onChange={(event) => patch({ seed: event.target.value })} />
                  <button type="button" className="square-button" aria-label="Re-roll seed" title="Re-roll seed" onClick={() => patch({ seed: randomSeed() })}><Dices size={16} aria-hidden="true" /></button>
                </div>
              </div>
            </details>
          </form>
        )}
      </section>

      {error && <div className="error-banner" role="alert">{error}<button type="button" className="text-button" onClick={() => simulate()}>Try again</button></div>}
      {run && <Results model={model} result={run} onOpen={setMatch} restored={restored} onNew={onNew} />}
      <details className="dr-more dr-more-odds">
        <summary>Title odds &amp; XI totals: simulate up to 1,000 seasons</summary>
        <Odds model={model} client={client} payload={payload} disabled={busy} onBusy={setOddsBusy}>
          {(data) => <Squad model={model} result={data} />}
        </Odds>
      </details>
      <Scorecard model={model} match={match} teams={run?.teams} onClose={() => setMatch(null)} />
    </div>
  );
}
