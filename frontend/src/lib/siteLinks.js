// Every page has its own address (?tab=guess), so shared links open the right page.

/** A link to a Ballsense page on this site, without any other query (an invite's ?room=) or #fragment. */
export function pageLink(location, tab) {
  const url = new URL(location.href);
  url.search = "";
  url.hash = "";
  if (tab && tab !== "home") url.searchParams.set("tab", tab);
  return url.href;
}

/** The page a link asks for, if `pages` has it. */
export function linkedTab(search, pages) {
  const tab = new URLSearchParams(search).get("tab");
  return tab && Object.hasOwn(pages, tab) ? tab : null;
}
