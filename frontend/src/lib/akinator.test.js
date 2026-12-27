import test from 'node:test';
import assert from 'node:assert/strict';
import { nextQuestion } from './akinator.js';
import leaguePlayers from '../../../data/akinator_league_players.json' with { type: 'json' };
import stats from '../../../data/akinatorStats.json' with { type: 'json' };

test('current CSK players can be identified and have IPL stats', () => {
  for (const name of ['Kartik Sharma', 'Jamie Overton']) {
    let remaining = leaguePlayers;
    const target = remaining.find((player) => player.name === name);
    assert.ok(target.clubs.includes('Chennai Super Kings'));
    assert.ok(stats[target.id].IPL.matches > 0);
    const asked = [];
    while (remaining.length > 1) {
      const question = nextQuestion(remaining, asked);
      assert.ok(question?.text);
      asked.push(question.text);
      remaining = remaining.filter((player) => question.matches.has(player) === question.matches.has(target));
    }
    assert.equal(remaining[0].name, name);
  }
});

test('questions split candidates and do not repeat skipped clues', () => {
  const players = ['India', 'Australia', 'England', 'India'].map((country) => ({ country, role: 'Batter', clubs: [] }));
  const first = nextQuestion(players, []);
  assert.equal(first.matches.size, 2);
  assert.notEqual(nextQuestion(players, [first.text]).text, first.text);
  assert.equal(nextQuestion([...first.matches], []), null);
});