export const GUESS_STORAGE_KEY = "ballsense-guess-player-v1";

const EMPTY = { games: {}, played: 0, won: 0, streak: 0, best: 0, lastWonDay: null, distribution: {} };

function previousDay(day) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

export function loadGuessRecord(storage) {
  try {
    const saved = JSON.parse(storage.getItem(GUESS_STORAGE_KEY) || "null");
    if (!saved || typeof saved !== "object" || typeof saved.games !== "object") return structuredClone(EMPTY);
    return { ...structuredClone(EMPTY), ...saved };
  } catch {
    return structuredClone(EMPTY);
  }
}

/** Record a guess for `day`. Wins and losses update totals once; a streak survives only consecutive daily wins. */
export function recordGuess(record, day, guess, result) {
  const game = record.games[day] || { guesses: [], finished: false, won: false, answer: null };
  if (game.finished) return record;
  const entry = { name: result.guess?.name || result.guess?.player || guess, key: result.guess?.player || guess, correct: result.correct, feedback: result.feedback || null, image: result.guess?.image_url || null };
  const next = { ...game, guesses: [...game.guesses, entry] };
  const updated = { ...record, games: { ...record.games, [day]: next } };
  if (!result.finished) return updated;
  next.finished = true;
  next.won = result.correct;
  next.answer = result.answer || null;
  updated.played = record.played + 1;
  if (result.correct) {
    updated.won = record.won + 1;
    updated.streak = record.lastWonDay === previousDay(day) ? record.streak + 1 : 1;
    updated.best = Math.max(record.best, updated.streak);
    updated.lastWonDay = day;
    updated.distribution = { ...record.distribution, [next.guesses.length]: (record.distribution[next.guesses.length] || 0) + 1 };
  } else {
    updated.streak = 0;
  }
  // Keep storage small: only the last 30 days of individual games.
  updated.games = Object.fromEntries(Object.entries(updated.games).sort(([a], [b]) => b.localeCompare(a)).slice(0, 30));
  return updated;
}

export function shareText(number, game, maxGuesses, link) {
  const marks = game.guesses.map((guess) => (guess.correct ? "🟩" : "🟥")).join("");
  return [`Ballsense Guess the Player #${number} ${game.won ? game.guesses.length : "X"}/${maxGuesses}`, marks, link].filter(Boolean).join("\n");
}

// India Standard Time is UTC+5:30 all year; a new player starts at midnight IST.
const IST_OFFSET_MS = 330 * 60 * 1000;

/** Today's puzzle day in India, e.g. "2026-12-26" from 18:30 UTC on the 25th. */
export function puzzleDay(now = new Date()) {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** Milliseconds until the next puzzle (00:00 India time). */
export function msUntilNextPuzzle(now = new Date()) {
  const india = new Date(now.getTime() + IST_OFFSET_MS);
  return Date.UTC(india.getUTCFullYear(), india.getUTCMonth(), india.getUTCDate() + 1) - IST_OFFSET_MS - now.getTime();
}

export function formatCountdown(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  return [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60].map((part) => String(part).padStart(2, "0")).join(":");
}

/** What the guesses so far prove about the answer: confirmed country/role and the tightest numeric bounds. */
export function deductions(guesses) {
  const known = { country: null, role: null, notCountries: [], notRoles: [], age: [null, null], debut: [null, null], runs: [null, null], wickets: [null, null], matches: [null, null] };
  for (const { feedback } of guesses) {
    if (!feedback) continue;
    if (feedback.country.match) known.country = feedback.country.value;
    else if (!known.notCountries.includes(feedback.country.value)) known.notCountries.push(feedback.country.value);
    if (feedback.role.match) known.role = feedback.role.value;
    else if (!known.notRoles.includes(feedback.role.value)) known.notRoles.push(feedback.role.value);
    for (const key of ["age", "debut", "runs", "wickets", "matches"]) {
      if (!feedback[key] || feedback[key].value == null) continue;
      const { value, direction } = feedback[key];
      const [low, high] = known[key];
      if (direction === "same") known[key] = [value, value];
      else if (direction === "higher" && (low == null || value >= low)) known[key] = [value + 1, high];
      else if (direction === "lower" && (high == null || value <= high)) known[key] = [low, value - 1];
    }
  }
  return known;
}
