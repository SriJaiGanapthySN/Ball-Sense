import { ArrowUpDown, Crosshair, Grid3x3, ListOrdered, Search } from "lucide-react";

export const STAT_GAMES = [
  { id: "blind", icon: ListOrdered, title: "Stat Ranking", kicker: "Six places", blurb: "Pick an IPL stat or take a surprise. See all six players, put them in order, then reveal the numbers.", action: "Start ranking" },
  { id: "higherlower", icon: ArrowUpDown, title: "Higher or Lower", kicker: "Keep the streak", blurb: "One number is hidden. Call which player has the bigger IPL total.", action: "Compare players" },
  { id: "bingo", icon: Grid3x3, title: "Cricket Bingo", kicker: "Four in a row", blurb: "Match players to franchises and career milestones. Fill the card with three lives.", action: "Deal a card" },
  { id: "stathunt", icon: Search, title: "Stat Hunt", kicker: "Six clues to crack", blurb: "Find an IPL player who fits both clues. Any qualifying player counts.", action: "Find a player" },
  { id: "gap", icon: Crosshair, title: "Find the Gap", kicker: "Six real balls", blurb: "Face real IPL deliveries. Aim at a gap in the field, time your swing, then see what really happened.", action: "Face an over" },
];
