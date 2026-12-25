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
