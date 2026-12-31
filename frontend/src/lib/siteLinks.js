// Every page has its own address (?tab=guess), so shared links open the right page.

// Only public game settings belong in a challenge link. Room codes are added separately for invites.
const scores = (max, step = 1) => Array.from({ length: max / step + 1 }, (_, i) => i * step);
const fixture = ["you", "computer", "venue"];
export const GAME_LINKS = {
  bingo: { title: "Cricket Bingo", results: ["race", ...scores(16)], settings: ["card"] },
  blind: { title: "Stat Ranking", slug: "stat-ranking", results: scores(60, 5), settings: ["seed", "stat"] },
  higherlower: { title: "Higher or Lower", slug: "higher-lower", results: [...scores(99), "century"], settings: ["seed", "stat"] },
  stathunt: { title: "Stat Hunt", slug: "stat-hunt", results: scores(6), settings: ["seed"] },
  gap: { title: "Find the Gap", slug: "find-the-gap", results: scores(36), settings: ["seed", "mode", "level"] },
  guess: { title: "Guess the Player", results: [...scores(8).slice(1), "miss"] },
  fours: { title: "Cricket Fours", results: scores(4), settings: ["round", "level"] },
  akinator: { title: "Cricket Akinator", results: ["found", "stumped"] },
  chase: { title: "Chase Challenge", results: ["won", "lost"], settings: ["scenario", ...fixture] },
  handcricket: { title: "Hand Cricket", slug: "hand-cricket", results: ["won", "lost", "tied", "abandoned", "invite"], settings: [...fixture, "overs", "wickets"] },
  bookcricket: { title: "Book Cricket", slug: "book-cricket", results: ["won", "lost", "tied", "p1", "p2"], settings: ["book", "overs", "wickets", "mode", "first"] },
  dream: { title: "Dream XI Season Sim", slug: "dream-xi", results: ["champions", "season"], settings: ["league"] },
  auction: { title: "IPL Auction", results: ["champions", "season", "invite"], settings: ["year"] },
  whatif: { title: "What If Lab", slug: "what-if", results: ["higher", "lower", "same"], settings: ["team", "opponent", "format", "overs", "target", "runs", "wickets", "balls", "add", "loss", "extra", "approach", "pitch"] },
};

const gamePath = (game, result) => `/${GAME_LINKS[game].slug || game}/${result}/`;
export const GAME_PREVIEWS = new Map();
for (const [game, { results }] of Object.entries(GAME_LINKS)) {
  for (const result of ["play", ...results]) GAME_PREVIEWS.set(gamePath(game, result), { game, result });
}

export function bingoPreview(pathname) {
  const preview = GAME_PREVIEWS.get(pathname);
  return preview?.game === "bingo" ? preview.result : undefined;
}

export function gameLink(location, game, result = "play", settings = {}) {
  const path = gamePath(game, result);
  if (!GAME_PREVIEWS.has(path)) throw new RangeError(`Unknown ${game} result: ${result}`);
  const url = new URL(path, location.href);
  for (const key of GAME_LINKS[game].settings ?? []) {
    if (settings[key] != null && settings[key] !== "") url.searchParams.set(key, settings[key]);
  }
  return url.href;
}

/** A link to a Ballsense page on this site, without any other query (an invite's ?room=) or #fragment. */
export function pageLink(location, tab) {
  const url = new URL(location.href);
  if (GAME_PREVIEWS.has(url.pathname)) url.pathname = "/";
  url.search = "";
  url.hash = "";
  if (tab && tab !== "home") url.searchParams.set("tab", tab);
  return url.href;
}

/** The page a link asks for, if `pages` has it. */
export function linkedTab(search, pages, pathname) {
  const tab = GAME_PREVIEWS.get(pathname)?.game ?? new URLSearchParams(search).get("tab");
  return tab && Object.hasOwn(pages, tab) ? tab : null;
}
