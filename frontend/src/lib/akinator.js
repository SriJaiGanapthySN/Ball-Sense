const roleQuestions = {
  Batter: 'Are they a specialist batter, rather than a keeper or all-rounder?',
  Bowler: 'Are they a specialist bowler, rather than an all-rounder?',
  Wicketkeeper: 'Are they a wicketkeeper or keeper-batter?',
  'All-rounder': 'Are they an all-rounder, including a bowling all-rounder?',
};

function playerClues(player) {
  const clues = [`Is your player from ${player.country}?`, roleQuestions[player.role],
    ...player.clubs.map((club) => `Have they played for ${club}?`)];
  if (player.bats === 'Left') clues.push('Do they bat left-handed?');
  if (player.kind) clues.push(`Do they bowl ${player.kind}?`);
  for (const year of [1985, 1990, 1995, 2000, 2005]) {
    if (player.born && Number(player.born.slice(0, 4)) < year) clues.push(`Were they born before ${year}?`);
  }
  return clues;
}

export function closeMatches(players, history) {
  const answers = history.filter((step) => step.text && step.answer != null);
  return players.filter((player) => {
    const clues = playerClues(player);
    return answers.filter(({ text, answer }) => clues.includes(text) !== answer).length === 1;
  });
}

export function nextQuestion(players, asked) {
  const groups = new Map();
  for (const player of players) {
    for (const clue of playerClues(player)) {
      if (!groups.has(clue)) groups.set(clue, new Set());
      groups.get(clue).add(player);
    }
  }
  let best = null;
  let score = 0;
  for (const [text, matches] of groups) {
    const split = Math.min(matches.size, players.length - matches.size);
    if (split > score && !asked.includes(text)) {
      best = { text, matches };
      score = split;
    }
  }
  return best;
}