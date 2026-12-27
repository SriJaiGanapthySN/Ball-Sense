// Compact game data shared by the arena, auction server and Dream XI worker.
import { readFileSync, writeFileSync } from "node:fs";
import { buildModel } from "../src/lib/dreamModel.js";
import { isBatter, rulesFor, usualXI } from "../src/lib/dreamRules.js";

const loadLeague = (id) => buildModel(JSON.parse(readFileSync(new URL(`../src/lib/dream/${id}.json`, import.meta.url), "utf8")));
const model = loadLeague("ipl");
const year = 2026;
// Cricsheet's match XIs include players outside the 16 most-used players exported by Dream XI.
// These are their most recent IPL teams in the 2024-26 archive, keyed by Cricsheet ID.
const outsideRoster = {
  csk: ["2ed569a0", "e84ac20c", "9eb1455b", "83c3e8e3", "cbf58a86", "a90e53ec"],
  dc: ["b63e358a", "1ee08e9a", "ad427b5c", "9f77963a", "944533a5", "68c56d09", "fb5f69e4", "3c28853f", "926c7443"],
  gt: ["d027ba9f", "afa7e784", "9061a703", "57ca01b3"],
  kkr: ["f12fe2a1"],
  lsg: ["ff1e12a0", "acdc62f5", "44aac2f0", "cf0ccafa", "97290faf", "2d140b79", "b483905d", "35f173a0", "d8d67045"],
  mi: ["372455c4", "402f8494", "ba6b2f91", "bafd0398", "d45c29b1"],
  pbks: ["4b31f3a3", "28c78fb3", "d4d929b0", "e1b9f3a9"],
  rcb: ["b0946605", "9385de2e", "9e7225b0", "ee1b6c27"],
  rr: ["4bd09374", "5724e517", "350bb1b1", "92500ad5"],
  srh: ["50c6bc2b", "1399b39c", "1ac746c8", "03a83c50", "14f96089", "de7d833e"],
};
// Missing styles and namesakes checked against the Cricsheet register's linked athlete profiles.
const hands = {
  L: ["Robin Minz", "Vaibhav Sooryavanshi", "Sediqullah Atal", "Prashant Veer", "Sahil Parakh", "Ravichandran Smaran",
    "Nishant Sindhu", "Sushant Mishra", "Arshad Khan", "Mohsin Khan", "Harpreet Singh"],
  R: ["Saurabh Dubey", "Digvesh Rathi", "Himmat Singh", "Ayush Mhatre", "Urvil Patel", "Madhav Tiwari", "Salil Arora",
    "Abhinandan Singh", "AM Ghazanfar", "Kartik Sharma", "Brijesh Sharma", "Ashok Sharma", "Mukul Choudhary", "Shivang Kumar",
    "Gurjapneet Singh", "Praful Hinge", "Sakib Hussain", "Yash Raj Punja", "Akshat Raghuwanshi", "Tejasvi Dahiya"],
};
const portraits = { "Mohsin Khan": 1132005, "Harpreet Singh": 340854, "Ashok Sharma": 1299879, "Nishant Sindhu": 1292506, "Sakib Hussain": 1340422 };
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

function teamSheets(league) {
  const teams = {};
  for (const key of league.season(year).teams) {
    const xi = usualXI(league, key, year, rulesFor(league));
    const bowlers = xi.filter((card) => card.level).sort((a, b) => b.ballsBowl - a.ballsBowl).slice(0, 5);
    if (xi.length !== 11 || bowlers.length !== 5) throw new Error(`Incomplete XI for ${key} ${year}`);
    teams[key] = {
      name: league.teamName(key, year), code: league.teamCode(key),
      xi: xi.map((card) => card.pid), bowlers: bowlers.map((card) => card.pid),
    };
  }
  return teams;
}

const teams = teamSheets(model);
const starters = new Set(Object.values(teams).flatMap((team) => team.xi));

