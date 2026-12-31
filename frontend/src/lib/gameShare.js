import { roomInviteUrl } from "./handMultiplayer.js";
import { GAME_LINKS, gameLink } from "./siteLinks.js";

export function roundSeed(params, key = "seed") {
  const seed = params.get(key) ?? Math.floor(Math.random() * 2 ** 32).toString(36);
  if (!/^[a-z0-9]{1,7}$/.test(seed)) {
    throw new Error(`Invalid ${key === "card" ? "Bingo card" : "round"} link. Try again for a fresh round.`);
  }
  return seed;
}

export function sharedSettings(search, choices) {
  const params = new URLSearchParams(search);
  const settings = {};
  for (const [key, values] of Object.entries(choices)) {
    if (!params.has(key)) continue;
    const value = values.find((option) => String(option) === params.get(key));
    if (value === undefined) return { warning: "Invalid shared settings. Using the default game setup." };
    settings[key] = value;
  }
  return settings;
}

export function gameShare(location, { game, result = "play", settings, text, room }) {
  const { title } = GAME_LINKS[game];
  if (room) {
    const path = gameLink(location, game, game === "bingo" ? "race" : "invite");
    const url = roomInviteUrl(new URL(path), room);
    const invite = game === "bingo" ? "Cricket Bingo race on Ballsense! First line wins." : `${title} room on Ballsense!`;
    return { url, text: `Join my ${invite}\nRoom ${room}\n${url}` };
  }
  const url = gameLink(location, game, result, settings);
  return { url, text: `${text ?? `Play ${title} on Ballsense!`}\n${url}` };
}

export function matchShare(context, seat = "you") {
  const { scores, result, superOver, mode } = context;
  const other = scores.opponent ? "opponent" : seat === "you" ? "computer" : "you";
  const game = scores.opponent ? "bookcricket" : "handcricket";
  const outcome = result.reason === "abandoned" ? "abandoned" : result.winner === "tie" ? "tied"
    : mode === "local" ? (result.winner === "you" ? "p1" : "p2") : result.winner === seat ? "won" : "lost";
  const label = { won: "I won", lost: "I lost", tied: "Match tied", abandoned: "Match abandoned", p1: "Player 1 won", p2: "Player 2 won" };
  const score = (side) => `${scores[side].runs}/${scores[side].wickets}`;
  const stage = superOver ? `Super Over ${superOver}` : `${context.overs} over${context.overs === 1 ? "" : "s"}`;
  const text = `Ballsense ${GAME_LINKS[game].title}: ${label[outcome]}!\n${stage}: ${score(seat)} vs ${score(other)}\nYour turn at the crease.`;
  return { game, result: outcome, text };
}

export function scoreSquares(hits) {
  return hits.map((hit) => hit === "gold" ? "\u{1F7E8}" : hit ? "\u{1F7E9}" : "\u2B1B").join("");
}
