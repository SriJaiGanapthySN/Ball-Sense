import seedrandom from "seedrandom";
import data from "../../../data/ipl_deliveries.json" with { type: "json" };
import { imgUrl } from "./dreamModel.js";
import { shuffleArray } from "./fours.js";
import { roundSeed } from "./gameShare.js";

export const BALLS = 6;
export const PURE = 0.72;
export const LEVELS = { easy: { label: "Easy", window: 1.35, speed: 1.25 }, normal: { label: "Normal", window: 1, speed: 1 }, hard: { label: "Hard", window: 0.72, speed: 0.85 } };
export const SHOTS = {
  defend: { label: "Defend", hint: "Safe. Rarely scores." },
  ground: { label: "Ground", hint: "Beats the ring through gaps. Can't be caught unless mistimed." },
  lofted: { label: "Lofted", hint: "Clears the ring. Six if pure, but deep fielders lurk." },
};
// Where each length can be hit well, in degrees from straight (positive = the batter's off side).
export const LENGTHS = {
  yorker: { label: "Yorker", y: -0.03, arcs: [[-22, 22]], tip: "Only straight bats survive. Lofting it is a big risk." },
  full: { label: "Full", y: -0.09, arcs: [[-50, 65]], tip: "Drive it: straight, cover or mid-on." },
  good: { label: "Good length", y: -0.16, arcs: [[60, 115], [-105, -40]], tip: "Work it square: cut, punch or flick." },
  short: { label: "Short", y: -0.25, arcs: [[75, 125], [-155, -60]], tip: "Pull or cut it square." },
};
const LINES = ["outside off", "off stump", "middle", "leg stump"];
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
const COMMENTARY = {
  six: ["That's huge! Into the stands.", "Picked up and deposited over the rope!", "Clean as a whistle. Maximum!"],
  four: ["Pierced the field. Four!", "No need to run for that one.", "Threaded the needle to the rope!"],
  caught: ["In the air... and taken!", "Straight down the fielder's throat.", "Went for it and holed out!"],
  bowled: ["Timber! The stumps are rattled.", "Through the gate. Gone!"],
  lbw: ["Big appeal... and the finger goes up!"],
  runs: ["Good running between the wickets.", "Worked away and they scamper through.", "Placed nicely for a couple."],
  dot: ["Dot ball. The bowler wins that one.", "Well fielded, no run.", "Watchful. Nothing doing."],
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

const screenAngle = (f) => Math.atan2(f.x, -f.y) * 180 / Math.PI;
export const angleGap = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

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

function pickLength(real, random) {
  const weights = real.out ? { yorker: 3, good: 4, full: 2, short: 1 }
    : real.runs >= 4 ? { yorker: 0.5, good: 2, full: 4, short: 3.5 } : { yorker: 1.5, good: 5, full: 2, short: 1.5 };
  if (real.over >= 17) weights.yorker += 1.5;
  let roll = random() * Object.values(weights).reduce((a, b) => a + b, 0);
  return Object.keys(weights).find((key) => (roll -= weights[key]) < 0) || "good";
}

function prepare(real, random) {
  const bowler = people[real.bowler], batter = people[real.batter];
  const ball = { ...real, bowler, batter, kind: pace(bowler.style), side: batter.hand === "L" ? -1 : 1 };
  return { ...ball, length: pickLength(real, random), line: LINES[Math.floor(random() * LINES.length)], field: setField(ball, random) };
}

/** Six random real deliveries. */
export function dealOver(random = Math.random) {
  return { mode: "practice", balls: shuffleArray(balls, random).slice(0, BALLS).map((real) => prepare(real, random)) };
}

/** A real last-over chase: the runs needed, wickets in hand, and the six real balls that followed. */
export function dealChase(random = Math.random) {
  const real = data.chases[Math.floor(random() * data.chases.length)];
  const chase = { ...real, match: `${real.bat} v ${real.bowl}` };
  return {
    mode: "chase", chase,
    balls: real.balls.map((row, i) => prepare({ ...Object.fromEntries(data.chaseFields.map((f, j) => [f, row[j]])), year: real.year, match: chase.match, over: 20, ball: i + 1 }, random)),
  };
}

export function gapRound(search, nextMode) {
  const params = new URLSearchParams(search);
  const seed = roundSeed(params);
  const mode = nextMode ?? params.get("mode") ?? "practice";
  const level = params.get("level");
  if (!["practice", "chase"].includes(mode) || (level !== null && !Object.hasOwn(LEVELS, level))) {
    throw new Error("Invalid Find the Gap challenge. Try again for a new over.");
  }
  const deal = mode === "chase" ? dealChase : dealOver;
  return { ...deal(seedrandom(seed)), seed, level };
}

/** Does a shot aimed at this screen angle suit the ball's length? */
export function suits(ball, aim) {
  const off = aim * ball.side;
  return LENGTHS[ball.length].arcs.some(([from, to]) => off >= from && off <= to);
}

/** Half-width of the sweet window on the timing meter. */
export function sweetWindow(ball, aim, shot, level = "normal") {
  const base = ball.kind === "spin" ? 0.1 : ball.kind === "fast" ? 0.065 : 0.08;
  const fit = shot === "defend" ? 1.6 : (suits(ball, aim) ? 1.25 : 0.75) * (shot === "lofted" ? 0.85 : 1);
  return base * LEVELS[level].window * fit;
}

function lineUp(ball, aim) {
  const near = (deep) => ball.field.filter((f) => f.deep === deep && f.key !== "keeper")
    .map((f) => ({ f, gap: angleGap(screenAngle(f), aim) })).sort((a, b) => a.gap - b.gap)[0];
  return { ring: near(false), deep: near(true) };
}

/** What the batter can read before swinging: who is in the line of this shot. */
export function readShot(ball, aim, shot) {
  const fit = suits(ball, aim);
  const length = LENGTHS[ball.length].label.toLowerCase();
  const area = fit ? `Good area for a ${length} ball.` : `Awkward shot for a ${length} ball: smaller sweet spot.`;
  if (shot === "defend") return { tone: "safe", text: `Defending. ${SHOTS.defend.hint}` };
  const { ring, deep } = lineUp(ball, aim);
  if (shot === "ground") {
    if (ring && ring.gap < 10) return { tone: "bad", text: `${cap(ring.f.name)} is in line. ${area}` };
    if (deep && deep.gap < 12) return { tone: "warn", text: `Beats the ring, but ${deep.f.name} will cut it off. ${area}` };
    return { tone: fit ? "good" : "warn", text: `Clear gap along the ground. ${area}` };
  }
  if (deep && deep.gap < 9) return { tone: "bad", text: `${cap(deep.f.name)} is waiting under it. ${area}` };
  if (deep && deep.gap < 16) return { tone: "warn", text: `Lands near ${deep.f.name}. ${area}` };
  return { tone: fit ? "good" : "warn", text: `Clear over the top. ${area}` };
}

const cap = (text) => text[0].toUpperCase() + text.slice(1);
const pick = (lines, random) => lines[Math.floor(random() * lines.length)];
const QUALITY = { pure: "Pure timing", sweet: "Sweet timing", solid: "Slightly off", early: "Too early", late: "Too late", left: "No shot" };

/**
 * The result of a shot aimed at `aim` degrees (screen angle: 0 = straight past the bowler, clockwise) and played at
 * `timing` (0-1 along the meter, null if the batter never swung).
 */
export function playShot(ball, aim, timing, shot = "ground", level = "normal", random = Math.random) {
  const window = sweetWindow(ball, aim, shot, level);
  const miss = timing === null ? null : Math.abs(timing - PURE);
  const quality = miss === null ? "left" : miss < window * 0.3 ? "pure" : miss < window ? "sweet" : miss < window * 2.2 ? "solid" : timing < PURE ? "early" : "late";
  const { ring, deep } = lineUp(ball, aim);
  const at = (f) => ({ x: f.x, y: f.y });
  const edgeTaker = ball.field.find((f) => f.key === "slip") || ball.field.find((f) => f.key === "keeper");
  const why = (detail) => [QUALITY[quality], SHOTS[shot].label.toLowerCase(), detail].filter(Boolean).join(" · ");
  const done = (runs, out, text, extra) => ({
    runs, out, text, quality, shot, flight: shot === "lofted" && quality !== "left" ? "air" : "ground", fielder: null,
    commentary: pick(out ? COMMENTARY[out === "caught" ? "caught" : out === "lbw" ? "lbw" : "bowled"] : runs === 6 ? COMMENTARY.six : runs === 4 ? COMMENTARY.four : runs ? COMMENTARY.runs : COMMENTARY.dot, random),
    ...extra,
  });

  if (quality === "left") {
    return ["bowled", "lbw"].includes(ball.out)
      ? done(0, ball.out, ball.out === "lbw" ? "Played no shot. Trapped lbw!" : "Played no shot. Bowled!", { why: "No shot · the real ball hit the stumps", path: { x: 0, y: 0.05 } })
      : done(0, "", "Left alone. Dot ball.", { why: "No shot", path: { x: 0, y: 0.16 } });
  }
  if (shot === "lofted" && ball.length === "yorker" && !["pure", "sweet"].includes(quality)) {
    return done(0, "bowled", "Swung across a yorker. Bowled!", { why: why("a yorker needs a straight bat"), path: { x: 0, y: 0.05 } });
  }
  if (quality === "late") {
    if (ball.kind !== "spin" && random() < (shot === "defend" ? 0.2 : 0.45)) {
      return done(0, "caught", `Edged and caught by ${edgeTaker.name}.`, { why: why("an edge behind"), path: at(edgeTaker), fielder: edgeTaker.key, flight: "air" });
    }
    return shot === "defend"
      ? done(0, "", "Late on it, but the dead bat saves you.", { why: why(""), path: { x: 0.02 * ball.side, y: 0.1 } })
      : done(1, "", "Thick edge for a single.", { why: why(""), path: spot(150, 0.6, ball.side) });
  }

  if (shot === "defend") {
    if (quality === "early") return done(0, "", "Inside edge onto the pad.", { why: why(""), path: { x: 0.03 * ball.side, y: 0.06 } });
    return quality !== "solid" && (!ring || ring.gap > 25)
      ? done(1, "", "Dabbed into the gap for a quick single.", { why: why("no fielder close to your line"), path: spot(aim, 0.3) })
      : done(0, "", "Solid defence.", { why: why(""), path: spot(aim, 0.18) });
  }

  if (quality === "early") {
    const catcher = [ring, shot === "lofted" ? deep : null].filter((n) => n && n.gap < 22).sort((a, b) => a.gap - b.gap)[0];
    return catcher
      ? done(0, "caught", `Too early! Chipped straight to ${catcher.f.name}.`, { why: why(`${catcher.f.name} ${Math.round(catcher.gap)}° off your line`), path: at(catcher.f), fielder: catcher.f.key, flight: "air" })
      : done(1, "", "Too early. A leading edge drops safe for one.", { why: why("nobody close enough to catch it"), path: spot(aim, 0.42), flight: "air" });
  }

  const gapText = (n) => `${n.f.name} ${Math.round(n.gap)}° off your line`;
  if (shot === "ground") {
    const reach = { pure: 6, sweet: 9, solid: 14 }[quality];
    if (ring && ring.gap < reach) return done(ring.gap < reach / 2 ? 0 : 1, "", `Stopped by ${ring.f.name}.`, { why: why(gapText(ring)), path: at(ring.f), fielder: ring.f.key });
    if (deep && deep.gap < 12) return done(deep.gap < 6 ? 1 : 2, "", `Into the deep. ${cap(deep.f.name)} cuts it off.`, { why: why(gapText(deep)), path: at(deep.f), fielder: deep.f.key });
    return quality === "solid" && !suits(ball, aim)
      ? done(2, "", "Not quite timed, but they come back for two.", { why: why("a gap, but an awkward shot for this length"), path: spot(aim, 0.8) })
      : done(4, "", "Found the gap! FOUR.", { why: why("a clear gap to the rope"), path: spot(aim, 1.02) });
  }

  if (quality === "solid") {
    const catcher = [ring, deep].filter((n) => n && n.gap < 14).sort((a, b) => a.gap - b.gap)[0];
    return catcher
      ? done(0, "caught", `Miscued! Taken by ${catcher.f.name}.`, { why: why(gapText(catcher)), path: at(catcher.f), fielder: catcher.f.key })
      : done(2, "", "Miscued, but it falls safe for two.", { why: why("nobody under it"), path: spot(aim, 0.75) });
  }
  const reach = quality === "pure" ? 5 : 9;
  if (deep && deep.gap < reach) return done(0, "caught", `Middled, but caught on the rope by ${deep.f.name}!`, { why: why(gapText(deep)), path: at(deep.f), fielder: deep.f.key });
  if (quality === "sweet" && deep && deep.gap < 16) return done(2, "", `Lands short of ${deep.f.name}. Two.`, { why: why(gapText(deep)), path: spot(aim, 0.85), fielder: deep.f.key });
  return quality === "pure" || suits(ball, aim)
    ? done(6, "", "Out of the ground for SIX!", { why: why("nobody under it"), path: spot(aim, 1.2) })
    : done(4, "", "One bounce over the rope. FOUR.", { why: why("an awkward shot for this length, so it didn't carry"), path: spot(aim, 1.04) });
}

/** What really happened on this ball, in one line. */
export function realOutcome(ball) {
  const who = ball.batter.name;
  if (ball.out) return `${who} was out ${ball.out === "caught" ? `caught${ball.fielder ? ` by ${ball.fielder}` : ""}` : ball.out}.`;
  return ball.runs ? `${who} scored ${ball.runs === 6 ? "a six" : ball.runs === 4 ? "a four" : `${ball.runs} ${ball.runs === 1 ? "run" : "runs"}`}.` : `${who} played a dot ball.`;
}

export const mark = (result) => (result.out ? "W" : result.runs ? String(result.runs) : "•");

/** Where a chase stands: still on, won, lost or tied. */
export function chaseState(chase, results) {
  const runs = results.reduce((sum, r) => sum + r.runs, 0);
  const wickets = results.filter((r) => r.out).length;
  if (runs >= chase.need) return "won";
  if (wickets >= chase.wickets) return "lost";
  if (results.length < BALLS) return "on";
  return runs === chase.need - 1 ? "tied" : "lost";
}

/** Saved bests and the last few overs, newest first. */
export function recordOver(records, entry) {
  return {
    best: entry.mode === "practice" ? Math.max(records.best || 0, entry.runs) : records.best || 0,
    chasesPlayed: (records.chasesPlayed || 0) + (entry.mode === "chase" ? 1 : 0),
    chasesWon: (records.chasesWon || 0) + (entry.state === "won" ? 1 : 0),
    history: [entry, ...(records.history || [])].slice(0, 6),
  };
}

export function shareText(over, results) {
  const runs = results.reduce((sum, r) => sum + r.runs, 0);
  const wickets = results.filter((r) => r.out).length;
  const head = over.mode === "chase"
    ? `Chase: ${over.chase.bat} needed ${over.chase.need} off 6. I ${{ won: "won it", lost: "fell short", tied: "tied it" }[chaseState(over.chase, results)]} (${runs}/${wickets}).`
    : `I scored ${runs}/${wickets} off 6 real IPL balls.`;
  return `Find the Gap 🏏 ${head}\n${results.map(mark).join(" ")}`;
}
