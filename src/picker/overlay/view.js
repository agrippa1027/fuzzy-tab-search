import { defaults, keyMap, readShortcuts } from "../../core/keyboard.js";
import { suggestSite } from "../../core/sites.js";
import { icon } from "../icons.js";
import markup from "./template.html?raw";

/** @typedef {import("../../core/navigation.js").Picker} Picker */
/** @typedef {import("../../core/sites.js").Site} Site */
/** @typedef {import("./history.js").PickerHistory} PickerHistory */

const emptyMessages = new Map([
  ["@pinned", "No pinned tabs"],
  ["@audio", "No tabs playing audio"],
  ["@dupes", "No duplicate URLs"],
]);

/** @param {Picker} picker @param {PickerHistory} history @param {string} shortcut */
function emptyMessage(picker, history, shortcut) {
  const { query, scope } = picker;
  if (!query) return emptyMessages.get(scope) ?? "No open tabs";
  if (history.source?.pending) return "Searching history…";
  if (picker.historyOnly) {
    if (history.button.hidden)
      return "History is unavailable in private windows";
    if (!history.enabled) return `Turn on History with ${shortcut}`;
    if (picker.historyText.trim().length < 2)
      return "Type at least two characters after @history";
    return "No matching history";
  }
  return history.enabled && !scope ? "No matches" : "No matching tabs";
}

// The prompt, active list and help panel share one combobox. This view owns its
// accessibility state so hidden options can never remain the active descendant.
export class PickerView {
  keys = defaults;
  /** @type {Site | undefined} */
  siteHint;
  /** @type {Site | undefined} */
  target;

  constructor() {
    // A content script can outlive many pickers. Parse only on open.
    const template = new DOMParser().parseFromString(markup, "text/html");
    const dialog = template.querySelector("dialog");
    if (!dialog) throw new Error("Missing picker dialog");
    this.dialog = dialog;
    this.input = /** @type {HTMLInputElement} */ (this.el(".search"));
    this.ghost = this.el(".completion");
    this.help = this.el(".help");
    this.setup = this.el(".setup");
    this.scopes = [...dialog.querySelectorAll("button[data-scope]")];
    this.count = this.el(".count strong");
    this.detail = this.el(".count span");
    this.empty = this.el(".empty");
    this.emptyText = this.el(".empty strong");
    this.reset = this.el("[data-action=reset]");
    this.helpKey = this.el("footer [data-action=help] kbd");
    this.hint = this.el("#suggestion");
    this.cycle = this.el(".cycle");
    for (const el of dialog.querySelectorAll("[data-icon]")) {
      const name = /** @type {Parameters<typeof icon>[0]} */ (
        el.getAttribute("data-icon")
      );
      el.append(icon(name));
    }
    for (const button of dialog.querySelectorAll("button"))
      button.tabIndex = -1;
  }

  /** @param {string} selector */
  el(selector) {
    const el = this.dialog.querySelector(selector);
    if (!(el instanceof HTMLElement)) throw new Error("Missing " + selector);
    return el;
  }

  /** @param {unknown} saved */
  applyShortcuts(saved) {
    const keys = readShortcuts(saved);
    this.keys = keys;
    if (keys !== defaults) this.controls = keyMap(keys);
    for (const label of this.dialog.querySelectorAll("[data-key]")) {
      const action = /** @type {keyof typeof keys} */ (
        label.getAttribute("data-key")
      );
      label.textContent = keys[action];
    }
    this.cycle.title = `Cycle filters (${keys.forward} or ${keys.back})`;
    this.el(".preview [data-action=copy]").title = `Copy URL (${keys.copy})`;
    this.el(".preview [data-action=close]").title = `Close tab (${keys.close})`;
  }

