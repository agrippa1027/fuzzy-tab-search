import { createIndex } from "./search.js";
import { suggestSite, webUrl } from "./sites.js";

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
  results = this.primary;
  /** @type {LinkResult[]} */
  history = [];
  pasted = false;
  /** @type {string | undefined} */
  chosenHistoryUrl;
  /** @type {import("./sites.js").Site | undefined} */
  suggestedSite;

  get selected() {
    return this.results[this.position];
  }

  get selectedHistory() {
    const row = this.selected;
    if (row && "kind" in row && row.kind === "history") return row;
  }

  get completion() {
    // Only an explicit choice can replace a site hint with a history URL.
    // A late history reply or a tab closing can also change the selected row.
    const history = this.selectedHistory;
    if (history && history.url === this.chosenHistoryUrl) return history;
    return this.suggestedSite ?? history;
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

  /** @param {import("./search.js").Tab[]} tabs @param {number} windowId */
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
    // Keep the ranked tabs intact when history arrives or is cleared.
    this.results = this.primary;
    if (this.wantsHistory && this.history.length) {
      this.results = this.primary.slice();
      for (const row of this.history) {
        if (!this.index.byUrl.has(row.url)) this.results.push(row);
      }
    }
    if (id === undefined || (this.selected && key(this.selected) === id))
      return;
    // An exact tab can replace a link or history result during a refresh.
    const target =
      typeof id === "string" ? (this.index.byUrl.get(id)?.id ?? id) : id;
    const next = this.results.findIndex((result) => key(result) === target);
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
    /** @type {PickerResult[]} */
    const results = query.length <= 512 ? index.search(query, scope) : [];
    if (!url) return results;

    const exact = index.byUrl.get(url);
    if (exact) {
      const i = results.findIndex((row) => "tab" in row && row.tab === exact);
      if (i < 0) {
        results.unshift({
          tab: exact,
          titleMatches: [],
          urlMatches: [],
          duplicate: index.duplicates.has(url),
        });
      } else if (i > 0) results.unshift(...results.splice(i, 1));
      return results;
    }

    // Dotted titles like "node.js" can be tab searches. A pasted address,
    // explicit scheme or path always selects its exact destination.
    /** @type {LinkResult} */
    const link = {
      kind: "link",
      url,
      title: url,
      titleMatches: [],
      urlMatches: [],
    };
    if (this.pasted || /[:/?#]/.test(query)) results.unshift(link);
    else results.push(link);
    return results;
  }

  /** @param {string} query @param {string} [scope] @param {boolean} [pasted] */
  search(query, scope = this.scope, pasted = false) {
    this.query = query;
    this.scope = scope;
    this.pasted = pasted;
    this.chosenHistoryUrl = undefined;
    this.suggestedSite = scope ? undefined : suggestSite(query);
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
    this.chosenHistoryUrl = this.selectedHistory?.url;
  }
}
