import { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { getMatchInsights } from '../api.js';
import { analyseInnings, mergeDeliveries } from '../lib/liveAnalytics.js';

function Grid({ title, headings, rows }) {
  if (!rows.length) return null;
  return <section><h3>{title}</h3><div className="insight-scroll" tabIndex={0} aria-label={title}>
    <table><thead><tr>{headings.map(label => <th key={label}>{label}</th>)}</tr></thead>
      <tbody>{rows.map((row, index) => <tr key={index}>{row.map((value, column) => <td key={column}>{value ?? '–'}</td>)}</tr>)}</tbody>
    </table>
  </div></section>;
}

function MatchInfo({ data }) {
  return <>
    {Object.entries(data.squads).map(([team, players]) => <Grid key={team} title={team}
      headings={['Player', 'Role', 'Selection']}
      rows={[...players].sort((first, second) => Number(!!second.starter) - Number(!!first.starter)).map(player => [
        [player.name, player.captain && '(C)', player.keeper && '(WK)'].filter(Boolean).join(' '), player.role,
        player.subbedIn ? 'Sub in' : player.subbedOut ? 'Sub out' : player.starter ? 'Starter' : 'Squad',
      ])} />)}
    {data.debuts.length > 0 && <p>Debuts: {data.debuts.join(', ')}</p>}
    <Grid title="Innings leaders" headings={['Player', 'Team', 'Inn', 'Stat', 'Value']}
      rows={data.leaders.map(row => [row.name, row.team, row.period, row.stat, row.value])} />
    {data.tables.map((table, index) => {
      const headings = Object.keys(table.rows[0]).filter(key => table.rows.some(row => row[key] !== ''));
      return <Grid key={index} title={`${table.name || 'Series'} standings`} headings={headings} rows={table.rows.map(row => headings.map(key => row[key]))} />;
    })}
    {!!data.notes.length && <section><h3>Match notes</h3>{data.notes.map((note, index) => <p key={index}>{note}</p>)}</section>}
    {!!data.articles.length && <section><h3>News</h3>{data.articles.map(({ title, url }, index) => <p key={index}>{url ? <a href={url} target="_blank" rel="noreferrer">{title}</a> : title}</p>)}</section>}
    {!Object.keys(data.squads).length && !data.leaders.length && !data.tables.length && !data.notes.length && !data.articles.length && !data.debuts.length && <p>No additional match information published yet.</p>}
  </>;
}

function RunChart({ rows, cumulative }) {
  const Chart = cumulative ? LineChart : BarChart;
  return <section><h3>{cumulative ? 'Worm · cumulative runs' : 'Manhattan · runs per over'}</h3>
    <ResponsiveContainer width="100%" height={180}>
      <Chart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: -20 }}>
        <CartesianGrid vertical={false} /><XAxis dataKey="number" minTickGap={6} /><YAxis allowDecimals={false} />
        <Tooltip labelFormatter={value => `Over ${value}`} contentStyle={{ background: 'var(--surface)', borderColor: 'var(--line)' }} />
        {cumulative ? <Line dataKey="total" name="Runs" stroke="#f3bd58" strokeWidth={2} dot={false} isAnimationActive={false} /> :
          <Bar dataKey="runs" name="Runs" fill="#51ce97" radius={[3, 3, 0, 0]} isAnimationActive={false} />}
      </Chart>
    </ResponsiveContainer>
  </section>;
}

function summary(rows) {
  const runs = rows.reduce((sum, row) => sum + row.runs, 0);
  const balls = rows.reduce((sum, row) => sum + row.balls, 0);
  const wickets = rows.reduce((sum, row) => sum + row.wickets, 0);
  return [`${runs}/${wickets}`, balls ? (runs * 6 / balls).toFixed(2) : '–'];
}

