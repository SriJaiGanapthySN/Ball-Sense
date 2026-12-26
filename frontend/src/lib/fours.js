import { puzzleDay } from "./guessPlayer.js";

export const FOURS_STORAGE_KEY = "ballsense-fours-v1";
const empty = () => ({ games: {}, played: 0, won: 0, streak: 0, best: 0, lastWonDay: null });

function previousDay(day) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

export function loadFoursRecord(storage) {
  try {
    const saved = JSON.parse(storage.getItem(FOURS_STORAGE_KEY) || "null");
    if (saved && typeof saved === "object" && saved.games && typeof saved.games === "object") {
      return { ...empty(), ...saved };
    }
  } catch { /* ignore */ }
  return empty();
}

export function splitPlayerName(name) {
  const parts = String(name || "").trim().split(/\s+/);
  if (parts.length <= 1) return { first: "", last: parts[0] || "" };
  // Keep particles like "de Villiers", "van der Dussen", "Al Hasan" with the surname
  const particles = new Set(["de", "du", "van", "der", "al", "ul", "ur", "bin", "da"]);
  let splitAt = parts.length - 1;
  while (splitAt > 1 && particles.has(parts[splitAt - 1].toLowerCase())) {
    splitAt -= 1;
  }
  return { first: parts.slice(0, splitAt).join(" "), last: parts.slice(splitAt).join(" ") };
}

export function recordFoursResult(record, day, { solvedGroups, misses, history, won, allGroups }) {
  const game = record.games[day] || { solvedGroups: [], misses: 0, history: [], finished: false, won: false, allGroups: null };
  if (game.finished) return record;
  const finished = won || misses >= 4;
  const nextGame = { solvedGroups, misses, history, finished, won, allGroups: allGroups || game.allGroups };
  const updated = { ...record, games: { ...record.games, [day]: nextGame } };
  if (!finished) return updated;
  updated.played = record.played + 1;
  if (won) {
    updated.won = record.won + 1;
    updated.streak = record.lastWonDay === previousDay(day) ? record.streak + 1 : 1;
    updated.best = Math.max(record.best, updated.streak);
    updated.lastWonDay = day;
  } else {
    updated.streak = 0;
  }
  updated.games = Object.fromEntries(Object.entries(updated.games).sort(([a], [b]) => b.localeCompare(a)).slice(0, 30));
  return updated;
}

const TIER_SQUARES = ["🟨", "🟩", "🟦", "🟪"];

export function foursShareText(number, game, link) {
  const rows = (game.history || []).map((row) => row.map((tier) => TIER_SQUARES[tier] ?? "⬜").join(""));
  return [`Ballsense Cricket Fours #${number}`, ...rows, link].filter(Boolean).join("\n");
}

export function shuffleArray(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function activeFoursStreak(record, now = new Date()) {
  const today = puzzleDay(now);
  return record.lastWonDay === today || record.lastWonDay === previousDay(today) ? record.streak : 0;
}
