import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Resvg } from "@resvg/resvg-js";
import { GAME_LINKS, GAME_PREVIEWS } from "../src/lib/siteLinks.js";

const logo = readFileSync(new URL("../public/ballsense.svg", import.meta.url), "utf8");
const font = createRequire(import.meta.url).resolve("@expo-google-fonts/big-shoulders/900Black/BigShoulders_900Black.ttf");
const fonts = { font: { loadSystemFonts: false, fontFiles: [font] } };

const games = {
  bingo: ["Play my card", "16 tiles. Three lives.", "Match IPL players to clubs and milestones before three misses."],
  blind: ["Rank my six", "Can you get 60 points?", "Put six IPL players in order before the stats are revealed."],
  higherlower: ["Make a call", "Keep the streak alive", "Compare IPL records. One wrong call ends the streak."],
  stathunt: ["Six clues", "Can you solve them all?", "Find a player who fits both the club and the career milestone."],
  gap: ["Face my over", "Six real IPL balls", "Read the field and time your shots against real IPL deliveries."],
  guess: ["Who am I?", "One player. Eight tries.", "Use six clues to find the daily mystery cricketer."],
  fours: ["Find the link", "Four groups of four", "Connect 16 cricketers before you make four mistakes."],
  akinator: ["Fool the quiz", "Think of a cricketer", "Answer yes, no or unsure. Can Ballsense guess your player?"],
  chase: ["Bat now", "Can you finish the chase?", "Choose your shots in a 3D stadium and chase down the target."],
  handcricket: ["Play a match", "Pick a number from 1 to 6", "Bat and bowl against the computer or challenge a friend."],
  bookcricket: ["Open a page", "Every flip is a ball", "The last digit scores runs. A zero costs a wicket."],
  dream: ["Draft your XI", "Can you win the title?", "Spin, pick eleven players and simulate a full league season."],
  auction: ["Start bidding", "Build a winning XI", "Bid for an IPL squad and take your franchise through the season."],
  whatif: ["Run a chase", "One match. Two outcomes.", "Compare a change to the match situation across 10,000 simulated chases."],
};

const outcomes = {
  won: "I won!", lost: "I fell short", tied: "Match tied", abandoned: "Abandoned", p1: "Player 1 won", p2: "Player 2 won",
  found: "Player found", stumped: "I fooled it!", champions: "Champions!", season: "Season over",
  higher: "More wins", lower: "Fewer wins", same: "No change", century: "100+ streak", miss: "Out of tries",
};

function card({ game, result }) {
  const { title: name } = GAME_LINKS[game];
  const [play, prompt, description] = games[game];
  const base = { game, name, result, description, title: `Play ${name} on Ballsense`, headline: play, prompt };
  if (result === "play") return game === "bingo" ? { ...base, title: "Play my Cricket Bingo card" } : base;
  if (result === "race" || result === "invite") {
    const race = result === "race";
    return { ...base, title: `Join my ${name} ${race ? "race" : "room"}`, headline: race ? "Join my race" : "Join my room",
      prompt: race ? "First to a line wins" : game === "auction" ? "Bid against your friends" : "Ready for a duel?",
      description: race ? "Race your friends on Ballsense. First to complete a line wins!" : `Open the invite to play ${name} with me on Ballsense.` };
  }
  if (typeof result !== "number") {
    const headline = outcomes[result];
    return { ...base, title: `${name}: ${headline}`, headline, prompt: game === "guess" ? "Can you guess the player?" : prompt };
  }
  const [max, units] = {
    bingo: [16, "tiles"], blind: [60, "points"], stathunt: [6, "clues"], fours: [4, "groups"],
    guess: [8, result === 1 ? "guess" : "guesses"], gap: [36, result === 1 ? "run" : "runs"], higherlower: [null, "streak"],
  }[game];
  const headline = ["guess", "gap", "higherlower"].includes(game) ? String(result) : `${result}/${max}`;
  const perfect = game === "guess" ? result === 1 : result === max;
  const challenge = perfect ? "Can you match my score?" : "Can you beat my score?";
  const title = game === "guess" ? `I guessed the cricketer in ${headline} ${units}`
    : game === "bingo" ? `I filled ${headline} tiles in Cricket Bingo` : `${name}: ${headline} ${units}`;
  return { ...base, title, description: `${challenge} ${description}`, headline, units, prompt: challenge, score: result, max };
}

