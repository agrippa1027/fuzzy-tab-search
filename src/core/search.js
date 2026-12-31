import { parse, prepare, matchFields, NO_HIGHLIGHTS } from "./matching.js";

// Only the fields sent to the picker by the background tab subscription.
/**
 * @typedef {object} Tab
 * @property {number} id
 * @property {number} windowId
 * @property {number} index
 * @property {string} title
 * @property {string} url
 * @property {boolean} active
 * @property {boolean} pinned
 * @property {number} [lastAccessed]
 * @property {boolean} [audible]
 * @property {boolean} [discarded]
 * @property {{muted: boolean}} [mutedInfo]
 */
/** @typedef {import("./matching.js").Field} Field */
/** @typedef {{ tab: Tab, duplicate: boolean, titleMatches: readonly number[], urlMatches: readonly number[] }} Result */
/** @typedef {{tab: Tab, duplicate: boolean, title?: Field, url?: Field}} Entry */

/**
 * Keep tabs in display order. Normalize each field only when text is queried.
 * @param {readonly Tab[]} tabs
 * @param {number} currentWindowId
 */
export function createIndex(tabs, currentWindowId) {
  /** @param {Tab} tab */
  const isCurrent = (tab) =>
    Number(tab.active === true && tab.windowId === currentWindowId);
  /** @param {Tab} a @param {Tab} b */
  const byRecency = (a, b) =>
    isCurrent(a) - isCurrent(b) ||
    (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0);
  /** @type {Map<string, Tab>} */
  const byUrl = new Map();
  const duplicates = new Set();
  let previous;
  for (const tab of tabs) {
    if (!previous || byRecency(tab, previous) < 0) previous = tab;
    if (!tab.url) continue;
    if (byUrl.has(tab.url)) duplicates.add(tab.url);
    else byUrl.set(tab.url, tab);
  }

  /** @param {Tab} a @param {Tab} b */
  const pinnedFirst = (a, b) => Number(!!b.pinned) - Number(!!a.pinned);
  /** @type {Entry[]} */
  const entries = [...tabs]
    .sort((a, b) => pinnedFirst(a, b) || byRecency(a, b))
    .map((tab) => ({
      tab,
      duplicate: duplicates.has(tab.url),
      title: undefined,
      url: undefined,
    }));

  /**
   * @param {string} query
   * @param {string} [scope] Additional filter token selected in the UI.
   * @returns {Result[]}
   */
  function search(query, scope = "") {
    const { terms, filters } = parse(query);
    if (scope) filters.add(scope.toLowerCase());
    const here = filters.has("@here");
    const pinned = filters.has("@pinned");
    const audio = filters.has("@audio");
    const muted = filters.has("@muted");
    const sleeping = filters.has("@sleeping");
    const dupes = filters.has("@dupes");
    const results = [];
    const ranked = [];
    for (const entry of entries) {
      const { tab, duplicate } = entry;
      if (
        (pinned && !tab.pinned) ||
        (audio && !tab.audible) ||
        (muted && !tab.mutedInfo?.muted) ||
        (sleeping && !tab.discarded) ||
        (dupes && !duplicate) ||
        (here && tab.windowId !== currentWindowId)
      )
        continue;
      if (!terms.length) {
        results.push({
          tab,
          duplicate,
          titleMatches: NO_HIGHLIGHTS,
          urlMatches: NO_HIGHLIGHTS,
        });
        continue;
      }
      entry.title ??= prepare(tab.title === tab.url ? "" : tab.title);
      entry.url ??= prepare(tab.url, true);
      const matched = matchFields(entry.title, entry.url, terms);
      if (!matched) continue;
      const { score, titleMatches, urlMatches } = matched;
      ranked.push({
        score,
        result: { tab, duplicate, titleMatches, urlMatches },
      });
    }
    if (!terms.length) return results;
    // Rank matches within each group, preserving MRU order for ties.
    ranked.sort(
      (a, b) => pinnedFirst(a.result.tab, b.result.tab) || b.score - a.score,
    );
    return ranked.map(({ result }) => result);
  }

  return { search, byUrl, duplicates, previousTabId: previous?.id };
}
