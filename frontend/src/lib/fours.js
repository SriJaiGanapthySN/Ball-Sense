export const FOURS_STORAGE_KEY = "ballsense-fours-v1";
export const emptyFoursRecord = (round = 1) => ({ round, games: {}, played: 0, won: 0, streak: 0, best: 0 });

export function loadFoursRecord(storage) {
  try {
    const saved = JSON.parse(storage.getItem(FOURS_STORAGE_KEY) || "null");
    if (saved && typeof saved === "object" && saved.games && typeof saved.games === "object") {
      const round = Number.isSafeInteger(saved.round) && saved.round > 0 ? saved.round : 1;
      return { ...emptyFoursRecord(), ...saved, round };
    }
  } catch { /* ignore */ }
  return emptyFoursRecord();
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

/** Order-free key for a set of four player ids, so the same four in any order count as one attempt. */
export const guessKey = (ids) => [...ids].sort().join(",");

export function recordFoursResult(record, number, { solvedGroups, misses, history, won, allGroups, guesses = [] }) {
  if (record.games[number]?.finished || number !== record.round) return record;
  const finished = won || misses >= 4;
  const nextGame = { solvedGroups, misses, history, finished, won, allGroups, guesses };
  const updated = { ...record, games: { ...record.games, [number]: nextGame } };
  if (!finished) return updated;
  updated.played = record.played + 1;
  if (won) {
    updated.won = record.won + 1;
    updated.streak = record.streak + 1;
    updated.best = Math.max(record.best, updated.streak);
  } else {
    updated.streak = 0;
  }
  delete updated.games[number - 30];
  return updated;
}

const TIER_SQUARES = ["🟨", "🟩", "🟦", "🟪"];

export function foursShareText(number, game, link, difficulty = "classic") {
  // Misses have no colours until the server reveals all four groups at the end.
  const tiers = new Map((game.allGroups || []).flatMap((group) => group.players.map(({ id }) => [String(id), group.tier])));
  const rows = (game.history || []).map((row, index) => {
    const guess = game.guesses?.[index];
    const colors = guess && tiers.size ? guess.split(",").map((id) => tiers.get(id)) : row;
    return colors.map((tier) => TIER_SQUARES[tier] ?? "⬜").join("");
  });
  return [`Ballsense Cricket Fours #${number} (${difficulty})`, ...rows, link].filter(Boolean).join("\n");
}

export function shuffleArray(items, random = Math.random) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

