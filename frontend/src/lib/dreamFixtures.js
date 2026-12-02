// Shared by the dream*.test.js files: loads a generated competition file and builds its model once per process.
import { readFileSync } from "node:fs";
import { buildModel } from "./dreamModel.js";

const models = new Map();

export function loadFixture(id) {
  if (!models.has(id)) models.set(id, buildModel(JSON.parse(readFileSync(new URL(`./dream/${id}.json`, import.meta.url), "utf8"))));
  return models.get(id);
}
