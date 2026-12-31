import { matchPage, parse } from "./matching.js";
import { webUrl } from "./sites.js";

/** @typedef {{kind: "history" | "link", url: string, title: string, lastVisitTime?: number, titleMatches: readonly number[], urlMatches: readonly number[]}} LinkResult */

/** @param {string} query @param {string} scope */
export function historyQuery(query, scope) {
  if (scope || query.length < 2 || query.length > 512) return;
  // Quoted spaces must never turn into an unbounded search for empty text.
  const text = query.replaceAll('"', "").trim();
  if (!/\S.*\S/u.test(text)) return;
  const { terms, filters } = parse(query);
  if (filters.size || terms.reduce((n, term) => n + term.chars.length, 0) < 2)
    return;
  return { text, terms };
}

/**
 * @param {chrome.history.HistoryItem[]} items
 * @param {import("./matching.js").Term[]} terms
 * @returns {LinkResult[]}
 */
function rank(items, terms) {
  // The native search and recent snapshot can contain different visits to
  // the same page. Keep its newest matching visit, regardless of match score.
  items.sort((a, b) => (b.lastVisitTime ?? 0) - (a.lastVisitTime ?? 0));
  const seen = new Set();
  /** @type {{score: number, result: LinkResult}[]} */
  const ranked = [];
  for (const item of items) {
    const url = item.url && webUrl(item.url);
    if (!url || seen.has(url)) continue;
    const match = matchPage(item.title, url, terms);
    if (!match) continue;
    seen.add(url);
    ranked.push({
      score: match.score,
      result: {
        kind: "history",
        titleMatches: match.titleMatches,
        urlMatches: match.urlMatches,
        url,
        title: item.title || url,
        lastVisitTime: item.lastVisitTime ?? 0,
      },
    });
  }
  // Stable sort preserves newest-first order for equally relevant pages.
  ranked.sort((a, b) => b.score - a.score);
  return ranked.map(({ result }) => result);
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

  // Cache the bounded fuzzy search across queries. A failed read can settle
  // after cancellation, even after a newer snapshot has replaced it.
  recentPages() {
    if (this.recent) return this.recent;
    const pages = this.history.search({
      text: "",
      startTime: 0,
      maxResults: 250,
    });
    this.recent = pages;
    pages.catch(() => {
      if (this.recent === pages) this.recent = undefined;
    });
    return pages;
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
        const [recent, older] = await Promise.all([
          this.recentPages(),
          this.history.search({
            text: request.text,
            startTime: 0,
            // Without a limit, the browser returns only the first 100 visits.
            maxResults: 0x7fffffff,
          }),
        ]);
        if (revision !== this.revision) return;
        matches = rank(older.concat(recent), request.terms);
      } catch {
        if (revision !== this.revision) return;
        this.pending = false;
        return failure();
      }
      this.pending = false;
      success(matches);
    }, 100);
  }
}
