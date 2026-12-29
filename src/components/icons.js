// Draw locally so opening the picker never requests favicons from other sites.
const paths = {
  globe: "M19 11a8 8 0 1 1-16 0 8 8 0 1 1 16 0M3 11h16M11 3q-7 8 0 16 7-8 0-16",
  code: "m7 6-5 5 5 5m8-10 5 5-5 5M13 3 9 19",
  book: "M11 6Q7 3 2 5v13q5-2 9 1 4-3 9-1V5q-5-2-9 1v13",
  play: "M6 3v16l13-8Z",
  file: "M5 2h8l5 5v13H5ZM13 2v6h5M8 12h7M8 16h5",
  mail: "M2 5h18v13H2ZM2 6l9 7 9-7",
  search: "M16 9.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0ZM14 14l6 6",
  chat: "M3 4h16v12H9l-5 4v-4H3ZM7 9h8M7 12h5",
  terminal: "M2 4h18v14H2Zm4 4 3 3-3 3m5 0h5",
  music:
    "M9 16V5l10-2v11M9 9l10-2M9 16a3 2.5 0 1 1-6 0 3 2.5 0 1 1 6 0M19 14a3 2.5 0 1 1-6 0 3 2.5 0 1 1 6 0",
  close: "m5 5 12 12M17 5 5 17",
  arrow: "m8 5 6 6-6 6",
  pin: "m13 3 6 6m-5-5-6 5-3-1-2 2 9 9 2-2-1-3 5-6M3 19l5-5",
  speaker: "M2 8h4l5-4v14l-5-4H2ZM15 8q3 3 0 6M18 5q5 6 0 12",
  muted: "M2 8h4l5-4v14l-5-4H2ZM15 9l5 5m0-5-5 5",
  copy: "M8 8h11v12H8ZM14 5V2H3v12h2",
  link: "m9 7 3-3a4.25 4.25 0 0 1 6 6l-3 3M7 9l-3 3a4.25 4.25 0 0 0 6 6l3-3M8 14l6-6",
  window: "M2 4h18v14H2ZM2 8h18M5 6h1m2 0h1",
  sleeping: "M17 15A8 8 0 0 1 7 4a8 8 0 1 0 10 11ZM13 4h5l-5 6h5",
};

/** @param {keyof typeof paths} name */
export function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 22 22");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(svg.namespaceURI, "path");
  path.setAttribute("d", paths[name]);
  svg.append(path);
  return svg;
}

/** @param {string} host @param {string} url @returns {keyof typeof paths} */
export function siteIcon(host, url) {
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(host)) return "terminal";
  if (/^(mail|inbox|outlook)\./.test(host)) return "mail";
  if (/^(music|open\.spotify|soundcloud)\./.test(host)) return "music";
  if (host === "youtu.be" || /^(youtube|vimeo|twitch|netflix)\./.test(host))
    return "play";
  if (/^(docs?|developer|wiki|manual)\.|\.wikipedia\./.test(host))
    return "book";
  if (/^(github|gitlab|codeberg|bitbucket|stackoverflow|npmjs)\./.test(host))
    return "code";
  if (/^(chat|chatgpt|claude|discord|slack)\.|\.slack\./.test(host))
    return "chat";
  if (/^(google|bing|duckduckgo)\./.test(host)) return "search";
  if (url.startsWith("file:") || /\.pdf($|[?#])/i.test(url)) return "file";
  if (/^(about|chrome|moz-extension|chrome-extension):/.test(url))
    return "window";
  return "globe";
}
