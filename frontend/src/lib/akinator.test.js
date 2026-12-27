import test from 'node:test';
import assert from 'node:assert/strict';
import { closeMatches, nextQuestion } from './akinator.js';
import leaguePlayers from '../../../data/akinator_league_players.json' with { type: 'json' };
import stats from '../../../data/akinatorStats.json' with { type: 'json' };

test('current CSK players can be identified and have IPL stats', () => {
  for (const name of ['Kartik Sharma', 'Jamie Overton', 'Prashant Veer']) {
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

test('a rejected guess can recover Prashant Veer despite one disputed role clue', () => {
  const veer = leaguePlayers.find((player) => player.name === 'Prashant Veer');
  const answers = [
    { text: 'Is your player from India?', answer: true },
    { text: 'Are they a specialist batter, rather than a keeper or all-rounder?', answer: true },
    { text: 'Do they bat left-handed?', answer: true },
    { text: 'Have they played for Chennai Super Kings?', answer: true },
    { text: 'Do they bowl spin?', answer: null },
  ];
  const exact = { ...veer, role: 'Batter' };
  const unrelated = { ...veer, country: 'England' };
  assert.deepEqual(closeMatches([exact, veer, unrelated], answers), [veer]);
});

test('questions split candidates and do not repeat skipped clues', () => {
  const players = ['India', 'Australia', 'England', 'India'].map((country) => ({ country, role: 'Batter', clubs: [] }));
  const first = nextQuestion(players, []);
  assert.equal(first.matches.size, 2);
  assert.notEqual(nextQuestion(players, [first.text]).text, first.text);
  assert.equal(nextQuestion([...first.matches], []), null);
});