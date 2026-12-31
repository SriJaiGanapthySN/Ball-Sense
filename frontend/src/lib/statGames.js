import seedrandom from "seedrandom";
import { int } from "./dreamFormat.js";
import { imgUrl } from "./dreamModel.js";
import data from "../../../data/ipl_stats.json" with { type: "json" };
import { shuffleArray } from "./fours.js";
import { bingoPreview } from "./siteLinks.js";
import { gameShare, roundSeed, scoreSquares } from "./gameShare.js";

export const STATS = {
  runs: "Runs", sixes: "Sixes", wickets: "Wickets", fours: "Fours",
  matches: "Matches", catches: "Catches", fifties: "Fifties", highest: "Highest score",
};
export const RANK_COUNT = 6;
const EXACT_POINTS = 10;

export const through = data.through;
export const players = data.players.map((p) => ({ ...p, img: imgUrl(p.img) }));
const regulars = players.filter((p) => p.matches >= 25);
const BAT_STATS = new Set(["runs", "sixes", "fours", "fifties", "highest"]);
const statPool = (stat) => BAT_STATS.has(stat) ? regulars.filter((p) => p.role !== "BOWL")
  : stat === "wickets" ? regulars.filter((p) => p.role === "BOWL" || p.role === "AR") : regulars;
export const clubs = data.clubs.map((club) => ({ ...club, fits: (player) => player.clubs.includes(club.id) }));
const milestones = data.milestones.map(([stat, minimum]) => ({
  stat, minimum, label: `${int(minimum)}+ ${stat === "highest" ? "in an innings" : STATS[stat].toLowerCase()}`,
  fits: (player) => player[stat] >= minimum,
}));

function randomStat(random) {
  const keys = Object.keys(STATS);
  return keys[Math.floor(random() * keys.length)];
}

/** A tied value would make either a locked rank or a higher/lower call ambiguous. */
export function statDeck(random = Math.random, selected) {
  const stat = selected ?? randomStat(random);
  if (!Object.hasOwn(STATS, stat)) throw new Error("Choose a valid IPL stat.");
  const seen = new Set();
  const deck = shuffleArray(statPool(stat), random).filter((p) => {
    if (!p[stat] || seen.has(p[stat])) return false;
    seen.add(p[stat]);
    return true;
  });
  if (deck.length < RANK_COUNT) throw new Error("Not enough distinct IPL scores for a ranking.");
  return { stat, deck };
}

export function statRound(mode, search, category) {
  const params = new URLSearchParams(search);
  const seed = roundSeed(params);
  const random = seedrandom(seed);
  if (mode === "stathunt") return { seed, questions: dealHunt(random) };
  // Choosing a surprise stat must not advance the shuffle used by the recipient.
  const stat = category ?? params.get("stat") ?? randomStat(Math.random);
  return { seed, ...statDeck(random, stat) };
}

/** Puts a player on a rank. Whoever held that rank takes the player's old rank, or goes back to the pool. */
export function placeRank(places, player, slot) {
  if (!Number.isInteger(slot) || slot < 0 || slot >= places.length) throw new RangeError("Choose a rank on the board.");
  const next = [...places];
  const from = places.indexOf(player);
  if (from >= 0) next[from] = places[slot];
  next[slot] = player;
  return next;
}

export function rankingResult(placed, stat) {
  const order = [...placed].sort((a, b) => b[stat] - a[stat]);
  const rows = order.map((player, index) => {
    const picked = placed.indexOf(player);
    const gap = Math.abs(index - picked);
    return { player, rank: index + 1, picked: picked + 1, points: gap === 0 ? EXACT_POINTS : gap === 1 ? 5 : 0 };
  });
  return { rows, score: rows.reduce((sum, row) => sum + row.points, 0), maxScore: rows.length * EXACT_POINTS };
}

