// Compact game data shared by the arena, auction server and Dream XI worker.
import { readFileSync, writeFileSync } from "node:fs";
import { buildModel } from "../src/lib/dreamModel.js";
import { isBatter, rulesFor, usualXI } from "../src/lib/dreamRules.js";

const model = buildModel(JSON.parse(readFileSync(new URL("../src/lib/dream/ipl.json", import.meta.url), "utf8")));
const year = 2026;
const names = {
  "AM Ghazanfar": "AM Ghazanfar", "B Sai Sudharsan": "Sai Sudharsan", "BJ Dwarshuis": "Ben Dwarshuis",
  "CV Varun": "Varun Chakravarthy", "DS Rathi": "Digvesh Rathi", "D Madushanka": "Dilshan Madushanka",
  "E Malinga": "Eshan Malinga", "FH Allen": "Finn Allen", "F du Plessis": "Faf du Plessis",
  "JC Buttler": "Jos Buttler", "JM Bairstow": "Jonny Bairstow", "JP Inglis": "Josh Inglis",
  "J Little": "Josh Little", "KD Karthik": "Dinesh Karthik", "KL Rahul": "KL Rahul",
  "LH Ferguson": "Lockie Ferguson", "L Ngidi": "Lungi Ngidi", "MD Choudhary": "Mukul Choudhary",
  "MD Shanaka": "Dasun Shanaka", "MJ Henry": "Matt Henry", "MS Dhoni": "MS Dhoni",
  "M Prasidh Krishna": "Prasidh Krishna", "M Shahrukh Khan": "Shahrukh Khan", "M Theekshana": "Maheesh Theekshana",
  "M Tiwari": "Madhav Tiwari", "N Sindhu": "Nishant Sindhu", "N Thushara": "Nuwan Thushara",
  "Nithish Kumar Reddy": "Nitish Kumar Reddy", "P Simran Singh": "Prabhsimran Singh", "PD Salt": "Phil Salt",
  "PHKD Mendis": "Kamindu Mendis", "PJ Cummins": "Pat Cummins", "PP Hinge": "Praful Hinge", "PR Veer": "Prashant Veer",
  "PVD Chameera": "Dushmantha Chameera", "PWH de Silva": "Wanindu Hasaranga", "RA Jadeja": "Ravindra Jadeja",
  "R Minz": "Robin Minz", "R Sai Kishore": "Sai Kishore", "R Smaran": "Ravichandran Smaran",
  "S Arora": "Salil Arora", "SM Curran": "Sam Curran", "SR Dubey": "Saurabh Dubey",
  "SS Mishra": "Sushant Mishra", "SU Parakh": "Sahil Parakh", "TH David": "Tim David", "T Dahiya": "Tejasvi Dahiya",
  "T Natarajan": "T Natarajan", "V Suryavanshi": "Vaibhav Sooryavanshi", "A Mhatre": "Ayush Mhatre",
  "WG Jacks": "Will Jacks", "W O'Rourke": "Will O'Rourke",
};

function commonName({ name, full }) {
  if (names[name]) return names[name];
  return name.replace(/^[A-Z]+ /, `${full.split(/\s/)[0]} `);
}

const teams = {};
const starters = new Set();
for (const key of model.season(year).teams) {
  const xi = usualXI(model, key, year, rulesFor(model));
  const bowlers = xi.filter((card) => card.level).sort((a, b) => b.ballsBowl - a.ballsBowl).slice(0, 5);
  xi.forEach((card) => starters.add(card.pid));
  teams[key] = {
    name: model.teamName(key, year), code: model.teamCode(key),
    xi: xi.map((card) => card.pid), bowlers: bowlers.map((card) => card.pid),
  };
}

// A single card per person. Every possible combination of these slots meets Dream XI's role and overs rules.
const latest = new Map();
for (let season = year - 2; season <= year; season++) {
  for (const card of model.seasonCards(season)) latest.set(card.pid, card);
}
const players = {};
for (const [pid, card] of latest) {
  const battingSlot = card.player.role === "WK" ? "WK" : "BAT";
  const slot = card.capacity === 4 ? "BOWL" : isBatter(card) ? battingSlot : null;
  if (!slot && !starters.has(pid)) continue;
  // These three IPL players have overseas namesakes in the historical profile lookup.
  const country = ["12314277", "c33d8116", "28c78fb3"].includes(pid) ? "India" : card.player.country;
  const rating = Math.round((card.rating.ovr + model.careers.get(pid).rating.ovr) / 2);
  players[pid] = { name: commonName(card.player), country, year: card.year, slot, rating };
}
const out = new URL("../../data/ipl_game.json", import.meta.url);
writeFileSync(out, `${JSON.stringify({ year, teams, players })}\n`);
