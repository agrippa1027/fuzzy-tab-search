import { HistorySearch } from "../../history.js";
import { defaults, keyMap, readShortcuts, shortcut } from "../../keyboard.js";
import { connectPicker } from "../../messages.js";
import { Picker } from "../../navigation.js";
import { suggestSite } from "../../sites.js";
import { icon } from "../icons.js";
import { Modal } from "../modal.js";
import { Preview } from "./preview.js";
import { TabList } from "./list.js";
import markup from "./template.html?raw";
import styles from "./styles.css?raw";

/** @type {chrome.permissions.Permissions} */
const historyPermission = { permissions: ["history"] };

const emptyMessages = new Map([
  ["@pinned", "No pinned tabs"],
  ["@audio", "No tabs playing audio"],
  ["@dupes", "No duplicate URLs"],
]);

/** @typedef {import("../../sites.js").Site} Site */

export class TabSearchOverlay extends Modal {
  picker = new Picker();
  keys = defaults;
  busy = false;
  total = 0;
  ready = false;
  /** @type {Site | undefined} */
  suggestion;
  /** @type {HistorySearch | import("../../history-frame.js").FrameHistory | undefined} */
  history;
  /** @type {Site | undefined} */
  target;
  /** @type {number | undefined} */
  confirmation;
  /** @type {number | undefined} */
  timeout;

  /** @param {string} selector */
  el(selector) {
    const el = this.dialog.querySelector(selector);
    if (!(el instanceof HTMLElement)) throw new Error("Missing " + selector);
    return el;
  }

  /** @param {() => void} onClose
   * @param {{extension?: typeof chrome, frameHistory?: import("../../history-frame.js").FrameHistory}} [options] */
  constructor(onClose, { extension, frameHistory } = {}) {
    // Parse only when we need a picker. An injected tab can outlive many
    // searches, so don't keep a document or stylesheet alive between them.
    const template = new DOMParser().parseFromString(markup, "text/html");
    const dialog = template.querySelector("dialog");
    if (!dialog) throw new Error("Missing picker dialog");
    super(onClose, styles, dialog);
    this.extension = extension;
    this.frameHistory = frameHistory;
    this.input = /** @type {HTMLInputElement} */ (this.el(".search"));
    this.help = this.el(".help");
    this.setup = this.el(".setup");
    this.historyButton = this.el("nav .history");
    this.preview = new Preview(this);
    this.list = new TabList(this.el(".list"), this.picker);
    this.scopes = [...dialog.querySelectorAll("button[data-scope]")];
    for (const el of dialog.querySelectorAll("[data-icon]")) {
      el.append(
        icon(
          /** @type {Parameters<typeof icon>[0]} */ (
            el.getAttribute("data-icon")
          ),
        ),
      );
    }
    for (const button of dialog.querySelectorAll("button")) {
      button.tabIndex = -1;
    }
  }

  open() {
    const { signal } = this.events;
    signal.addEventListener("abort", () => {
      clearTimeout(this.timeout);
      this.list.observer.disconnect();
      this.connection?.disconnect();
      this.history?.dispose();
    });
    try {
      this.show();
      this.input.focus({ preventScroll: true });
      this.connection = connectPicker({
        onTabs: (tabs, windowId, incognito, setupQuery, shortcuts) => {
          this.total = tabs.length;
          this.picker.refresh(tabs, windowId);
          if (!this.ready) {
            this.ready = true;
            this.applyShortcuts(readShortcuts(shortcuts));
            // Leave room for the History heading and keep the viewport
            // height fixed as the scrollable list grows.
            const minRows =
              (this.extension || this.frameHistory) && !incognito ? 6 : 4;
            this.dialog.style.setProperty(
              "--rows",
              String(Math.max(minRows, Math.min(this.total, 10))),
            );
            if (!incognito) return this.initHistory(setupQuery);
          }
          this.render();
        },
        onError: (error) => {
          this.message(error.message, true);
          this.el(".empty strong").textContent = "Unable to read tabs";
        },
      });
    } catch (error) {
      this.close();
      throw error;
    }

    this.bindEvents(signal);
  }

