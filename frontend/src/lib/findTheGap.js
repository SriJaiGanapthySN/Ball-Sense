import data from "../../../data/ipl_deliveries.json" with { type: "json" };
import { imgUrl } from "./dreamModel.js";
import { shuffleArray } from "./fours.js";

export const BALLS = 6;
export const PURE = 0.72;
const POSITIONS = {
  slip: [160, 0.26], gully: [122, 0.34], point: [96, 0.46], cover: [62, 0.46], extraCover: [42, 0.46], midOff: [16, 0.46],
  midOn: [-16, 0.46], midwicket: [-58, 0.46], squareLeg: [-96, 0.46], shortFine: [-150, 0.36],
  thirdMan: [150, 0.92], deepPoint: [98, 0.93], deepCover: [62, 0.93], longOff: [14, 0.94], longOn: [-14, 0.94],
  cowCorner: [-38, 0.93], deepMidwicket: [-60, 0.93], deepSquare: [-96, 0.93], fineLeg: [-152, 0.92],
};
// Nine fielders besides the bowler and keeper. Powerplay sets keep at most two outside the ring, the rest five.
const FIELDS = {
  powerplay: {
    pace: [["slip", "point", "cover", "midOff", "midOn", "midwicket", "squareLeg", "thirdMan", "fineLeg"],
      ["slip", "gully", "point", "extraCover", "midOff", "midOn", "squareLeg", "thirdMan", "deepSquare"]],
    spin: [["slip", "point", "cover", "midOff", "midOn", "midwicket", "squareLeg", "longOn", "deepMidwicket"],
      ["point", "cover", "extraCover", "midOff", "midOn", "midwicket", "shortFine", "longOff", "deepSquare"]],
  },
  middle: {
    pace: [["point", "cover", "midOff", "midOn", "deepPoint", "longOff", "longOn", "deepMidwicket", "fineLeg"],
      ["cover", "midOff", "midOn", "squareLeg", "thirdMan", "deepCover", "longOn", "deepMidwicket", "fineLeg"]],
    spin: [["point", "cover", "midOff", "midOn", "deepCover", "longOff", "longOn", "deepMidwicket", "deepSquare"],
      ["point", "extraCover", "midOn", "midwicket", "deepPoint", "longOff", "cowCorner", "deepMidwicket", "deepSquare"]],
  },
  death: {
    pace: [["point", "cover", "midOff", "midwicket", "thirdMan", "deepCover", "longOn", "deepMidwicket", "fineLeg"],
      ["point", "extraCover", "midOn", "shortFine", "deepPoint", "longOff", "cowCorner", "deepSquare", "fineLeg"]],
    spin: [["point", "cover", "midOff", "midOn", "deepCover", "longOff", "longOn", "cowCorner", "deepSquare"],
      ["extraCover", "midOff", "midOn", "squareLeg", "deepPoint", "longOff", "cowCorner", "deepMidwicket", "deepSquare"]],
  },
};
const NAMES = {
  slip: "slip", gully: "gully", point: "point", cover: "cover", extraCover: "extra cover", midOff: "mid-off", midOn: "mid-on",
  midwicket: "midwicket", squareLeg: "square leg", shortFine: "short fine leg", thirdMan: "third man", deepPoint: "deep point",
  deepCover: "deep cover", longOff: "long-off", longOn: "long-on", cowCorner: "cow corner", deepMidwicket: "deep midwicket",
  deepSquare: "deep square leg", fineLeg: "fine leg", bowler: "the bowler", keeper: "the keeper",
};

const people = Object.fromEntries(Object.entries(data.players).map(([id, p]) => [id, { id, name: p.n, hand: p.h || "R", style: p.bs || "", img: imgUrl(p.img) }]));
const balls = data.balls.map((row) => Object.fromEntries(data.fields.map((field, i) => [field, row[i]])));

export function pace(style) {
  const text = style.toLowerCase();
  return /break|orthodox|spin|slow|chinaman|googly/.test(text) ? "spin" : text.includes("fast") && !text.includes("medium") ? "fast" : "medium";
}

/** Screen position of a field spot: batter in the middle, bowler up the screen, off side to the right of a right-hander. */
export function spot(angle, distance, side = 1) {
  const radians = angle * Math.PI / 180;
  return { x: Math.sin(radians) * distance * side, y: -Math.cos(radians) * distance };
}

export function setField(ball, random = Math.random) {
  const phase = ball.over <= 6 ? "powerplay" : ball.over >= 17 ? "death" : "middle";
  const options = FIELDS[phase][ball.kind === "spin" ? "spin" : "pace"];
  const side = ball.batter.hand === "L" ? -1 : 1;
  const place = (key, angle, distance) => ({ key, name: NAMES[key], deep: distance > 0.7, ...spot(angle, distance, side) });
  return [
    place("bowler", 0, 0.34), place("keeper", 180, 0.16),
    ...options[Math.floor(random() * options.length)].map((key) => {
      const [angle, distance] = POSITIONS[key];
      return place(key, angle + (random() - 0.5) * 12, distance);
    }),
  ];
}