// Measure with the embedded typeface so long game titles and scores fit on every build machine.
const widths = new Map();
function width(text) {
  if (!widths.has(text)) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="150"><text y="100" font-family="Big Shoulders" font-weight="900" font-size="100">${text}</text></svg>`;
    widths.set(text, new Resvg(svg, fonts).getBBox().width / 100);
  }
  return widths.get(text);
}

const fit = (text, size, space = 550) => Math.min(size, Math.floor(space / width(text)));

function artwork(preview) {
  const { game, score, max } = preview;
  const title = preview.name.toUpperCase(), headline = preview.headline.toUpperCase(), challenge = preview.prompt.toUpperCase();
  const units = preview.units?.toUpperCase();
  const unitSize = 68;
  const size = units ? fit(headline, 192, 525 - width(units) * unitSize) : fit(headline, 125);
  const slots = { guess: 8, fours: 4, stathunt: 6, higherlower: 10 }[game] ?? 16;
  const lit = max ? Math.ceil(slots * score / max) : score ?? slots;
  const meter = Array.from({ length: slots }, (_, i) => {
    let color = i >= lit ? "#2b5041" : "#62e5a1";
    if (game === "guess" && (i < score - 1 || preview.result === "miss")) color = "#ff6654";
    return `<rect x="${i * 560 / slots}" y="462" width="${560 / slots - 9}" height="14" rx="7" fill="${color}"/>`;
  }).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
    <defs>
      <radialGradient id="lights" cx="20%" cy="45%" r="75%">
        <stop stop-color="#28654b"/><stop offset=".54" stop-color="#0b2b20"/><stop offset="1" stop-color="#04140e"/>
      </radialGradient>
      <linearGradient id="pitch">
        <stop stop-color="#164b35"/><stop offset=".52" stop-color="#09251b"/><stop offset="1" stop-color="#04140e"/>
      </linearGradient>
      <pattern id="tiles" width="116" height="116" patternUnits="userSpaceOnUse">
        <rect x="6" y="6" width="104" height="104" rx="18" fill="#163e30" stroke="#4d8569" stroke-width="2"/>
      </pattern>
    </defs>
    <rect width="1200" height="630" fill="url(#${game === "bingo" ? "lights" : "pitch"})"/>
    <path d="M-100 570 540 -70M-100 760 730 -70" stroke="#c1ffd0" stroke-width="70" opacity=".035"/>
    <g transform="translate(268 315) rotate(-10)">
      ${game === "bingo" ? `<rect x="-232" y="-232" width="464" height="464" fill="url(#tiles)"/>
      <path d="M-201 173l19 19 35-39M147-175l19 19 35-39" stroke="#88f0b7" stroke-width="13" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`
    : `<g fill="none" stroke="#66dba2">
        <circle r="237" stroke-width="3" opacity=".35"/>
        <circle r="219" stroke-width="12" stroke-dasharray="3 15" opacity=".56"/>
        <path d="M-236 0a236 236 0 0 1 236-236M236 0A236 236 0 0 1 0 236" stroke-width="7" stroke-linecap="round"/>
      </g>`}
      <rect x="-162" y="-162" width="324" height="324" rx="78" fill="#09251c" stroke="#ffd36a" stroke-width="6"/>
      <g transform="translate(-160 -160) scale(5)">${logo}</g>
    </g>
    <g transform="translate(565 0)" font-family="Big Shoulders" font-weight="900" fill="#f7f6e5">
      <text y="108" font-size="62">Ball<tspan fill="#ffca54">sense</tspan></text>
      <text y="223" font-size="${fit(title, 96)}">${title}</text>
      <text y="${units ? 403 : 377}" font-size="${size}" fill="#ffca54">${headline}${units ? `<tspan dx="18" font-size="${unitSize}">${units}</tspan>` : ""}</text>
      ${meter}
      <text y="563" font-size="${fit(challenge, 50)}">${challenge}</text>
    </g>
  </svg>`;
  return new Resvg(svg, fonts).render().asPng();
}

function sharePage(html, path, origin) {
  const { title, description } = card(GAME_PREVIEWS.get(path));
  const image = new URL(`${path}preview.png`, origin).href;
  return html.replace("<title>Ballsense</title>", `<title>${title} | Ballsense</title>
    <meta property="og:site_name" content="Ballsense" />
    <meta property="og:type" content="website" />
    <meta property="og:title" content="${title}" />
    <meta property="og:description" content="${description}" />
    <meta property="og:image" content="${image}" />
    <meta property="og:image:type" content="image/png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="${title}" />
    <meta name="twitter:card" content="summary_large_image" />`);
}

// Firebase serves these pages before the SPA rewrite. Seeds and room codes stay in the
// query for the game; neither the artwork nor the page needs personal data or an API call.
export function gamePreviews() {
  let site;
  const images = new Map();
  for (const [path, preview] of GAME_PREVIEWS) images.set(`${path}preview.png`, () => artwork(card(preview)));
  images.set("/ballsense.png", () => new Resvg(logo, {
    font: { loadSystemFonts: false }, fitTo: { mode: "width", value: 180 },
  }).render().asPng());
  return {
    name: "game-previews",
    enforce: "post",
    configResolved(config) { site = config.env.VITE_SITE_URL; },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const render = images.get(req.url.split("?")[0]);
        if (!render) return next();
        res.setHeader("Content-Type", "image/png");
        res.end(render());
      });
    },
    transformIndexHtml(html, { server, originalUrl }) {
      const path = originalUrl?.split("?")[0];
      if (server && GAME_PREVIEWS.has(path)) return sharePage(html, path, site || server.resolvedUrls.local[0]);
    },
    generateBundle(_, bundle) {
      for (const path of GAME_PREVIEWS.keys()) {
        const source = sharePage(bundle["index.html"].source, path, site || "http://localhost:4173");
        this.emitFile({ type: "asset", fileName: `${path.slice(1)}index.html`, source });
      }
      for (const [path, render] of images) {
        this.emitFile({ type: "asset", fileName: path.slice(1), source: render() });
      }
    },
  };
}
