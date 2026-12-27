import reference from '../../../data/live_reference.json' with { type: 'json' };

export function competition(match) {
  const series = match.series || '';
  if (/women.*big bash|wbbl/i.test(series)) return null;
  if (/big bash|\bbbl\b/i.test(series)) return 'BBL';
  if (/indian premier|\bipl\b/i.test(series)) return 'IPL';
  if (/sa20/i.test(series)) return 'SA20';
  if (/women.*premier league|\bwpl\b/i.test(series)) return 'WPL';
  if (!match.international) return null;
  const gender = /women/i.test(`${series} ${match.name}`) ? 'Women' : 'Men';
  return `${gender} ${{ t20: 'T20I', odi: 'ODI', test: 'Test' }[match.match_type]}`;
}

export function mergeDeliveries(history, recent) {
  const rows = new Map();
  for (const ball of [...history, ...recent.slice().reverse()]) rows.set(`${ball.period}:${ball.id}`, ball);
  return [...rows.values()].sort((first, second) => first.period - second.period || first.sequence - second.sequence);
}

function chances(last, projected) {
  const overs = last.limit / 6;
  if (![20, 50].includes(overs) || !(last.legal >= 6)) return null;
  if (last.period === 2 && (last.legal >= last.limit || last.wickets >= 10)) return null;
  let bucket;
  if (last.period === 1 && projected != null) bucket = reference.chances[`${overs}:defend:${Math.floor(projected / 10)}`];
  if (last.period === 2 && last.required > 0 && last.remaining >= 6) {
    const rate = Math.round(last.required * 6 / last.remaining);
    if (rate > 20) return null;
    const key = `${overs}:${Math.round(last.remaining / 6)}:${Math.floor(last.wickets / 2)}:`;
    bucket = [rate - 1, rate, rate + 1].reduce(([wins, count], value) => {
      const [won, games] = reference.chances[key + value] || [0, 0];
      return [wins + won, count + games];
    }, [0, 0]);
  }
  return bucket?.[1] >= 20 ? { percent: Math.round(100 * bucket[0] / bucket[1]), games: bucket[1] } : null;
}

export function analyseInnings(balls, match) {
  const last = balls.at(-1);
  const league = competition(match);
  const record = reference.records[league];
  const overs = new Map(), matchups = new Map(), batting = new Map(), streaks = new Map();
  const highlights = new Set();
  const partnerships = [];
  let stand, boundaries = 0, dots = 0, legal = 0, consecutive = 0;
  for (const ball of balls) {
    const { batter, partner, bowling, over_number: number } = ball;
    const valid = !ball.is_wide && !ball.is_noball;
    const boundary = ball.bat_runs === 4 || ball.bat_runs === 6;
    if (valid) legal++;
    if (valid && !ball.runs) dots++;
    if (boundary) boundaries++;
    consecutive = boundary ? consecutive + 1 : 0;
    if (consecutive === 3) highlights.add(`${ball.over} · Three consecutive boundaries`);
    for (const text of ball.highlights || []) highlights.add(text);
    const over = overs.get(number) || { number, runs: 0, wickets: 0, balls: 0 };
    over.runs += ball.runs;
    over.balls += Number(valid);
    over.wickets += Number(ball.is_wicket);
    over.total = ball.total;
    over.complete = ball.complete;
    if (ball.complete && ball.over_runs != null) over.runs = Number(ball.over_runs);
    if (ball.complete && over.runs === 0) highlights.add(`Over ${number} · ${bowling || 'Bowler'} maiden`);
    overs.set(number, over);
    if (bowling) {
      const streak = ball.credited ? (streaks.get(bowling) || 0) + 1 : 0;
      streaks.set(bowling, streak);
      if (streak === 3) highlights.add(`${ball.over} · ${bowling} hat-trick`);
    }
    if (batter && bowling) {
      const key = `${batter} vs ${bowling}`;
      const duel = matchups.get(key) || { key, runs: 0, balls: 0, fours: 0, sixes: 0, outs: 0 };
      duel.runs += ball.bat_runs ?? 0;
      duel.balls += Number(!ball.is_wide);
      duel.fours += Number(ball.bat_runs === 4);
      duel.sixes += Number(ball.bat_runs === 6);
      duel.outs += Number(ball.credited);
      matchups.set(key, duel);
      batting.set(batter, (batting.get(batter) || 0) + (ball.bat_runs ?? 0));
    }
    if (!stand || (batter && !stand.players.has(batter)) || (partner && !stand.players.has(partner))) {
      stand = { players: new Map([batter, partner].filter(Boolean).map(name => [name, 0])), runs: 0, balls: 0 };
      partnerships.push(stand);
    }
    stand.runs += ball.runs;
    stand.balls += Number(valid);
    if (batter) stand.players.set(batter, stand.players.get(batter) + (ball.bat_runs ?? 0));
    if (ball.is_wicket) stand = null;
  }
  const rows = [...overs.values()];
  const completed = rows.filter(over => over.complete);
  const recent = completed.slice(-5);
  const previous = completed.slice(-10, -5);
  const sum = list => list.reduce((total, over) => total + over.runs, 0);
  const delta = previous.length === 5 ? sum(recent) - sum(previous) : null;
  const rate = last.legal > 0 && last.total != null ? last.total * 6 / last.legal : null;
  const projected = last.wickets >= 10 ? last.total : rate == null ? null : Math.round(rate * last.limit / 6);
  const partial = last.legal != null && legal !== Number(last.legal);
  const span = last.limit / 6;
  const power = league === 'BBL' ? 4 : span === 50 ? 10 : 6;
  const death = span === 50 ? 40 : 15;
  const phases = [20, 50].includes(span) ? [
    ['Opening powerplay', rows.filter(row => row.number <= power)],
    ['Middle', rows.filter(row => row.number > power && row.number <= death)],
    ['Death', rows.filter(row => row.number > death)],
  ].filter(([, list]) => list.length) : [];
  return { last, rows, rate, recent, delta, phases, partial, legal, dots, boundaries, deliveries: balls.length,
    partnerships, matchups: [...matchups.values()], highlights: [...highlights], league, record,
    best: Math.max(0, ...batting.values()), peak: rows.reduce((best, row) => row.runs > best.runs ? row : best),
    chance: chances(last, projected), projected };
}