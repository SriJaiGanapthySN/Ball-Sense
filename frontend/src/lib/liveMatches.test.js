import test from "node:test";
import assert from "node:assert/strict";
import { dayLabel, filterMatches, formatMatchDate, matchDay, matchState, mergeMatchUpdate, orderMatches, sectionMatches } from "./liveMatches.js";
import { readableTextColor } from "../components/jerseyColors.js";

const at = (day, hour = 12) => new Date(2026, 11, day, hour).toISOString();

test("team names stay readable on light and dark kit colours", () => {
  assert.equal(readableTextColor("#b7c0c8"), "#141a17"); // New Zealand's light grey: dark text
  assert.equal(readableTextColor("#f3f702"), "#141a17");
  assert.equal(readableTextColor("#1c6bc7"), "#ffffff");
});

test("a late commentary or panel response cannot roll back live overs", () => {
  const match = { league_id: "9", id: "1", state: "live", score: [{ o: 17.3 }] };
  const feed = { fetched_at: at(26), matches: [match] };
  const detail = { fetched_at: at(26, 13), match: { ...match, score: [{ o: 16.1 }] } };
  assert.equal(mergeMatchUpdate(feed, detail), feed);
  assert.equal(mergeMatchUpdate({ ...detail, matches: [detail.match] }, { ...feed, match }).matches[0].score[0].o, 17.3);
});

test("a delivery updates only the selected fixture and its ticker scores without losing list metadata", () => {
  const match = { league_id: "9", id: "1", state: "live", series: "Cup", score: [{ r: 30 }], team_info: [
    { name: "A", abbreviation: "AAA", score: "30/1" }, { name: "B" },
  ] };
  const feed = { fetched_at: at(26), matches: [match, { ...match, league_id: "8" }] };
  const detail = { fetched_at: at(26, 13), match: { ...match, score: [{ r: 36 }], team_info: [{ name: "B" }, { name: "A", score: "36/1" }] } };
  const updated = mergeMatchUpdate(feed, detail);
  assert.equal(updated.matches[0].score[0].r, 36);
  assert.equal(updated.matches[0].team_info[0].score, "36/1");
  assert.equal(updated.matches[0].team_info[0].abbreviation, "AAA");
  assert.equal(updated.matches[1], feed.matches[1]);
  assert.equal(feed.matches[0].team_info[0].score, "30/1");
  assert.equal(mergeMatchUpdate(updated, detail), updated);
  assert.equal(mergeMatchUpdate(feed, { ...detail, fetched_at: at(25) }), feed);
});

test("fixtures run soonest-first and results most-recent-first, after live matches", () => {
  const matches = [
    { id: "old-result", state: "finished", start_time: at(20) },
    { id: "late-fixture", state: "upcoming", start_time: at(29) },
    { id: "new-result", state: "finished", start_time: at(24) },
    { id: "live", state: "live", start_time: at(23) },
    { id: "next-fixture", state: "upcoming", start_time: at(26) },
    { id: "undated", state: "upcoming" },
  ];
  assert.deepEqual(orderMatches(matches).map((match) => match.id), ["live", "next-fixture", "late-fixture", "undated", "new-result", "old-result"]);
});

test("sections group live matches together and split the rest by status and local day", () => {
  const now = new Date(2026, 11, 25, 9);
  const ordered = orderMatches([
    { id: "a", state: "live", start_time: at(22) },
    { id: "b", state: "upcoming", start_time: at(25, 18) },
    { id: "c", state: "upcoming", start_time: at(25, 20) },
    { id: "d", state: "upcoming", start_time: at(26) },
    { id: "e", state: "finished", start_time: at(24) },
  ]);
  const sections = sectionMatches(ordered, now);
  assert.deepEqual(sections.map((section) => [section.title.split(" / ").slice(0, 2).join(" / "), section.matches.length]), [
    ["Live now", 1], ["Fixtures / Today", 2], ["Fixtures / Tomorrow", 1], ["Results / Yesterday", 1],
  ]);
  assert.equal(dayLabel(""), "Date to be confirmed");
});

