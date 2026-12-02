import { readableTextColor, jerseyColor } from "../components/jerseyColors.js";

// Franchise colours (text and colour badges only; no logos).
const FRANCHISE_COLORS = {
  ipl: {
    csk: "#f9cd05", mi: "#1c6bc7", kkr: "#5b2c8e", rcb: "#d1171f", rr: "#ea1a85", dc: "#1d3f8a", pbks: "#d71920", srh: "#f26522",
    dch: "#4a5a68", kts: "#b7410e", pw: "#2cb4d8", gl: "#e8532b", rps: "#b32a8a", gt: "#1f3a6b", lsg: "#00a7e1",
  },
  wpl: { mi: "#1c6bc7", dc: "#1d3f8a", rcb: "#d1171f", gg: "#f5a623", upw: "#7d3c98" },
};

export const USER_COLOR = "#71c9a0";

/** Badge colour for a team in a competition: franchise colour, national kit colour, or a neutral grey. */
export function teamColor(model, key, name) {
  return FRANCHISE_COLORS[model.id]?.[key] || jerseyColor(name || model.teamName(key, model.years[model.years.length - 1])) || "#6f7d75";
}

export const textOn = readableTextColor;
