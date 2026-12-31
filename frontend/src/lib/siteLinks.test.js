import test from "node:test";
import assert from "node:assert/strict";
import { linkedTab, pageLink } from "./siteLinks.js";

test("page links keep the site address and drop invites and fragments", () => {
  const location = { href: "https://ballsense-9adfe.web.app/?tab=live&room=ABC234#main-content" };
  assert.equal(pageLink(location, "guess"), "https://ballsense-9adfe.web.app/?tab=guess");
  assert.equal(pageLink(location, "home"), "https://ballsense-9adfe.web.app/");
});

test("only real pages open from a link", () => {
  const pages = { home: {}, guess: {} };
  assert.equal(linkedTab("?tab=guess", pages), "guess");
  assert.equal(linkedTab("?tab=toString", pages), null);
  assert.equal(linkedTab("", pages), null);
});

test("Bingo previews open Bingo and do not follow the user to other tabs", () => {
  const pages = { bingo: {}, guess: {} };
  const invite = new URL("https://cricket.example/bingo/race/?room=ABC234");
  assert.equal(linkedTab(invite.search, pages, invite.pathname), "bingo");
  assert.equal(linkedTab("?card=cover", pages, "/bingo/0/"), "bingo");
  assert.equal(linkedTab("", pages, "/bingo/17/"), null);
  assert.equal(pageLink(invite, "guess"), "https://cricket.example/?tab=guess");
});
