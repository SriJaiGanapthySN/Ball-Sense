import test from 'node:test';
import assert from 'node:assert/strict';
import { analyseInnings, mergeDeliveries } from './liveAnalytics.js';

const match = { series: 'Big Bash League' };
const balls = [6, 6, 1, 6, 2, 6].map((runs, index) => ({ id: index, period: 1, sequence: index,
  over_number: 1, batter: index < 3 ? 'Green' : 'Sams', partner: index < 3 ? 'Sams' : 'Green', bowling: 'Stow',
  runs, bat_runs: runs, legal: index + 1, limit: 120, complete: index === 5, total: index === 5 ? 27 : null }));

test('over totals, contributions, archive comparison and live corrections', () => {
  const merged = mergeDeliveries(balls.slice(0, 5), [balls[5], balls[4]]);
  const result = analyseInnings(merged, match);
  assert.equal(result.peak.runs, 27);
  assert.equal(result.partnerships[0].players.get('Sams'), 14);
  assert.equal(result.matchups[0].sixes, 2);
  assert.equal(result.boundaries, 4);
  assert.equal(result.record.over, 32);
  assert.equal(result.partial, false);
  assert.equal(mergeDeliveries(balls, [{ ...balls[0], period: 2 }]).length, 7);
});

test('extras, credited wickets, incomplete history and chase samples', () => {
  const wide = { ...balls[0], runs: 1, bat_runs: 0, is_wide: true };
  const wicket = { ...balls[0], runs: 0, bat_runs: 0, is_wicket: true, credited: true };
  const result = analyseInnings([wide, wicket, wicket, { ...wicket, period: 2, legal: 60, remaining: 60, required: 80, wickets: 3 }], match);
  assert.equal(result.legal, 3);
  assert.equal(result.matchups[0].balls, 3);
  assert.equal(result.partial, true);
  assert.ok(result.highlights.some(text => text.includes('hat-trick')));
  assert.ok(result.chance.games >= 20);
  assert.equal(analyseInnings([wide], match).chance, null);
});

test('innings break estimates use actual totals including early all-outs', () => {
  const final = { ...balls[5], legal: 120, total: 176, wickets: 6 };
  const estimate = analyseInnings([final], match).chance;
  assert.ok(estimate.games >= 20);
  assert.deepEqual(analyseInnings([{ ...final, legal: 110, wickets: 10 }], match).chance, estimate);
  assert.equal(analyseInnings([{ ...final, period: 2 }], match).chance, null);
});