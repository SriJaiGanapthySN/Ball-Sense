export const GUESS_STORAGE_KEY = "ballsense-guess-player-v2";
const OLD_STORAGE_KEY = "ballsense-guess-player-v1";
const TOTALS = ["played", "won", "streak", "best", "lastWonDay", "distribution"];

const empty = () => ({ games: {}, played: 0, won: 0, streak: 0, best: 0, lastWonDay: null, distribution: {} });

export function previousDay(day) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

function read(storage, key) {
  try {
    const saved = JSON.parse(storage.getItem(key) || "null");
    return saved && typeof saved === "object" && saved.games && typeof saved.games === "object" ? saved : null;
  } catch {
    return null;
  }
}

/** The record kept in this browser. Totals from the old version of the game carry over; its games don't. */
export function loadGuessRecord(storage) {
  const saved = read(storage, GUESS_STORAGE_KEY);
  if (saved) return { ...empty(), ...saved };
  const old = read(storage, OLD_STORAGE_KEY);
  return old ? { ...empty(), ...Object.fromEntries(TOTALS.filter((key) => key in old).map((key) => [key, old[key]])) } : empty();
}

/** Record the server's verdict on a guess for `day`. A finished game updates the totals once. */
export function recordGuess(record, day, result) {
  const game = record.games[day] || { guesses: [], finished: false, won: false, answer: null };
  if (game.finished || game.guesses.some((guess) => guess.id === result.guess.id)) return record;
  const { id, name, country, photo } = result.guess;
  const next = { ...game, guesses: [...game.guesses, { id, name, country, photo, correct: result.correct, tiles: result.tiles }] };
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

/** The streak as it stands on `today`: a day without a win since the last one breaks it. */
export function currentStreak(record, today) {
  return record.lastWonDay === today || record.lastWonDay === previousDay(today) ? record.streak : 0;
}

const SQUARES = { hit: "🟩", near: "🟨", miss: "⬜" };

/** A spoiler-free result: one row of coloured squares per guess, like the tiles. */
export function shareText(number, game, maxGuesses, link) {
  const rows = game.guesses.map((guess) => (guess.tiles || []).map((tile) => SQUARES[tile.state] || SQUARES.miss).join(""));
  return [`Ballsense Guess the Player #${number} ${game.won ? game.guesses.length : "X"}/${maxGuesses}`, ...rows, link].filter(Boolean).join("\n");
}

export const fold = (text) => String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").trim();

/** Players matching what's typed: every typed word starts a word of the name ("rash kh" finds Rashid Khan),
 * full-name prefixes first. Players already guessed are left out. */
export function findPlayers(players, query, exclude = [], limit = 8) {
  const typed = fold(query);
  if (!typed) return [];
  const words = typed.split(/\s+/);
  const skip = new Set(exclude);
  const scored = [];
  for (const player of players) {
    if (skip.has(player.id)) continue;
    const name = fold(player.full ? `${player.name} ${player.full}` : player.name);
    const parts = name.split(/\s+/);
    if (!words.every((word) => parts.some((part) => part.startsWith(word)))) continue;
    scored.push([name.startsWith(typed) ? 0 : parts.some((part) => part.startsWith(typed)) ? 1 : 2, player]);
  }
  return scored.sort((a, b) => a[0] - b[0] || a[1].name.localeCompare(b[1].name)).slice(0, limit).map(([, player]) => player);
}

export const initials = (name) => String(name || "").split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join("");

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
