// Every page has its own address (?tab=guess), so shared links open the right page.

// Each Bingo share has a static page so messaging apps can read its preview without running React.
export const BINGO_PREVIEWS = ["play", "race", ...Array.from({ length: 17 }, (_, score) => score)];
export const bingoPath = (preview) => `/bingo/${preview}/`;
export const bingoPreview = (pathname) => BINGO_PREVIEWS.find((preview) => bingoPath(preview) === pathname);

/** A link to a Ballsense page on this site, without any other query (an invite's ?room=) or #fragment. */
export function pageLink(location, tab) {
  const url = new URL(location.href);
  if (bingoPreview(url.pathname) !== undefined) url.pathname = "/";
  url.search = "";
  url.hash = "";
  if (tab && tab !== "home") url.searchParams.set("tab", tab);
  return url.href;
}

/** The page a link asks for, if `pages` has it. */
export function linkedTab(search, pages, pathname) {
  const tab = bingoPreview(pathname) !== undefined ? "bingo" : new URLSearchParams(search).get("tab");
  return tab && Object.hasOwn(pages, tab) ? tab : null;
}
