import { createIndex } from "./search.js";

export class Picker {
  query = "";
  scope = "";
  position = 0;
  currentWindowId = -1;
  index = createIndex([], -1);
  results = this.index.search("");

  get selected() {
    return this.results[this.position];
  }

  /** @param {chrome.tabs.Tab[]} tabs @param {number} windowId */
  refresh(tabs, windowId) {
    this.currentWindowId = windowId;
    this.index = createIndex(tabs, windowId);
    // Enter on open still switches back even when pins occupy the first rows.
    const id =
      this.selected?.tab.id ??
      (this.query || this.scope ? undefined : this.index.previousTabId);
    this.results = this.index.search(this.query, this.scope);
    // Preserve the same tab through reorders. After close, choose its
    // successor, or the last remaining row if the tab was at the end.
    const next = this.results.findIndex(({ tab }) => tab.id === id);
    this.position =
      next < 0
        ? Math.max(0, Math.min(this.position, this.results.length - 1))
        : next;
  }

  /** @param {string} query @param {string} [scope] */
  search(query, scope = this.scope) {
    this.query = query;
    this.scope = scope;
    this.results = this.index.search(query, scope);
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