function Analytics({ balls, match, live, snapshot }) {
  const stats = analyseInnings(balls, match);
  const { last, rate, record, recent, phases, chance, delta, peak } = stats;
  const chasing = last.target > 0 && last.remaining > 0 && last.required > 0;
  const projections = [...new Set([6, 10, 15, 20, 30, 40, last.limit / 6])].filter(over => over * 6 > last.legal && over * 6 <= last.limit);
  return <>
    {stats.partial && <p role="status">Partial innings: figures use available deliveries.</p>}
    <div className="insight-strip">
      <span>Run rate<b>{rate?.toFixed(2) ?? '–'}</b></span>
      <span>Dot balls<b>{stats.legal ? `${(100 * stats.dots / stats.legal).toFixed(1)}%` : '–'}</b></span>
      <span>Boundary balls<b>{(100 * stats.boundaries / stats.deliveries).toFixed(1)}%</b></span>
      {!!recent.length && <span>Last {recent.length} completed<b>{summary(recent)[0]}</b></span>}
    </div>
    {chasing && <p>{last.required} from {last.remaining} balls · Required rate <strong>{(last.required * 6 / last.remaining).toFixed(2)}</strong></p>}
    {snapshot && <>
      <Grid title="Last delivery · batting" headings={['Batter', 'R', 'B', '4s', '6s', 'SR']}
        rows={[snapshot.striker, snapshot.non_striker].filter(Boolean).map(player => [player.name, player.runs, player.balls, player.fours, player.sixes, player.balls && player.runs != null ? (100 * player.runs / player.balls).toFixed(1) : '–'])} />
      <Grid title="Current & previous bowler" headings={['Bowler', 'O', 'M', 'R', 'W', 'Econ']}
        rows={[snapshot.bowler, snapshot.previous_bowler].filter(Boolean).map(player => {
          const legal = Math.floor(player.overs) * 6 + Math.round((player.overs % 1) * 10);
          return [player.name, player.overs, player.maidens, player.runs, player.wickets, legal && player.runs != null ? (player.runs * 6 / legal).toFixed(2) : '–'];
        })} />
    </>}
    {live && chance && <section><h3>{last.team} win estimate · {chance.percent}%</h3>
      <meter min="0" max="100" value={chance.percent} aria-label="Estimated win percentage" />
      <small>Cricsheet · {chance.games} comparable {last.limit / 6}-over matches by {last.period === 1 ? 'projected first-innings total' : 'overs left, wickets and required rate'}. Not adjusted for teams or venue.</small>
    </section>}
    {live && rate != null && last.period === 1 && last.wickets < 10 && <Grid title="Projected at current rate" headings={['Overs', 'Runs']} rows={projections.map(over => [over, Math.round(over * rate)])} />}
    <RunChart rows={stats.rows} /><RunChart rows={stats.rows} cumulative />
    <section><h3>Momentum</h3>
      <p>Highest scoring over: {peak.number} · {peak.runs} runs{!peak.complete && ' (in progress)'}</p>
      {delta != null && <p>Last five vs previous five: {delta > 0 ? '+' : ''}{delta} runs</p>}
      {stats.rows.filter(row => row.wickets >= 2).map(row => <p key={row.number}>Over {row.number} · {row.wickets} wickets for {row.runs} runs</p>)}
    </section>
    <Grid title="Phases" headings={['Phase', 'Overs', 'Score', 'Run rate']} rows={phases.map(([name, list]) => [name, `${list[0].number}–${list.at(-1).number}`, ...summary(list)])} />
    <Grid title="Partnerships" headings={['Batters · runs', 'Total', 'Balls']} rows={stats.partnerships.slice().reverse().map(stand => [
      [...stand.players].map(([name, runs]) => `${name} ${runs}`).join(' + '), stand.runs, stand.balls,
    ])} />
    <Grid title="Batter vs bowler" headings={['Matchup', 'R', 'B', '4s', '6s', 'Out']} rows={stats.matchups.map(row => [row.key, row.runs, row.balls, row.fours, row.sixes, row.outs])} />
    {stats.highlights.length > 0 && <section><h3>Milestones & commentary</h3>{stats.highlights.map(text => <p key={text}>{text}</p>)}</section>}
    {record && <section><Grid title={`${stats.league} · Cricsheet comparison`} headings={['High', 'This innings', 'Archive']}
      rows={[["Team", last.total, record.total], ["Over", peak.runs, record.over], ["Batter", stats.best, record.batter]]} />
      <small>{record.matches} matches · {record.first} to {record.last}</small></section>}
  </>;
}

export default function MatchInsights({ detail, view, live, BallByBall }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [selected, select] = useState(null);
  const [retry, setRetry] = useState(0);
  const { match } = detail;
  useEffect(() => {
    const controller = new AbortController();
    let timer;
    async function load() {
      try {
        const result = await getMatchInsights(match.league_id, match.id, controller.signal);
        if (!controller.signal.aborted) { setData(result); setError(''); }
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure.message);
      } finally {
        if (live && !controller.signal.aborted) timer = setTimeout(load, 60000);
      }
    }
    load();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [match.id, match.league_id, retry, live]);
  const balls = mergeDeliveries(data?.history || [], detail.balls);
  const periods = [...new Set(balls.map(ball => ball.period))];
  const period = selected ?? periods.at(-1);
  const innings = balls.filter(ball => ball.period === period);
  return <div className="match-insights">
    {error && <p role="alert">{error} <button className="text-button" onClick={() => setRetry(retry + 1)}>Retry</button></p>}
    {!data && !error && <p role="status">Loading match details...</p>}
    {view === 'info' ? data && <MatchInfo data={data} /> : <>
      {data?.incomplete && <p role="status">Some older deliveries are unavailable.</p>}
      {periods.length > 1 && <div className="segmented-control innings-tabs" aria-label="Innings">
        {periods.map(value => <button key={value} aria-pressed={period === value} className={period === value ? 'selected' : ''} onClick={() => select(value)}>{value}. {balls.find(ball => ball.period === value).team}</button>)}
      </div>}
      {!innings.length ? data && <p>No deliveries published yet.</p> : view === 'history' ? <BallByBall balls={innings.slice().reverse()} live={live} /> :
        <Analytics balls={innings} match={match} live={live && period === periods.at(-1)} snapshot={period === detail.balls[0]?.period ? detail.last_delivery : null} />}
    </>}
  </div>;
}