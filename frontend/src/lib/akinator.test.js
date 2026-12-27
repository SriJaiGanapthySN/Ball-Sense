import test from 'node:test';
import assert from 'node:assert/strict';
import { nextQuestion } from './akinator.js';

test('questions split candidates and do not repeat skipped clues', () => {
  const players = ['India', 'Australia', 'England', 'India'].map((country) => ({ country, role: 'Batter', clubs: [] }));
  const first = nextQuestion(players, []);
  assert.equal(first.matches.size, 2);
  assert.notEqual(nextQuestion(players, [first.text]).text, first.text);
  assert.equal(nextQuestion([...first.matches], []), null);
});