  /** @param {import("../../keyboard.js").Shortcuts} keys */
  applyShortcuts(keys) {
    this.keys = keys;
    if (keys !== defaults) this.controls = keyMap(keys);
    for (const label of this.dialog.querySelectorAll("[data-key]")) {
      const action = /** @type {keyof typeof keys} */ (
        label.getAttribute("data-key")
      );
      label.textContent = keys[action];
    }
    this.el(".cycle").title = `Cycle filters (${keys.forward} or ${keys.back})`;
    this.historyButton.title = `Include browsing history (${keys.history})`;
    this.el(".preview [data-action=copy]").title = `Copy URL (${keys.copy})`;
    this.el(".preview [data-action=close]").title = `Close tab (${keys.close})`;
  }

  /** @param {AbortSignal} signal */
  bindEvents(signal) {
    this.input.addEventListener("input", (event) =>
      this.search(
        undefined,
        event instanceof InputEvent && event.inputType === "insertFromPaste",
      ),
    );
    this.dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      this.act("dismiss");
    });
    this.dialog.addEventListener("mousedown", (event) => {
      if (event.target !== this.input) event.preventDefault();
    });
    this.dialog.addEventListener("click", (event) => {
      event.stopPropagation();
      if (!event.isTrusted || !(event.target instanceof Element)) return;
      const button = event.target.closest("button");
      const row = event.target.closest(".row");
      if (event.target === this.dialog) {
        const bounds = this.dialog.getBoundingClientRect();
        if (
          event.clientX < bounds.left ||
          event.clientX > bounds.right ||
          event.clientY < bounds.top ||
          event.clientY > bounds.bottom
        )
          this.close();
      } else if (button?.dataset.scope !== undefined)
        this.search(button.dataset.scope);
      else if (button?.dataset.action) this.act(button.dataset.action);
      else if (row) {
        this.picker.position = Number(row.getAttribute("data-index"));
        this.updateSelection();
        this.act("activate");
      }
    });
    window.addEventListener(
      "keydown",
      (event) => {
        if (!event.isTrusted || document.activeElement !== this.host) return;
        event.stopImmediatePropagation();
        const action = shortcut(
          event,
          this.input,
          !!this.target,
          this.controls,
        );
        // Keep focus in the search field if Tab was reassigned.
        if (
          event.key === "Tab" &&
          !event.isComposing &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.altKey
        )
          event.preventDefault();
        if (!action || (action === "complete" && !this.completionUrl)) return;
        event.preventDefault();
        if (
          !event.repeat ||
          ["next", "previous", "page-up", "page-down"].includes(action)
        ) {
          this.act(action);
        }
      },
      { capture: true, signal },
    );
    for (const type of ["keyup", "keypress", "beforeinput", "input", "paste"]) {
      this.dialog.addEventListener(type, (event) => event.stopPropagation());
    }
  }

  /** @param {string} [setupQuery] */
  initHistory(setupQuery) {
    this.historyButton.hidden = false;
    if (this.frameHistory) {
      this.frameHistory.onDisabled = () => this.setHistory(false);
      this.frameHistory.onDisableError = () =>
        this.message("Could not change history access", true);
      return this.setHistory(this.frameHistory.enabled);
    }
    if (!this.extension) return this.render();
    if (setupQuery !== undefined) {
      this.input.value = setupQuery;
      this.picker.search(setupQuery);
      this.setup.hidden = false;
      this.input.readOnly = true;
      this.input.ariaExpanded = "false";
      this.input.ariaLabel = `Press ${this.keys.activate} to enable browsing history or Escape to skip`;
    }
    this.render();
    const { permissions } = this.extension;
    /** @param {chrome.permissions.Permissions} removed */
    const afterRemoval = (removed) => {
      if (this.history && removed.permissions?.includes("history"))
        this.setHistory(false);
    };
    permissions.onRemoved.addListener(afterRemoval);
    this.events.signal.addEventListener("abort", () =>
      permissions.onRemoved.removeListener(afterRemoval),
    );
    void permissions.contains(historyPermission).then(
      (allowed) => {
        if (allowed && !this.history) this.setHistory(true);
      },
      () => this.message("Could not check history access", true),
    );
  }

  /** @param {boolean} enabled */
  setHistory(enabled) {
    // The permission prompt may finish after the picker has been dismissed.
    if (this.events.signal.aborted) return;
    this.setup.hidden = true;
    this.input.readOnly = !this.help.hidden;
    this.input.ariaExpanded = String(this.help.hidden && !this.target);
    this.history?.dispose();
    this.history = undefined;
    if (enabled) {
      const removed = () => {
        this.picker.setHistory([]);
        this.searchHistory();
        this.render();
      };
      if (this.frameHistory) {
        this.frameHistory.onRemoved = removed;
        this.history = this.frameHistory;
      } else if (this.extension) {
        this.history = new HistorySearch(this.extension.history, removed);
      }
    }
    this.historyButton.ariaPressed = String(enabled);
    this.el(".history .state").textContent = enabled ? "on" : "off";
    this.historyButton.title = enabled
      ? `Type @history to search closed pages. Turn off history with ${this.keys.history}.`
      : `Include browsing history (${this.keys.history})`;
    if (!enabled) this.picker.setHistory([]);
    this.searchHistory();
    this.render();
    this.input.focus();
  }

  async toggleHistory() {
    if (this.busy || this.historyButton.hidden || !this.connection) return;
    this.busy = true;
    try {
      if (this.frameHistory && this.history) {
        this.frameHistory.port.postMessage({ type: "disable" });
        return;
      }
      if (!this.extension) {
        await this.connection.setupHistory(this.input.value);
        this.close();
        return;
      }
      // Firefox needs a direct user gesture inside an extension document.
      const { permissions } = this.extension;
      if (this.history) {
        if (!(await permissions.remove(historyPermission))) throw new Error();
        if (this.history) this.setHistory(false);
      } else {
        const granted = await permissions.request(historyPermission);
        this.setHistory(granted);
        if (!granted) this.message("History is still off");
      }
    } catch {
      if (!this.setup.hidden) this.setHistory(false);
      this.message("Could not change history access", true);
    } finally {
      this.busy = false;
    }
  }

  searchHistory() {
    if (!this.history || this.target) return;
    if (!this.picker.wantsHistory) return this.history.cancel();
    this.history.request(
      this.picker.historyText,
      this.picker.scope,
      (matches) => {
        this.picker.setHistory(matches);
        this.render();
      },
      () => {
        this.render();
        this.message("Could not read history", true);
      },
    );
  }

  /** @param {string} [scope] @param {boolean} [pasted] */
  search(scope, pasted) {
    this.message("");
    if (this.target) return;
    this.picker.search(this.input.value, scope, pasted);
    this.searchHistory();
    this.render();
    if (scope !== undefined) {
      for (const button of this.scopes) {
        button.ariaPressed = String(
          button.getAttribute("data-scope") === scope,
        );
      }
      this.el("nav [data-scope][aria-pressed=true]").scrollIntoView({
        block: "nearest",
        inline: "nearest",
      });
      this.input.focus();
    }
  }

  get completionUrl() {
    const row = this.picker.selected;
    if (row && "kind" in row && row.kind === "history") return row.url;
  }

  renderSuggestion() {
    const { query, scope } = this.picker;
    const site = this.target || scope ? undefined : suggestSite(query);
    this.suggestion = site;
    const button = this.el("#suggestion");
    button.hidden = !site;
    this.el(".cycle").hidden = !!site;
    if (site) {
      this.el("#suggestion .name").textContent = "Search " + site.name;
      this.el("#suggestion .via").hidden = !site.viaGoogle;
      this.input.setAttribute("aria-describedby", "suggestion");
    } else this.input.removeAttribute("aria-describedby");
    this.renderCompletion();
  }

  renderCompletion() {
    // A site hint always wins, even if history arrives after typing.
    const { selected: row, query } = this.picker;
    const site = this.suggestion;
    const completion = this.el(".completion");
    if (completion.firstChild) completion.replaceChildren();
    const candidates = site
      ? [site.name, site.host]
      : !this.target && row && "kind" in row && row.kind === "history"
        ? [row.title, row.url, row.url.replace(/^https?:\/\/(www\.)?/i, "")]
        : [];
    if (!candidates.length) return;
    const typed = this.picker.historyText.toLowerCase();
    const text = candidates.find(
      (value) => value.slice(0, typed.length).toLowerCase() === typed,
    );
    if (text && text.length > typed.length) {
      const prefix = document.createElement("span");
      prefix.textContent = query;
      completion.append(prefix, text.slice(typed.length));
    }
  }

  /** @param {Site} [site] */
  setSite(site) {
    // Keep the tab query, filter and selection intact until the user returns.
    this.target = site;
    this.dialog.classList.toggle("site-mode", !!site);
    this.message("");
    this.el(".target").hidden = !site;
    this.el(".target .name").textContent = site?.name ?? "";
    this.el(".target .via").hidden = !site?.viaGoogle;
    this.input.value = site ? "" : this.picker.query;
    this.input.ariaExpanded = String(!site);
    this.updateBackButton();
    if (site) {
      this.history?.cancel();
      this.input.maxLength = 512;
      this.input.placeholder = "Search…";
      this.input.ariaLabel =
        "Search " + site.name + (site.viaGoogle ? " via Google" : "");
      this.input.removeAttribute("aria-activedescendant");
      this.el("footer [data-action=help] kbd").textContent = this.keys.help;
      this.renderSuggestion();
    } else {
      this.input.removeAttribute("maxlength");
      this.searchHistory();
      this.render();
    }
    this.input.focus();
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

  render() {
    if (this.target) return;
    const { results, scope, primary, historyCount, directUrl, index } =
      this.picker;
    if (this.setup.hidden) {
      const prompt = scope
        ? "Search tabs"
        : this.history
          ? "Search tabs, type @history or paste a link"
          : "Search tabs or paste a link";
      if (this.input.ariaLabel !== prompt) {
        this.input.placeholder = prompt + "…";
        this.input.ariaLabel = prompt;
      }
    }
    const count = this.el(".count strong");
    const detail = this.el(".count span");
    count.textContent = String(primary.length || historyCount);
    if (historyCount && primary.length) {
      const tabs = primary.length === 1 ? "tab" : "tabs";
      detail.textContent = ` ${tabs} · ${historyCount} from history`;
    } else if (historyCount || (directUrl && !index.byUrl.has(directUrl))) {
      detail.textContent = results.length === 1 ? " result" : " results";
    } else {
      detail.textContent = " / " + this.total;
    }
    this.el("footer [data-action=help] kbd").textContent = this.input.value
      ? this.keys.help
      : "?";
    const empty = !results.length;
    this.el(".empty").hidden = !empty;
    if (empty) this.el(".empty strong").textContent = this.emptyMessage();
    this.el("[data-action=reset]").hidden = !scope && !this.picker.query;
    this.list.reset();
    this.renderSuggestion();
    this.preview.update(this.picker, this.keys);
  }

  emptyMessage() {
    const { query, scope, historyOnly, historyText } = this.picker;
    if (!query) return emptyMessages.get(scope) ?? "No open tabs";
    if (this.history?.pending) return "Searching history…";
    if (historyOnly) {
      if (this.historyButton.hidden)
        return "History is unavailable in private windows";
      if (!this.history) return `Turn on History with ${this.keys.history}`;
      if (historyText.trim().length < 2)
        return "Type at least two characters after @history";
      return "No matching history";
    }
    return this.history && !scope ? "No matches" : "No matching tabs";
  }

  updateSelection() {
    this.list.select();
    if (!this.suggestion) this.renderCompletion();
    this.preview.update(this.picker, this.keys);
  }

  /** @param {string} text @param {boolean} [error] */
  message(text, error = false) {
    if (this.events.signal.aborted || (!text && this.timeout === undefined))
      return;
    clearTimeout(this.timeout);
    this.confirmation = undefined;
    const note = this.el(".notice");
    note.textContent = text;
    note.classList.toggle("error", error);
    this.el(".keys").hidden = !!text;
    this.el(".submit").hidden = !!text;
    this.timeout = text
      ? window.setTimeout(() => this.message(""), 3000)
      : undefined;
  }

  /** @param {string} action */
  act(action) {
    if (!this.setup.hidden) {
      if (action === "dismiss") return this.setHistory(false);
      if (action === "activate" || action === "history")
        return void this.toggleHistory();
      return;
    }
    if (action === "help" || (action === "dismiss" && !this.help.hidden)) {
      this.help.hidden = !this.help.hidden;
      this.input.readOnly = !this.help.hidden;
      this.input.ariaExpanded = String(this.help.hidden && !this.target);
      this.dialog.classList.toggle("help-open", !this.help.hidden);
      this.updateBackButton();
      this.message("");
      return;
    }
    if (!this.help.hidden) {
      if (action === "options" || action === "activate") {
        void this.connection
          ?.options()
          .catch(() => this.message("Could not open shortcuts", true));
        return;
      }
      if (action === "next") this.help.scrollTop += 40;
      if (action === "previous") this.help.scrollTop -= 40;
      if (action === "page-down") this.help.scrollTop += this.help.clientHeight;
      if (action === "page-up") this.help.scrollTop -= this.help.clientHeight;
      return;
    }
    if (this.target) {
      if (action === "dismiss" || action === "leave-site" || action === "back")
        return this.setSite();
      if (action === "clear") {
        this.input.value = "";
        this.message("");
      }
      if (action === "activate" && this.input.value.trim())
        return void this.run("activate");
      return;
    }
    if (action === "forward" && this.suggestion)
      return this.setSite(this.suggestion);
    const { picker, scopes } = this;
    switch (action) {
      case "history":
        return void this.toggleHistory();
      case "complete":
        if (this.completionUrl) {
          this.input.value = this.completionUrl;
          this.search();
        }
        return;
      case "dismiss":
        return this.close();
      case "reset":
      case "clear":
        this.input.value = "";
        return this.search(action === "reset" ? "" : picker.scope);
      case "forward":
      case "back": {
        const index = scopes.findIndex(
          (button) => button.getAttribute("data-scope") === picker.scope,
        );
        const next =
          (index + (action === "forward" ? 1 : -1) + scopes.length) %
          scopes.length;
        return this.search(scopes[next].getAttribute("data-scope") || "");
      }
      case "previous":
      case "next":
      case "page-up":
      case "page-down": {
        this.message("");
        const direction =
          action === "previous" || action === "page-up" ? -1 : 1;
        picker.move(
          direction * (action.startsWith("page-") ? this.list.pageSize : 1),
        );
        return this.updateSelection();
      }
      case "close":
      case "pin":
      case "mute":
      case "activate":
      case "copy":
        return void this.run(action);
    }
  }

  /** @param {"activate"|"close"|"copy"|"pin"|"mute"} action */
  async run(action) {
    if (this.busy || !this.connection) return;
    this.busy = true;
    try {
      if (this.target) {
        await this.connection.search(this.target.host, this.input.value);
        this.close();
        return;
      }

      const selected = this.picker.selected;
      // An earlier Enter must never activate a history result that arrives later.
      if (!selected) return;
      const tab = "tab" in selected ? selected.tab : undefined;
      if (!tab && action !== "copy" && action !== "activate") return;
      const current =
        tab?.active && tab.windowId === this.picker.currentWindowId;
      if (
        action === "close" &&
        tab &&
        (tab.pinned || current) &&
        this.confirmation !== tab.id
      ) {
        this.message(
          "Close " +
            (tab.pinned ? "pinned" : "current") +
            " tab? Repeat to confirm",
          true,
        );
        this.confirmation = tab.id;
        return;
      }
      this.message("");
      if (action === "copy") {
        const url = "tab" in selected ? selected.tab.url : selected.url;
        if (!navigator.clipboard || !url)
          throw new Error("Copy unavailable on this page");
        await navigator.clipboard.writeText(url);
        this.message("Copied URL");
      } else if ("kind" in selected) {
        await this.connection.open(selected.url);
        this.close();
      } else if (tab?.id != null) {
        await this.connection.run(action, tab.id);
        if (action === "activate") this.close();
      }
    } catch (error) {
      this.message(
        error instanceof Error ? error.message : "Tab action failed",
        true,
      );
    } finally {
      this.busy = false;
    }
  }
}