/** Six real deliveries, each with a field set for its phase, bowler type and batting hand. */
export function dealOver(random = Math.random) {
  return shuffleArray(balls, random).slice(0, BALLS).map((real) => {
    const bowler = people[real.bowler], batter = people[real.batter];
    const ball = { ...real, bowler, batter, kind: pace(bowler.style) };
    return { ...ball, field: setField(ball, random), window: ball.kind === "spin" ? 0.1 : ball.kind === "fast" ? 0.065 : 0.08 };
  });
}

const gapTo = (aim, fielder) => Math.abs(((Math.atan2(fielder.x, -fielder.y) * 180 / Math.PI - aim + 540) % 360) - 180);
const nearest = (field, aim, test) => field.filter(test).map((f) => ({ f, gap: gapTo(aim, f) })).sort((a, b) => a.gap - b.gap)[0];

/**
 * The result of a shot aimed at `aim` degrees (screen angle, 0 = straight back past the bowler, clockwise) and played
 * at `timing` (0-1 along the meter, null if the batter never swung).
 */
export function playShot(ball, aim, timing, random = Math.random) {
  const miss = timing === null ? Infinity : Math.abs(timing - PURE);
  const end = (distance) => ({ ...spot(aim, distance), quality });
  let quality;
  if (miss === Infinity) {
    quality = "left";
    return ["bowled", "lbw"].includes(ball.out)
      ? { runs: 0, out: ball.out, text: `Beaten! ${ball.out === "lbw" ? "Trapped lbw" : "Bowled"}, just like the real thing.`, quality }
      : { runs: 0, out: "", text: "Left alone. Dot ball.", quality };
  }
  if (miss >= ball.window * 2.2) {
    quality = timing < PURE ? "early" : "late";
    if (quality === "late") {
      const edge = ball.field.find((f) => f.key === "slip") || ball.field.find((f) => f.key === "keeper");
      return ball.kind !== "spin" && random() < 0.5
        ? { runs: 0, out: "caught", text: `Late! Edged and caught by ${edge.name}.`, quality, path: { x: edge.x, y: edge.y } }
        : { runs: 1, out: "", text: "Late. Thick edge for a single.", quality, path: spot(150, 0.6, ball.batter.hand === "L" ? -1 : 1) };
    }
    const catcher = nearest(ball.field, aim, (f) => !f.deep && f.key !== "keeper");
    return catcher && catcher.gap < 22
      ? { runs: 0, out: "caught", text: `Too early! Chipped straight to ${catcher.f.name}.`, quality, path: { x: catcher.f.x, y: catcher.f.y } }
      : { runs: 1, out: "", text: "Too early. A leading edge drops safe for one.", quality, path: end(0.42) };
  }
  quality = miss < ball.window * 0.3 ? "pure" : miss < ball.window ? "sweet" : "solid";
  if (quality === "pure") {
    const deep = nearest(ball.field, aim, (f) => f.deep);
    return deep && deep.gap < 4
      ? { runs: 0, out: "caught", text: `Middled, but caught on the rope at ${deep.f.name}!`, quality, path: { x: deep.f.x, y: deep.f.y } }
      : { runs: 6, out: "", text: "Pure! Out of the ground for SIX.", quality, path: end(1.15) };
  }
  const ring = nearest(ball.field, aim, (f) => !f.deep);
  const deep = nearest(ball.field, aim, (f) => f.deep);
  const ringReach = quality === "sweet" ? 8 : 14;
  if (ring && ring.gap < ringReach) {
    return { runs: ring.gap < ringReach / 2 ? 0 : 1, out: "", text: `Stopped by ${ring.f.name}.`, quality, path: { x: ring.f.x, y: ring.f.y } };
  }
  if (deep && deep.gap < 14) {
    return { runs: deep.gap < 7 ? 1 : 2, out: "", text: `Into the deep. ${deep.f.name} cuts it off.`, quality, path: { x: deep.f.x, y: deep.f.y } };
  }
  return { runs: 4, out: "", text: "Found the gap! FOUR.", quality, path: end(1.02) };
}

/** What really happened on this ball, in one line. */
export function realOutcome(ball) {
  const who = ball.batter.name;
  if (ball.out) return `${who} was out ${ball.out === "caught" ? `caught${ball.fielder ? ` by ${ball.fielder}` : ""}` : ball.out}.`;
  return ball.runs ? `${who} scored ${ball.runs === 6 ? "a six" : ball.runs === 4 ? "a four" : `${ball.runs} ${ball.runs === 1 ? "run" : "runs"}`}.` : `${who} played a dot ball.`;
}
