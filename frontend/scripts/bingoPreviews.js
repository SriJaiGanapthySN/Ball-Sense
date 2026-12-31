import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Resvg } from "@resvg/resvg-js";
import { BINGO_PREVIEWS, bingoPath, bingoPreview } from "../src/lib/siteLinks.js";

const logo = readFileSync(new URL("../public/ballsense.svg", import.meta.url), "utf8");
const font = createRequire(import.meta.url).resolve("@expo-google-fonts/big-shoulders/900Black/BigShoulders_900Black.ttf");
const imagePath = (preview) => `${bingoPath(preview)}preview.png`;

function artwork(preview) {
  const score = typeof preview === "number";
  const race = preview === "race";
  const headline = score ? `${preview}/16<tspan dx="18" font-size="68">TILES</tspan>` : race ? "JOIN MY RACE" : "PLAY MY CARD";
  const challenge = score ? (preview === 16 ? "CAN YOU MATCH MY SCORE?" : "CAN YOU BEAT MY SCORE?")
    : race ? "FIRST TO A LINE WINS" : "16 TILES. THREE LIVES.";
  const meter = Array.from({ length: 16 }, (_, i) =>
    `<rect x="${i * 35}" y="462" width="26" height="14" rx="7" fill="${!score || i < preview ? "#62e5a1" : "#2b5041"}"/>`).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
    <defs>
      <radialGradient id="lights" cx="20%" cy="45%" r="75%">
        <stop stop-color="#28654b"/><stop offset=".54" stop-color="#0b2b20"/><stop offset="1" stop-color="#04140e"/>
      </radialGradient>
      <pattern id="tiles" width="116" height="116" patternUnits="userSpaceOnUse">
        <rect x="6" y="6" width="104" height="104" rx="18" fill="#163e30" stroke="#4d8569" stroke-width="2"/>
      </pattern>
    </defs>
    <rect width="1200" height="630" fill="url(#lights)"/>
    <path d="M-100 570 540 -70M-100 760 730 -70" stroke="#c1ffd0" stroke-width="70" opacity=".035"/>
    <g transform="translate(268 315) rotate(-10)">
      <rect x="-232" y="-232" width="464" height="464" fill="url(#tiles)"/>
      <path d="M-201 173l19 19 35-39M147-175l19 19 35-39" stroke="#88f0b7" stroke-width="13" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="-162" y="-162" width="324" height="324" rx="78" fill="#09251c" stroke="#ffd36a" stroke-width="6"/>
      <g transform="translate(-160 -160) scale(5)">${logo}</g>
    </g>
    <g transform="translate(565 0)" font-family="Big Shoulders" font-weight="900" fill="#f7f6e5">
      <text y="108" font-size="62">Ball<tspan fill="#ffca54">sense</tspan></text>
      <text y="223" font-size="96">CRICKET BINGO</text>
      <text y="${score ? 403 : 377}" font-size="${score ? 192 : 98}" fill="#ffca54">${headline}</text>
      ${meter}
      <text y="563" font-size="50">${challenge}</text>
    </g>
  </svg>`;
  return new Resvg(svg, { font: { loadSystemFonts: false, fontFiles: [font] } }).render().asPng();
}

function sharePage(html, preview, origin) {
  const race = preview === "race";
  const title = race ? "Join my Cricket Bingo race" : preview === "play" ? "Play my Cricket Bingo card"
    : `I filled ${preview}/16 tiles in Cricket Bingo`;
  const challenge = preview === "play" ? "Can you fill all 16 tiles?" : preview === 16 ? "Can you match my full card?" : "Can you beat my score?";
  const description = race ? "Race your friends on Ballsense. First to complete a line wins!"
    : `${challenge} Match IPL players to clubs and milestones before three misses.`;
  const image = new URL(imagePath(preview), origin).href;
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
export function bingoPreviews() {
  let site;
  const images = new Map(BINGO_PREVIEWS.map((key) => [imagePath(key), () => artwork(key)]));
  images.set("/ballsense.png", () => new Resvg(logo, {
    font: { loadSystemFonts: false }, fitTo: { mode: "width", value: 180 },
  }).render().asPng());
  return {
    name: "bingo-previews",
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
      const preview = bingoPreview(originalUrl?.split("?")[0]);
      if (server && preview !== undefined) return sharePage(html, preview, site || server.resolvedUrls.local[0]);
    },
    generateBundle(_, bundle) {
      for (const preview of BINGO_PREVIEWS) {
        const source = sharePage(bundle["index.html"].source, preview, site || "http://localhost:4173");
        this.emitFile({ type: "asset", fileName: `${bingoPath(preview).slice(1)}index.html`, source });
      }
      for (const [path, render] of images) {
        this.emitFile({ type: "asset", fileName: path.slice(1), source: render() });
      }
    },
  };
}
