import { providers } from "../../suggestions/catalog.js";
import { icon } from "../icons.js";

/** @param {string} text @param {number} index */
function option(text, index) {
  const row = document.createElement("div");
  row.className = "row";
  row.id = "site-option-" + index;
  row.dataset.index = String(index);
  row.role = "option";
  row.ariaSelected = String(index === 0);
  const title = document.createElement("span");
  title.className = "title";
  title.dir = "auto";
  title.textContent = text;
  row.append(icon("search"), title);
  if (index === 0) {
    const label = document.createElement("span");
    label.className = "domain";
    label.textContent = "Search as typed";
    row.append(label);
  }
  return row;
}

// Separate from the tab list so navigating a query never moves the selected tab.
export class SiteSuggestions {
  incognito = true;
  waitingForAccess = false;
  position = 0;
  /** @type {string[]} */
  items = [];

  /** @type {import("../../suggestions/client.js").SuggestionClient | undefined} */
  client;

  /** @param {import("./view.js").PickerView} view @param {() => void} onChange */
  constructor(view, onChange) {
    this.onChange = onChange;
    this.input = view.input;
    this.list = view.el("#site-suggestions");
    this.settings = view.el("[data-action=suggestions]");
  }

  /** @param {import("../../suggestions/client.js").SuggestionClient | undefined} client */
  setClient(client) {
    this.client = client;
    this.updateSettings();
    if (!this.host || !client?.hosts.has(this.host)) this.clear();
    else if (this.waitingForAccess) this.request();
  }

  updateSettings() {
    this.settings.hidden = !this.host || this.incognito;
    if (!this.host) return;
    const enabled = !!this.client?.hosts.has(this.host);
    this.settings.textContent = enabled ? "Suggestions on" : "Suggestions off";
    this.settings.dataset.enabled = String(enabled);
  }

  /** @param {string} [host] */
  setSite(host) {
    this.clear();
    this.host = host && providers.has(host) ? host : undefined;
    this.updateSettings();
  }

  get selected() {
    return this.items[this.position];
  }

  get activeId() {
    return this.list.children[this.position]?.id;
  }

  // Enter preserves the typed query until navigation. Right can immediately
  // fill the first suggestion, even if it corrects a misspelling.
  get completion() {
    return this.items[this.position || 1];
  }

  clear() {
    this.waitingForAccess = false;
    if (this.host) this.lock();
    this.hide();
  }

  // Keyboard navigation and a mouse press both commit to the visible ordering.
  lock() {
    this.client?.cancel();
  }

  hide() {
    if (this.list.hidden) return;
    this.list.hidden = true;
    this.list.replaceChildren();
    this.items.length = 0;
    this.position = 0;
    this.onChange();
  }

  request() {
    if (!this.host || this.input.readOnly) return;
    // A paste can beat the initial permission check. Only retry if the user
    // is still editing this search when the background confirms access.
    this.waitingForAccess = !this.client;
    if (!this.client) return;
    const query = this.input.value;
    const local = this.client.request(this.host, query, (items) => {
      // Don't move a result under someone already navigating the list.
      if (items.length && this.position === 0) this.show(query, items);
    });
    // Reset any previous selection before Enter can act on the new query.
    if (local) this.show(query, local);
    else this.hide();
  }

  /** @param {string} query @param {string[]} items */
  show(query, items) {
    const next = [query, ...items];
    const rows = this.list.children;
    if (this.position) rows[this.position].ariaSelected = "false";
    this.position = 0;
    for (let i = 0; i < next.length; i++) {
      if (!rows[i]) this.list.append(option(next[i], i));
      else if (this.items[i] !== next[i])
        rows[i].children[1].textContent = next[i];
    }
    while (rows.length > next.length) rows[rows.length - 1].remove();
    this.items = next;
    rows[0].ariaSelected = "true";
    this.list.hidden = false;
    this.list.scrollTop = 0;
    this.onChange();
  }

  /** @param {string} action */
  move(action) {
    const count = this.items.length;
    if (!count) return;
    if (action === "page-up") this.select(0);
    if (action === "page-down") this.select(count - 1);
    if (action === "next") this.select((this.position + 1) % count);
    if (action === "previous") this.select((this.position + count - 1) % count);
  }

  /** @param {number} index */
  select(index) {
    const row = this.list.children[index];
    if (!row || index === this.position) return;
    this.lock();
    this.list.children[this.position].ariaSelected = "false";
    this.position = index;
    row.ariaSelected = "true";
    row.scrollIntoView({ block: "nearest" });
    this.onChange();
  }
}
