import { icon } from "./icons.js";

/** @typedef {import("../core/navigation.js").PickerResult} Result */

/** Append untrusted tab strings as text. Only adjacent matches share a mark.
 * @param {HTMLElement} element @param {string} text @param {readonly number[]} indices
 * @param {number} [offset] Start of the displayed excerpt in the original text. */
export function highlight(element, text, indices, offset = 0) {
  if (!indices.length) {
    element.textContent = text;
    return;
  }
  element.replaceChildren();
  let from = 0;
  for (let i = 0; i < indices.length; i++) {
    const start = indices[i] - offset;
    if (start > from) element.append(text.slice(from, start));
    while (indices[i + 1] === indices[i] + 1) i++;
    from = indices[i] + 1 - offset;
    const mark = document.createElement("mark");
    mark.textContent = text.slice(start, from);
    element.append(mark);
  }
  if (from < text.length) element.append(text.slice(from));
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
  const host = url && hostname(url);
  const name = entry.title || host || "Untitled tab";

  const title = span("title");
  title.dir = "auto";
  highlight(title, name, titleMatches);
  const domain = span("domain");
  const start = urlMatches.length ? url.indexOf(host) : 0;
  if (
    urlMatches.length &&
    (start < 0 ||
      urlMatches[0] < start ||
      urlMatches[urlMatches.length - 1] >= start + host.length)
  ) {
    // Reveal the matching path when the query goes beyond the host.
    const from = Math.max(0, urlMatches[0] - 6);
    highlight(domain, url.slice(from), urlMatches, from);
    if (from) domain.prepend("…");
  } else {
    highlight(domain, host, urlMatches, start);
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
    labels.push("History");
    age.textContent = elapsed(result.lastVisitTime);
  } else {
    flag("link", "Open link");
    flags.append("Open link");
  }
  flags.title = labels.join(", ");
  const label =
    host && name !== host && name !== url ? name + ", " + host : name;
  row.ariaLabel = flags.title ? label + ", " + flags.title : label;
  row.title = name === url || !url ? name : name + "\n" + url;
  row.append(icon("arrow"), title, flags, domain, age);
  return row;
}
