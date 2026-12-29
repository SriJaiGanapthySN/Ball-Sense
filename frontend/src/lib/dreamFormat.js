// Small display helpers shared by the Dream XI screens.
export const int = (value) => (value == null ? "-" : value.toLocaleString("en-US"));
export const fmt = (value, digits = 1, fallback = "-") => (value == null || Number.isNaN(value) || !Number.isFinite(value) ? fallback : Number(value).toFixed(digits));
export const pct = (value, digits = 1, fallback = "-") => (value == null || Number.isNaN(value) ? fallback : `${(value * 100).toFixed(digits)}%`);
export const signed = (value, digits = 2) => (value == null ? "-" : `${value >= 0 ? "+" : ""}${value.toFixed(digits)}`);

export function ordinal(n) {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10 > 3 ? 0 : n % 10]}`;
}

export const cardLabel = (card) => (card.year === "career" ? "Career" : String(card.year));

export const ROLE_LABEL = { BAT: "Batter", BOWL: "Bowler", AR: "All-rounder", WK: "Wicketkeeper" };

const PHASE_NAMES = { T20: ["Powerplay", "Middle", "Death"], ODI: ["Powerplay", "Middle", "Slog"], Test: ["New ball", "Middle", "Late"] };

/** "Powerplay (overs 1-6)" for phase p of a model. */
export function phaseLabel(model, p) {
  const [from, to] = model.data.phases[p];
  return `${PHASE_NAMES[model.format][p]} (${to > 999 ? `${from}+` : `${from}-${to}`})`;
}

/** Short "overs.balls" text for a ball count. */
export const oversOf = (balls) => `${Math.floor(balls / 6)}${balls % 6 ? `.${balls % 6}` : ""}`;

/** Winner text for a match record produced by simulateSeason: "Team A won by 5 wickets". */
export function resultText(match, teams) {
  if (match.draw) return "Match drawn";
  if (match.winner === null) return match.tie ? "Match tied" : "No result";
  const winner = teams[match.resolved ?? match.winner].name;
  if (match.text === "draw") return `${winner} take the title on league position`;
  return `${winner} won ${/^\d+ (runs|wickets)$/.test(match.text) || /innings/.test(match.text) ? `by ${match.text}` : `(${match.text})`}`;
}
