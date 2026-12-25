/** Plain-English guidance for the Dream XI flow: what the XI still needs and what to do next. */

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The unmet minimums, in words a first-time player understands. Caps (like overseas) are not needs. */
export function stillNeeds(verdict) {
  const needs = [];
  for (const check of verdict?.checks || []) {
    const short = check.limit - check.value;
    if (!check.min || short <= 0) continue;
    if (check.id === "keeper") needs.push(short === 1 ? "a wicketkeeper" : plural(short, "wicketkeeper"));
    else if (check.id === "batters") needs.push(plural(short, "more batter"));
    else if (check.id === "bowling") needs.push(plural(short, "more bowler"));
    else if (check.id === "overs" && !needs.some((need) => need.includes("bowler"))) needs.push(`bowlers who can cover ${plural(short, "more over")}`);
  }
  return needs;
}

export function joinList(items) {
  if (items.length <= 1) return items[0] || "";
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

/** One headline, one sentence and the step number for wherever the player is. */
export function guideFor({ section, picked, size, captain, played }) {
  if (played) return { step: 3, title: "Season played", text: "See how your XI finished below. Each team plays one season; draft a new XI whenever you like." };
  if (section === "captain") {
    return picked >= size
      ? { step: 2, title: "Pick a captain", text: "Tap any of your eleven to lead the side. The most experienced captain is suggested." }
      : { step: 1, title: "Finish your XI first", text: `You have ${picked} of ${size} players. The captain comes from your eleven.` };
  }
  if (section === "season") {
    return captain
      ? { step: 3, title: "Play the season", text: "Your XI takes the place of one real team in a real season and plays every match. Pick the season and press Play." }
      : { step: picked >= size ? 2 : 1, title: "Not ready yet", text: picked >= size ? "Choose a captain, then come back to play." : `Draft all ${size} players first.` };
  }
  return picked >= size
    ? { step: 1, title: "Your XI is complete", text: "Nice squad. Next, choose who captains it." }
    : { step: 1, title: `Pick player ${picked + 1} of ${size}`, text: "A random team and season is drawn for you. Tap one player from that squad to add him to your XI. Greyed-out players would break the team rules." };
}