test("day and series filters use the local start day", () => {
  const matches = [{ series: "Big Bash League", start_time: at(26, 8) }, { series: "Vijay Hazare Trophy", date: "2026-12-24" }];
  assert.equal(matchDay(matches[0]), "2026-12-26");
  assert.equal(filterMatches(matches, { day: "2026-12-24" })[0].series, "Vijay Hazare Trophy");
  assert.equal(filterMatches(matches, { series: "Big Bash League", day: "2026-12-24" }).length, 0);
});

test("search ignores spacing, case and punctuation", () => {
  const matches = [{ name: "India v Sri Lanka", series: "Sri Lanka tour of India 2026/27" }, { name: "Thailand v Uzbekistan" }];
  assert.deepEqual(filterMatches(matches, { query: "srilanka" }).map((match) => match.name), ["India v Sri Lanka"]);
  assert.equal(filterMatches(matches, { query: "  SRI-LANKA " }).length, 1);
});

test("searching by league abbreviation finds the corresponding full series name", () => {
  const matches = ["Indian Premier League", "Big Bash League", "SA20"].map((series) => ({ series }));
  for (const [index, query] of ["ipl", " BBL ", "sa20"].entries()) {
    assert.deepEqual(filterMatches(matches, { query }), [matches[index]]);
  }
});

test("scheduled fixtures and toss announcements are not live or finished", () => {
  assert.equal(matchState({ match_started: false, status: "India won the toss" }), "upcoming");
  assert.equal(matchState({ status: "India won the toss" }), "upcoming");
  assert.equal(matchState({ status: "Match not started" }), "upcoming");
});

test("provider flags and explicit results classify matches", () => {
  assert.equal(matchState({ match_started: true }), "live");
  assert.equal(matchState({ match_started: true, match_ended: true }), "finished");
  for (const status of ["India won by 6 wickets", "Match drawn", "No result", "Match abandoned", "Match tied"]) {
    assert.equal(matchState({ status }), "finished");
  }
  assert.equal(matchState({}), "unknown");
});

test("matches are sorted without mutating the provider response", () => {
  const matches = [{ match_ended: true }, { match_started: false }, { match_started: true }];
  assert.deepEqual(orderMatches(matches).map(matchState), ["live", "upcoming", "finished"]);
  assert.equal(matchState(matches[0]), "finished");
});

test("dates handle missing values and preserve calendar dates", () => {
  assert.equal(formatMatchDate({}), "Time to be confirmed");
  assert.equal(formatMatchDate({ date: "invalid" }), "Time to be confirmed");
  assert.equal(formatMatchDate({ date: "2026-09-10" }), "Sep 10");
});

test("an explicit provider state wins over status-text heuristics", () => {
  assert.equal(matchState({ state: "upcoming", match_started: true, status: "Starts at 09:30" }), "upcoming");
  assert.equal(matchState({ state: "bogus", match_started: true }), "live");
});

test("filters combine state, format, scope and series-aware search", () => {
  const matches = [
    { name: "India v Australia", series: "Border-Gavaskar Trophy", format_label: "Test", international: true, state: "live", teams: ["India", "Australia"] },
    { name: "Mumbai v Delhi", series: "Ranji Trophy", format_label: "First-class", international: false, state: "finished", teams: ["Mumbai", "Delhi"] },
  ];
  assert.deepEqual(filterMatches(matches, { query: "gavaskar" }).map((match) => match.name), ["India v Australia"]);
  assert.deepEqual(filterMatches(matches, { scope: "domestic" }).map((match) => match.name), ["Mumbai v Delhi"]);
  assert.equal(filterMatches(matches, { state: "live", format: "First-class" }).length, 0);
  assert.equal(filterMatches(matches).length, 2);
});