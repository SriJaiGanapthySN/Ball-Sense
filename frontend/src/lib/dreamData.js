import { buildModel } from "./dreamModel.js";

/** Light metadata for the competition switcher (no data download needed to render the tabs). */
export const COMPETITIONS = [
  { id: "ipl", short: "IPL", label: "Indian Premier League", kind: "club", format: "T20", gender: "male", blurb: "Men's franchise T20, 2008 onwards" },
  { id: "wpl", short: "WPL", label: "Women's Premier League", kind: "club", format: "T20", gender: "female", blurb: "The women's IPL: franchise T20, 2023 onwards" },
  { id: "t20i", short: "T20I", label: "T20 Internationals", kind: "national", format: "T20", gender: "male", blurb: "Men's national teams, T20" },
  { id: "odi", short: "ODI", label: "One-Day Internationals", kind: "national", format: "ODI", gender: "male", blurb: "Men's national teams, 50 overs" },
  { id: "test", short: "Test", label: "Test Matches", kind: "national", format: "Test", gender: "male", blurb: "Men's national teams, five days" },
];

const LOADERS = {
  ipl: () => import("./dream/ipl.json"),
  wpl: () => import("./dream/wpl.json"),
  t20i: () => import("./dream/t20i.json"),
  odi: () => import("./dream/odi.json"),
  test: () => import("./dream/test.json"),
};

const cache = new Map();

/** Loads one competition's data lazily and builds the rating model (cached; retried after a failure). */
export function loadModel(id) {
  if (!LOADERS[id]) return Promise.reject(new Error(`Unknown competition ${id}`));
  if (!cache.has(id)) {
    cache.set(id, LOADERS[id]().then((module) => buildModel(module.default)).catch((error) => { cache.delete(id); throw error; }));
  }
  return cache.get(id);
}
