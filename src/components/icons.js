const paths = {
  search: "M16 9.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0ZM14 14l6 6",
  close: "m5 5 12 12M17 5 5 17",
  arrow: "m8 5 6 6-6 6",
  pin: "m13 3 6 6m-5-5-6 5-3-1-2 2 9 9 2-2-1-3 5-6M3 19l5-5",
  speaker: "M2 8h4l5-4v14l-5-4H2ZM15 8q3 3 0 6M18 5q5 6 0 12",
  muted: "M2 8h4l5-4v14l-5-4H2ZM15 9l5 5m0-5-5 5",
  copy: "M8 8h11v12H8ZM14 5V2H3v12h2",
  history: "M3 11a8 8 0 1 1 2 5M3 5v6h6M11 6v5l4 2",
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
