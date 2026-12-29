import { icon } from "../icons.js";

/** @typedef {import("../../navigation.js").PickerResult} Result */

/** Append untrusted tab strings as text. Only adjacent matches share a mark.
 * @param {HTMLElement} element @param {string} text @param {number[]} indices */
export function highlight(element, text, indices) {
  element.replaceChildren();
  let from = 0;
  for (let i = 0; i < indices.length; i++) {
    const start = indices[i];
    if (start > from) element.append(text.slice(from, start));
    while (indices[i + 1] === indices[i] + 1) i++;
    from = indices[i] + 1;
    const mark = document.createElement("mark");
    mark.textContent = text.slice(start, from);
    element.append(mark);
  }
  element.append(text.slice(from));
}

/** @param {string} url */
function hostname(url) {
  try {
    const { hostname, protocol } = new URL(url);
    return hostname.replace(/^www\./i, "") || protocol.slice(0, -1);
  } catch {
    return "";
  }
}

/** @param {number | undefined} lastAccessed */
function elapsed(lastAccessed) {
  if (!lastAccessed) return "";
  const minutes = Math.floor((Date.now() - lastAccessed) / 60000);
  if (minutes < 1) return "<1m";
  if (minutes < 60) return minutes + "m";
  if (minutes < 1440) return Math.floor(minutes / 60) + "h";
  return Math.floor(minutes / 1440) + "d";
}

/** @param {string} name */
function span(name) {
  const el = document.createElement("span");
  el.className = name;
  return el;
}

/** @param {Result} result @param {number} currentWindowId */
export function tabRow(result, currentWindowId) {
  const { titleMatches, urlMatches } = result;
  const entry = "tab" in result ? result.tab : result;
  const row = document.createElement("div");
  row.className = "row";
  row.setAttribute("role", "option");
  const url = entry.url || "";
  const host = hostname(url);
  const name = entry.title || host || "Untitled tab";

  const title = span("title");
  title.dir = "auto";
  highlight(title, name, titleMatches);
  const domain = span("domain");
  // Reveal the matching path when the user's query goes beyond the host.
  const start = url.indexOf(host);
  const end = start + host.length;
  if (
    urlMatches.length &&
    (urlMatches[0] < start || urlMatches[urlMatches.length - 1] >= end)
  ) {
    const from = Math.max(0, urlMatches[0] - 6);
    const preview = url.slice(from);
    highlight(
      domain,
      preview,
      urlMatches.map((i) => i - from),
    );
    if (from) domain.prepend("…");
  } else {
    highlight(
      domain,
      host,
      urlMatches.map((i) => i - start),
    );
  }

  const flags = span("flags");
  /** @type {string[]} */
  const labels = [];
  /** @param {Parameters<typeof icon>[0]} glyph @param {string} label */
  function flag(glyph, label) {
    flags.append(icon(glyph));
    labels.push(label);
  }
  const age = span("age");
  if ("tab" in result) {
    const { tab, duplicate } = result;
    if (tab.windowId !== currentWindowId) flag("window", "Other window");
    if (duplicate) flag("copy", "Duplicate");
    if (tab.discarded) flag("sleeping", "Sleeping");
    if (tab.pinned) flag("pin", "Pinned");
    if (tab.mutedInfo?.muted) flag("muted", "Muted");
    else if (tab.audible) flag("speaker", "Playing audio");
    if (tab.active && tab.windowId === currentWindowId) {
      age.textContent = "here";
      age.classList.add("current");
      labels.push("Current tab");
    } else {
      age.textContent = elapsed(tab.lastAccessed);
    }
  } else if (result.kind === "history") {
    flag("history", "History");
    flags.append("History");
    age.textContent = elapsed(result.lastVisitTime);
  } else {
    flag("link", "Open link");
    flags.append("Open link");
  }
  flags.title = labels.join(", ");
  row.setAttribute("aria-label", [name, host, ...labels].join(", "));
  row.title = name + "\n" + url;
  row.append(icon("arrow"), title, flags, domain, age);
  return row;
}