// A single card per person. Every possible combination of these slots meets Dream XI's role and overs rules.
const latest = new Map();
const clubs = new Map();
for (let season = year - 2; season <= year; season++) {
  for (const card of model.seasonCards(season)) latest.set(card.pid, card);
  for (const key of model.season(season).teams) {
    for (const { card } of model.roster(key, season)) clubs.set(card.id, key);
  }
}
const players = {};
for (const [pid, card] of latest) {
  const battingSlot = card.player.role === "WK" ? "WK" : "BAT";
  const slot = card.capacity === 4 ? "BOWL" : isBatter(card) ? battingSlot : null;
  if (!slot && !starters.has(pid)) continue;
  // These three IPL players have overseas namesakes in the historical profile lookup.
  const country = ["12314277", "c33d8116", "28c78fb3"].includes(pid) ? "India" : card.player.country;
  const rating = Math.round((card.rating.ovr + model.careers.get(pid).rating.ovr) / 2);
  const name = commonName(card.player);
  const former = clubs.get(card.id) || Object.keys(outsideRoster).find((key) => outsideRoster[key].includes(pid));
  const hand = Object.keys(hands).find((key) => hands[key].includes(name)) || card.player.hand;
  if (!former || !["L", "R"].includes(hand)) throw new Error(`Check franchise and batting hand for ${name} (${pid})`);
  const img = portraits[name] ? `https://a.espncdn.com/i/headshots/cricket/players/full/${portraits[name]}.png`
    : pid === "12314277" ? null : card.player.img;
  players[pid] = { name, country, year: card.year, slot, rating, former, role: card.player.role, hand, img };
}
// Keep the auction's ten teams and eligible player pool separate from other playable clubs.
const arena = { year, teams: {}, players: {} };
for (const id of ["bbl", "sa20"]) {
  const league = loadLeague(id);
  for (const [key, team] of Object.entries(teamSheets(league))) {
    if (teams[key] || arena.teams[key]) throw new Error(`Duplicate franchise ID: ${key}`);
    arena.teams[key] = { ...team, league: id };
    for (const pid of team.xi) {
      const { name, role, hand, img } = league.players[pid];
      if (!["L", "R"].includes(hand)) throw new Error(`Check ${name}'s hand in ${id}. Rebuild profiles with --download.`);
      if (!players[pid]) arena.players[pid] = { name, role, hand, img };
    }
  }
}
const auctions = {};
for (let season = 2022; season <= year; season++) {
  const pool = {};
  const former = new Map();
  for (let previous = season - 1; previous >= season - 3; previous--) {
    for (const key of model.season(previous).teams) {
      if (!teams[key]) continue;
      for (const { card } of model.roster(key, previous)) {
        if (!former.has(card.pid)) former.set(card.pid, key);
      }
    }
  }
  for (let previous = season; previous >= season - 4; previous--) {
    for (const card of model.seasonCards(previous)) {
      const { pid, player } = card;
      if (pool[pid]) continue;
      const slot = card.capacity === 4 ? 'BOWL' : isBatter(card) ? (player.role === 'WK' ? 'WK' : 'BAT') : null;
      if (!slot) continue;
      pool[pid] = { name: players[pid]?.name || commonName(player), country: players[pid]?.country || player.country,
        year: previous, slot, rating: Math.round(card.rating.ovr), former: former.get(pid) || null, role: player.role };
    }
    const domestic = Object.values(pool).filter((card) => card.country === 'India');
    if (previous <= season - 2 && ['WK', 'BAT', 'BOWL'].every((slot) => domestic.filter((card) => card.slot === slot).length >= (slot === 'WK' ? 10 : 50))) break;
    if (previous === season - 4) throw new Error(`Incomplete domestic pool for ${season}`);
  }
  auctions[season] = { type: [2022, 2025].includes(season) ? 'mega' : 'mini', purse: { 2022: 90, 2023: 95, 2024: 100, 2025: 120, 2026: 125 }[season], pool };
}
writeFileSync(new URL("../../data/ipl_game.json", import.meta.url), `${JSON.stringify({ year, teams, players, auctions })}\n`);
writeFileSync(new URL("../../data/league_rosters.json", import.meta.url), `${JSON.stringify(arena)}\n`);
