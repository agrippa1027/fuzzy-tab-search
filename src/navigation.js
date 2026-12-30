import { createIndex } from "./search.js";
import { webUrl } from "./sites.js";

/** @typedef {import("./history.js").LinkResult} LinkResult */
/** @typedef {import("./search.js").Result | LinkResult} PickerResult */

const historyPrefix = /^\s*@history(?:\s+|$)/i;

/** @param {PickerResult} result */
function key(result) {
  return "tab" in result ? result.tab.id : result.url;
}

export class Picker {
  query = "";
  scope = "";
  position = 0;
  currentWindowId = -1;
  index = createIndex([], -1);
  /** @type {string | undefined} */
  directUrl;
  /** @type {PickerResult[]} Ranked tabs and direct links, independent of history replies. */
  primary = [];
  /** @type {PickerResult[]} */
  results = [];
  /** @type {LinkResult[]} */
  history = [];
  pasted = false;

  get selected() {
    return this.results[this.position];
  }

  get historyOnly() {
    return !this.scope && historyPrefix.test(this.query);
  }

  get historyText() {
    return this.query.replace(historyPrefix, "");
  }

  get wantsHistory() {
    return !this.scope && !this.directUrl;
  }

  get historyCount() {
    return this.results.length - this.primary.length;
  }

  /** @param {chrome.tabs.Tab[]} tabs @param {number} windowId */
  refresh(tabs, windowId) {
    this.currentWindowId = windowId;
    this.index = createIndex(tabs, windowId);
    this.primary = this.tabAndLinkMatches();
    this.update();
  }

  /** @param {LinkResult[]} matches */
  setHistory(matches) {
    this.history = matches;
    this.update();
  }

  update() {
    // Enter on open still switches back even when pins occupy the first rows.
    const id = this.selected
      ? key(this.selected)
      : this.query || this.scope
        ? undefined
        : this.index.previousTabId;
    // Keep the two rankings separate. Only selectable rows enter the keyboard loop.
    this.results = this.primary;
    if (this.wantsHistory && this.history.length) {
      const closed = this.history.filter(
        (row) => !this.index.byUrl.has(row.url),
      );
      this.results = this.primary.concat(closed);
    }
    // Async history and live tab updates must not move the user's selection.
    const next = this.results.findIndex((result) => key(result) === id);
    // Closing the last matching tab in the list should prefer another open tab.
    const count =
      typeof id === "number" && this.primary.length
        ? this.primary.length
        : this.results.length;
    this.position =
      next < 0 ? Math.max(0, Math.min(this.position, count - 1)) : next;
  }

  /** @returns {PickerResult[]} */
  tabAndLinkMatches() {
    if (this.historyOnly) return [];
    const { query, scope, index, directUrl: url } = this;
    // Keep very long pasted links intact without fuzzy matching thousands of characters.
    const tabs = query.length <= 512 ? index.search(query, scope) : [];
    /** @type {PickerResult[]} */
    const results = [...tabs];
    if (url) {
      const exact = index.byUrl.get(url);
      const match = tabs.find(({ tab }) => tab === exact);
      const destination =
        match ??
        (exact
          ? {
              tab: exact,
              titleMatches: [],
              urlMatches: [],
              duplicate: index.duplicates.has(url),
            }
          : {
              kind: /** @type {const} */ ("link"),
              url,
              title: url,
              titleMatches: [],
              urlMatches: [],
            });
      // Dotted titles like "node.js" can be tab searches. A pasted address,
      // explicit scheme or path always selects its exact destination.
      if (this.pasted || /[:/?#]/.test(query) || exact) {
        if (match) results.splice(results.indexOf(match), 1);
        results.unshift(destination);
      } else {
        results.push(destination);
      }
    }
    return results;
  }

  /** @param {string} query @param {string} [scope] @param {boolean} [pasted] */
  search(query, scope = this.scope, pasted = false) {
    this.query = query;
    this.scope = scope;
    this.pasted = pasted;
    this.directUrl = scope ? undefined : webUrl(query, true);
    this.history = [];
    this.primary = this.tabAndLinkMatches();
    this.results = this.primary;
    this.position = 0;
  }

  /** @param {number} delta */
  move(delta) {
    const n = this.results.length;
    if (!n) return;
    this.position =
      Math.abs(delta) === 1
        ? (this.position + delta + n) % n
        : Math.max(0, Math.min(n - 1, this.position + delta));
  }
}