  /** @param {string} scope */
  setScope(scope) {
    for (const button of this.scopes) {
      const active = button.getAttribute("data-scope") === scope;
      button.ariaPressed = String(active);
      if (active)
        button.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    this.input.focus();
  }

  /** @param {string} scope @param {number} direction */
  nextScope(scope, direction) {
    const i = this.scopes.findIndex(
      (button) => button.getAttribute("data-scope") === scope,
    );
    const next = (i + direction + this.scopes.length) % this.scopes.length;
    return this.scopes[next].getAttribute("data-scope") || "";
  }

  /** @param {Picker} picker @param {PickerHistory} history @param {number} total */
  renderTabs(picker, history, total) {
    const { results, scope, primary, historyCount, directUrl, index, query } =
      picker;
    if (this.setup.hidden) {
      const prompt = scope
        ? "Search tabs"
        : history.enabled
          ? "Search tabs, type @history or paste a link"
          : "Search tabs or paste a link";
      if (this.input.ariaLabel !== prompt) {
        this.input.placeholder = prompt + "…";
        this.input.ariaLabel = prompt;
      }
    }

    this.count.textContent = String(primary.length || historyCount);
    if (historyCount && primary.length) {
      const tabs = primary.length === 1 ? "tab" : "tabs";
      this.detail.textContent = ` ${tabs} · ${historyCount} from history`;
    } else if (historyCount || (directUrl && !index.byUrl.has(directUrl))) {
      this.detail.textContent = results.length === 1 ? " result" : " results";
    } else this.detail.textContent = " / " + total;

    this.helpKey.textContent = this.input.value ? this.keys.help : "?";
    this.empty.hidden = results.length > 0;
    if (!results.length)
      this.emptyText.textContent = emptyMessage(
        picker,
        history,
        this.keys.history,
      );
    this.reset.hidden = !scope && !query;
    this.showHint(scope ? undefined : suggestSite(query));
  }

  /** @param {Site} [site] */
  showHint(site) {
    if (this.siteHint?.host === site?.host) return;
    this.siteHint = site;
    this.hint.hidden = !site;
    this.cycle.hidden = !!site;
    if (site) {
      this.el("#suggestion .name").textContent = "Search " + site.name;
      this.el("#suggestion .via").hidden = !site.viaGoogle;
      this.input.setAttribute("aria-describedby", "suggestion");
    } else this.input.removeAttribute("aria-describedby");
  }

  /** @param {string} query @param {Site} [site] */
  setSite(query, site) {
    this.target = site;
    this.dialog.classList.toggle("site-mode", !!site);
    this.el(".target").hidden = !site;
    this.el(".target .name").textContent = site?.name ?? "";
    this.el(".target .via").hidden = !site?.viaGoogle;
    this.input.value = site ? "" : query;
    this.input.setAttribute(
      "aria-controls",
      site ? "site-suggestions" : "results",
    );
    this.updateBackButton();
    if (site) {
      this.input.maxLength = 512;
      this.input.placeholder = "Search…";
      this.input.ariaLabel =
        "Search " + site.name + (site.viaGoogle ? " via Google" : "");
      this.helpKey.textContent = this.keys.help;
      this.showHint();
    } else this.input.removeAttribute("maxlength");
    this.input.focus();
  }

  toggleHelp() {
    this.help.hidden = !this.help.hidden;
    this.dialog.classList.toggle("help-open", !this.help.hidden);
    this.updateBackButton();
  }

  updateBackButton() {
    const back = !this.help.hidden || !!this.target;
    this.el("footer [data-action=dismiss] span").textContent = back
      ? "back"
      : "dismiss";
    const button = this.el(".prompt [data-action=dismiss]");
    button.title = back ? "Back (Esc)" : "Dismiss (Esc)";
    button.ariaLabel = button.title;
  }

  /** @param {Picker} picker @param {import("./site-suggestions.js").SiteSuggestions} suggestions */
  syncInput(picker, suggestions) {
    const readOnly = !this.help.hidden || !this.setup.hidden;
    this.input.readOnly = readOnly;
    this.input.ariaExpanded = String(
      !readOnly && (!this.target || !suggestions.list.hidden),
    );
    let id;
    if (!readOnly) {
      if (this.target) id = suggestions.activeId;
      else if (picker.selected) id = "result-" + picker.position;
    }
    if (id) this.input.setAttribute("aria-activedescendant", id);
    else this.input.removeAttribute("aria-activedescendant");
    this.renderCompletion(picker, suggestions.completion);
  }

  /** @param {Picker} picker @param {string} [completion] */
  renderCompletion(picker, completion) {
    // A site hint always wins, even if history arrives after typing.
    const { selected: row } = picker;
    const site = this.siteHint;
    if (this.ghost.firstChild) this.ghost.replaceChildren();
    let candidates;
    if (this.target) {
      if (!completion) return;
      candidates = [completion];
    } else if (site) candidates = [site.name, site.host];
    else if (row && "kind" in row && row.kind === "history") {
      candidates = [
        row.title,
        row.url,
        row.url.replace(/^https?:\/\/(www\.)?/i, ""),
      ];
    } else return;
    const typed = (
      this.target ? this.input.value : picker.historyText
    ).toLowerCase();
    const text = candidates.find(
      (value) => value.slice(0, typed.length).toLowerCase() === typed,
    );
    if (text && text.length > typed.length) {
      const prefix = document.createElement("span");
      prefix.textContent = this.input.value;
      this.ghost.append(prefix, text.slice(typed.length));
    }
  }
}
