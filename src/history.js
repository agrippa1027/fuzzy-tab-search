import { matchPage, parse } from "./search.js";
import { webUrl } from "./sites.js";

/** @typedef {{kind: "history" | "link", url: string, title: string, lastVisitTime?: number, titleMatches: number[], urlMatches: number[]}} LinkResult */

/** @param {string} query @param {string} scope */
export function historyQuery(query, scope) {
  if (scope || query.length > 512) return;
  const { terms, filters } = parse(query);
  if (filters.size || terms.reduce((n, term) => n + term.chars.length, 0) < 2)
    return;
  return { text: query.replaceAll('"', "").trim(), terms };
}

/**
 * @param {chrome.history.HistoryItem[]} items
 * @param {import("./search.js").Term[]} terms
 * @returns {LinkResult[]}
 */
function rank(items, terms) {
  // The native search and recent snapshot can contain different visits to
  // the same page. Keep its newest matching visit, regardless of match score.
  items.sort((a, b) => (b.lastVisitTime ?? 0) - (a.lastVisitTime ?? 0));
  const seen = new Set();
  /** @type {LinkResult[]} */
  const matches = [];
  for (const item of items) {
    const url = item.url && webUrl(item.url);
    if (!url || seen.has(url)) continue;
    const match = matchPage(item.title, url, terms);
    if (!match) continue;
    seen.add(url);
    matches.push({
      kind: "history",
      titleMatches: match.titleMatches,
      urlMatches: match.urlMatches,
      url,
      title: item.title || url,
      lastVisitTime: item.lastVisitTime ?? 0,
    });
  }
  return matches;
}

// Runs in the background or the standalone extension page. Keep the raw
// snapshot here and never send history to the host page's content script.
export class HistorySearch {
  /** @type {Promise<chrome.history.HistoryItem[]> | undefined} */
  recent;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  timer;
  revision = 0;
  pending = false;

  /** @param {typeof chrome.history} history @param {() => void} [onRemoved] */
  constructor(history, onRemoved) {
    this.history = history;
    this.onRemoved = () => {
      this.cancel();
      this.recent = undefined;
      onRemoved?.();
    };
    history.onVisitRemoved?.addListener(this.onRemoved);
  }

  dispose() {
    this.cancel();
    this.recent = undefined;
    this.history.onVisitRemoved?.removeListener(this.onRemoved);
  }

  cancel() {
    clearTimeout(this.timer);
    this.revision++;
    this.pending = false;
  }

  /**
   * @param {string} query @param {string} scope
   * @param {(matches: LinkResult[]) => void} success @param {() => void} failure
   */
  request(query, scope, success, failure) {
    this.cancel();
    const request = historyQuery(query, scope);
    if (!request) return;
    const revision = this.revision;
    this.pending = true;
    this.timer = setTimeout(async () => {
      let matches;
      try {
        // Native search finds older titles. A bounded recent set also covers
        // fuzzy initials the browser's substring search wouldn't return.
        this.recent ??= this.history.search({
          text: "",
          startTime: 0,
          maxResults: 250,
        });
        const [older, recent] = await Promise.all([
          this.history.search({
            text: request.text,
            startTime: 0,
            // Omitting maxResults would silently truncate matches to 100.
            // Request the full range of the API's signed integer field.
            maxResults: 0x7fffffff,
          }),
          this.recent,
        ]);
        if (revision !== this.revision) return;
        matches = rank(older.concat(recent), request.terms);
      } catch {
        if (revision !== this.revision) return;
        this.pending = false;
        this.recent = undefined;
        return failure();
      }
      this.pending = false;
      success(matches);
    }, 100);
  }
}