const BINGO_LINES = [
  [0, 1, 2, 3], [4, 5, 6, 7], [8, 9, 10, 11], [12, 13, 14, 15],
  [0, 4, 8, 12], [1, 5, 9, 13], [2, 6, 10, 14], [3, 7, 11, 15],
  [0, 5, 10, 15], [3, 6, 9, 12],
];

export const bingoLines = (tiles) => BINGO_LINES.filter((line) => line.every((i) => tiles[i].player));

const playerIndex = new Map(players.map((player) => [player.id, player]));
export const playerById = (id) => playerIndex.get(id);

/** The clue for a tile dealt by an online bingo room ({club} or {stat, minimum}). */
export function bingoTile(tile) {
  return tile.club ? clubs.find((club) => club.id === tile.club)
    : milestones.find((clue) => clue.stat === tile.stat && clue.minimum === tile.minimum);
}

function drawBingo(tiles, deck, lives, message = "") {
  const finished = !lives || tiles.every((t) => t.player);
  const index = finished ? -1 : deck.findIndex((p) => tiles.some((t) => !t.player && t.fits(p)));
  if (!finished && index < 0) throw new Error("No player fits the remaining bingo tiles.");
  return { tiles, lives, message, player: finished ? null : deck[index], deck: deck.slice(index + 1) };
}

export function dealBingo(random = Math.random) {
  // Even after 15 placements and two misses, every open tile still has an unused answer.
  const eight = (clues) => shuffleArray(clues.filter((c) => regulars.filter(c.fits).length >= 18), random).slice(0, 8);
  const tiles = shuffleArray([...eight(clubs), ...eight(milestones)], random);
  if (tiles.length !== 16) throw new Error("Not enough IPL clues for a complete bingo card.");
  return drawBingo(tiles, shuffleArray(regulars, random), 3);
}

/** A shared card repeats the deal, not the sender's moves. New rounds get a new seed. */
export function bingoRound(location) {
  const seed = roundSeed(new URLSearchParams(location?.search), "card");
  const preview = bingoPreview(location?.pathname);
  return { ...dealBingo(seedrandom(seed)), seed, target: typeof preview === "number" ? preview : null };
}

export function bingoShare(location, { seed, board, lines, room }) {
  const share = { game: "bingo", settings: { card: seed }, room };
  if (!board) return gameShare(location, { ...share, text: "Play my Cricket Bingo card on Ballsense! Can you fill all 16 tiles?" });

  const filled = board.filter(Boolean).length;
  const gold = new Set(lines.flat());
  const squares = board.map((hit, i) => gold.has(i) ? "gold" : !!hit);
  const grid = [0, 4, 8, 12].map((start) => scoreSquares(squares.slice(start, start + 4)));
  const score = `Ballsense Cricket Bingo: ${filled}/16 - ${lines.length} ${lines.length === 1 ? "line" : "lines"}`;
  const challenge = filled === 16 ? "Can you match my full card?" : "Can you beat my score?";
  return gameShare(location, { ...share, result: filled, text: [score, ...grid, challenge].join("\n") });
}

export function playBingo({ tiles, deck, lives, player }, index) {
  const tile = tiles[index];
  if (!player || !tile || tile.player) throw new Error("Select an open bingo tile.");
  if (!tile.fits(player)) {
    const valid = tiles.find((t) => !t.player && t.fits(player));
    return drawBingo(tiles, deck, lives - 1, `Miss! ${player.name} fits ${valid.label}, not ${tile.label}.`);
  }
  const placed = tiles.map((t, i) => i === index ? { ...t, player } : t);
  return drawBingo(placed, deck, lives, `${player.name} claimed ${tile.label}.`);
}

export function dealHunt(random = Math.random) {
  const questions = [];
  for (const club of shuffleArray(clubs, random)) {
    const roster = players.filter(club.fits);
    for (const target of shuffleArray(milestones, random)) {
      const answers = roster.filter(target.fits);
      if (answers.length < 3) continue;
      questions.push({ club, target, answers });
      break;
    }
    if (questions.length === 6) return questions;
  }
  throw new Error("Not enough IPL combinations for a Stat Hunt round.");
}
