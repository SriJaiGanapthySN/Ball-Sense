import { buildModel } from "./dreamModel.js";
import leagues from "../../../data/leagues.json" with { type: "json" };

/** Light metadata for the competition switcher (no data download needed to render the tabs). */
export const COMPETITIONS = Object.entries(leagues).map(([id, { label, home }]) => ({ id, short: id.toUpperCase(), label, home }));

const LOADERS = {
  ipl: () => import("./dream/ipl.json"),
  bbl: () => import("./dream/bbl.json"),
  sa20: () => import("./dream/sa20.json"),
};

const cache = new Map();

/** Loads one competition's data lazily and builds the rating model (cached; retried after a failure). */
export function loadModel(id) {
  if (!Object.hasOwn(LOADERS, id)) return Promise.reject(new Error(`Unknown competition ${id}`));
  if (!cache.has(id)) {
    cache.set(id, LOADERS[id]().then((module) => buildModel(module.default)).catch((error) => { cache.delete(id); throw error; }));
  }
  return cache.get(id);
}
