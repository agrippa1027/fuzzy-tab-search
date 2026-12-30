import { HistorySearch } from "../../history.js";
import { shortcut } from "../../keyboard.js";
import { connectPicker } from "../../messages.js";
import { Picker } from "../../navigation.js";
import { suggestSite } from "../../sites.js";
import { icon } from "../icons.js";
import { highlight } from "../tab-search-item/index.js";
import { TabList } from "./list.js";
import markup from "./template.html?raw";
import styles from "./styles.css?raw";

const template = new DOMParser().parseFromString(markup, "text/html");
const sheet = new CSSStyleSheet();
sheet.replaceSync(styles);
/** @type {chrome.permissions.Permissions} */
const historyPermission = { permissions: ["history"] };

const emptyMessages = new Map([
  ["@pinned", "No pinned tabs"],
  ["@audio", "No tabs playing audio"],
  ["@dupes", "No duplicate URLs"],
]);

/** @typedef {import("../../sites.js").Site} Site */

export class TabSearchOverlay {
  picker = new Picker();
  events = new AbortController();
  host = document.createElement("div");
  root = this.host.attachShadow({ mode: "closed" });
  busy = false;
  total = 0;
  ready = false;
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
    const el = this.root.querySelector(selector);
    if (!(el instanceof HTMLElement)) throw new Error("Missing " + selector);
    return el;
  }

  /** @param {() => void} onClose @param {typeof chrome} [extension]
   * @param {import("../../history-frame.js").FrameHistory} [frameHistory] */
  constructor(onClose, extension, frameHistory) {
    this.onClose = onClose;
    this.extension = extension;
    this.frameHistory = frameHistory;
    this.host.dataset.fuzzyTabSearch = "";
    this.root.adoptedStyleSheets = [sheet];
    this.root.append(document.importNode(template.body.children[0], true));
    this.dialog = /** @type {HTMLDialogElement} */ (this.el("dialog"));
    this.input = /** @type {HTMLInputElement} */ (this.el(".search"));
    this.help = this.el(".help");
    this.setup = this.el(".setup");
    this.list = new TabList(this.el(".list"), this.picker);
    this.scopes = [...this.root.querySelectorAll("button[data-scope]")];
    for (const el of this.root.querySelectorAll("[data-icon]")) {
      el.append(
        icon(
          /** @type {Parameters<typeof icon>[0]} */ (
            el.getAttribute("data-icon")
          ),
        ),
      );
    }
    for (const button of this.root.querySelectorAll("button")) {
      button.tabIndex = -1;
    }
  }

  open() {
    const { signal } = this.events;
    document.body.append(this.host);
    try {
      this.dialog.showModal();
      this.input.focus({ preventScroll: true });
      this.connection = connectPicker({
        onTabs: (tabs, windowId, incognito, setupQuery) => {
          this.total = tabs.length;
          this.picker.refresh(tabs, windowId);
          if (!this.ready) {
            this.ready = true;
            // Leave room for the History heading and keep the viewport
            // height fixed as the scrollable list grows.
            const minRows =
              (this.extension || this.frameHistory) && !incognito ? 6 : 4;
            this.dialog.style.setProperty(
              "--rows",
              String(Math.max(minRows, Math.min(this.total, 10))),
            );
            if (!incognito) this.initHistory(setupQuery);
          }
          this.render();
        },
        onError: (error) => {
          this.message(error.message, true);
          this.el(".empty strong").textContent = "Unable to read tabs";
        },
      });
    } catch (error) {
      this.host.remove();
      this.list.observer.disconnect();
      throw error;
    }

    this.bindEvents(signal);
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
        this.list.select();
        this.preview();
        this.act("activate");
      }
    });
    window.addEventListener(
      "keydown",
      (event) => {
        if (!event.isTrusted || document.activeElement !== this.host) return;
        event.stopImmediatePropagation();
        const action = shortcut(event, this.input, !!this.target);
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
    window.addEventListener("pagehide", () => this.close(), { signal });
    document.addEventListener(
      "visibilitychange",
      () => {
        if (document.hidden) this.close();
      },
      { signal },
    );
  }

  close() {
    if (this.events.signal.aborted) return;
    this.events.abort();
    this.history?.dispose();
    clearTimeout(this.timeout);
    this.list.observer.disconnect();
    this.connection?.disconnect();
    this.dialog.close();
    this.host.remove();
    this.onClose();
  }

  /** @param {string} [setupQuery] */
  initHistory(setupQuery) {
    this.el("nav .history").hidden = false;
    if (this.frameHistory) {
      this.frameHistory.onDisabled = () => this.setHistory(false);
      this.frameHistory.onDisableError = () =>
        this.message("Could not change history access", true);
      this.setHistory(true);
      return;
    }
    if (!this.extension) return;
    if (setupQuery !== undefined) {
      this.input.value = setupQuery;
      this.picker.search(setupQuery);
      this.setup.hidden = false;
      this.input.readOnly = true;
      this.input.setAttribute("aria-expanded", "false");
      this.input.setAttribute(
        "aria-label",
        "Press Enter to enable browsing history or Escape to skip",
      );
    }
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
        if (allowed && !this.events.signal.aborted) this.setHistory(true);
      },
      () => this.message("Could not check history access", true),
    );
  }

  /** @param {boolean} enabled */
  setHistory(enabled) {
    this.setup.hidden = true;
    this.input.readOnly = !this.help.hidden;
    this.input.setAttribute(
      "aria-expanded",
      String(this.help.hidden && !this.target),
    );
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
    this.el("nav .history").setAttribute("aria-pressed", String(enabled));
    this.el(".history .state").textContent = enabled ? "on" : "off";
    this.el("nav .history").title = enabled
      ? "Type @history to search closed pages. Turn off history with Ctrl + comma."
      : "Include browsing history (Ctrl ,)";
    if (!enabled) this.picker.setHistory([]);
    this.searchHistory();
    this.render();
    this.input.focus();
  }

  async toggleHistory() {
    if (this.busy || this.el("nav .history").hidden || !this.connection) return;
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
      this.el("nav [data-scope][aria-pressed=true]").scrollIntoView({
        block: "nearest",
        inline: "nearest",
      });
      this.input.focus();
    }
  }

  get suggestion() {
    const { query, scope } = this.picker;
    return this.target || scope ? undefined : suggestSite(query);
  }

  get completionUrl() {
    const row = this.picker.selected;
    if (row && "kind" in row && row.kind === "history") return row.url;
  }

  renderSuggestion() {
    const { query } = this.picker;
    const site = this.suggestion;
    const button = this.el("#suggestion");
    button.hidden = !site;
    this.el(".cycle").hidden = !!site;
    const completion = this.el(".completion");
    completion.replaceChildren();
    this.input.removeAttribute("aria-describedby");
    if (site) {
      this.el("#suggestion .name").textContent = "Search " + site.name;
      this.el("#suggestion .via").hidden = !site.viaGoogle;
      this.input.setAttribute("aria-describedby", "suggestion");
    }
    // A site hint always wins, even if history arrives after typing.
    const row = this.picker.selected;
    const candidates = site
      ? [site.name, site.host]
      : !this.target && row && "kind" in row && row.kind === "history"
        ? [row.title, row.url, row.url.replace(/^https?:\/\/(www\.)?/i, "")]
        : [];
    const typed = this.picker.historyOnly ? this.picker.historyText : query;
    const text = candidates.find((value) =>
      value.toLowerCase().startsWith(typed.toLowerCase()),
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
    this.message("");
    this.dialog.classList.toggle("site-mode", !!site);
    this.el(".target").hidden = !site;
    this.el(".target .name").textContent = site?.name ?? "";
    this.el(".target .via").hidden = !site?.viaGoogle;
    this.input.value = site ? "" : this.picker.query;
    this.input.setAttribute("aria-expanded", String(!site));
    this.updateBackButton();
    if (site) {
      this.history?.cancel();
      this.input.maxLength = 512;
      this.input.placeholder = "Search…";
      this.input.setAttribute(
        "aria-label",
        "Search " + site.name + (site.viaGoogle ? " via Google" : ""),
      );
      this.input.removeAttribute("aria-activedescendant");
      this.el("footer [data-action=help] kbd").textContent = "Ctrl /";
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
    button.setAttribute("aria-label", button.title);
  }

  render() {
    if (this.target) return;
    const { results, scope, primary, historyCount } = this.picker;
    if (this.setup.hidden) {
      const prompt = scope
        ? "Search tabs"
        : this.history
          ? "Search tabs, type @history or paste a link"
          : "Search tabs or paste a link";
      this.input.placeholder = prompt + "…";
      this.input.setAttribute("aria-label", prompt);
    }
    const count = this.el(".count strong");
    const detail = this.el(".count span");
    count.textContent = String(primary.length || historyCount);
    if (historyCount && primary.length) {
      const tabs = primary.length === 1 ? "tab" : "tabs";
      detail.textContent = ` ${tabs} · ${historyCount} from history`;
    } else if (results.some((row) => "kind" in row)) {
      detail.textContent = results.length === 1 ? " result" : " results";
    } else {
      detail.textContent = " / " + this.total;
    }
    this.el("footer [data-action=help] kbd").textContent = this.input.value
      ? "Ctrl /"
      : "?";
    for (const button of this.scopes) {
      button.setAttribute(
        "aria-pressed",
        String(button.getAttribute("data-scope") === scope),
      );
    }
    const empty = !results.length;
    this.el(".empty").hidden = !empty;
    if (empty) this.el(".empty strong").textContent = this.emptyMessage();
    this.el("[data-action=reset]").hidden = !scope && !this.picker.query;
    this.list.reset();
    this.preview();
  }

  emptyMessage() {
    const { query, scope, historyOnly, historyText } = this.picker;
    if (!query) return emptyMessages.get(scope) ?? "No open tabs";
    if (this.history?.pending) return "Searching history…";
    if (historyOnly) {
      if (this.el("nav .history").hidden)
        return "History is unavailable in private windows";
      if (!this.history) return "Turn on History with Ctrl + comma";
      if (historyText.trim().length < 2)
        return "Type at least two characters after @history";
      return "No matching history";
    }
    return this.history && !scope ? "No matches" : "No matching tabs";
  }

  preview() {
    this.renderSuggestion();
    const { selected, currentWindowId } = this.picker;
    const link = selected && "kind" in selected;
    this.el(".keys [data-action=activate] span").textContent = link
      ? "open"
      : "switch";
    this.el(".keys [data-action=complete]").hidden = !this.completionUrl;
    for (const button of this.root.querySelectorAll(
      "[data-action=pin], [data-action=mute], [data-action=close]",
    )) {
      if (button instanceof HTMLElement) button.hidden = !!link;
    }
    this.el(".preview").classList.toggle("empty-selection", !selected);
    if (!selected) {
      this.input.removeAttribute("aria-activedescendant");
      return;
    }
    const { urlMatches } = selected;
    this.input.setAttribute(
      "aria-activedescendant",
      "result-" + this.picker.position,
    );
    const url = this.el(".url");
    const address = link ? selected.url : selected.tab.url || "";
    highlight(url, address, urlMatches);
    url.title = address;
    if (link) {
      this.el(".location").textContent = "Open in new tab";
      return;
    }
    const { tab } = selected;
    this.el(".location").textContent =
      (tab.windowId === currentWindowId ? "" : "Other window · ") +
      "Tab " +
      (tab.index + 1);
    const pin = this.el("[data-action=pin]");
    const mute = this.el("[data-action=mute]");
    pin.replaceChildren(icon("pin"));
    mute.replaceChildren(icon(tab.mutedInfo?.muted ? "muted" : "speaker"));
    pin.setAttribute("aria-pressed", String(tab.pinned));
    mute.setAttribute("aria-pressed", String(!!tab.mutedInfo?.muted));
    pin.title = (tab.pinned ? "Unpin" : "Pin") + " tab (Ctrl S)";
    mute.title = (tab.mutedInfo?.muted ? "Unmute" : "Mute") + " tab (Ctrl M)";
    pin.setAttribute("aria-label", pin.title);
    mute.setAttribute("aria-label", mute.title);
  }

  /** @param {string} text @param {boolean} [error] */
  message(text, error = false) {
    clearTimeout(this.timeout);
    this.confirmation = undefined;
    const note = this.el(".notice");
    note.textContent = text;
    note.classList.toggle("error", error);
    this.el(".keys").hidden = !!text;
    this.el(".submit").hidden = !this.target || !!text;
    if (text) this.timeout = window.setTimeout(() => this.message(""), 3000);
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
      this.input.setAttribute(
        "aria-expanded",
        String(this.help.hidden && !this.target),
      );
      this.dialog.classList.toggle("help-open", !this.help.hidden);
      this.updateBackButton();
      this.message("");
      return;
    }
    if (!this.help.hidden) {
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
        return void this.submitSearch(this.target.host);
      return;
    }
    if (action === "forward") {
      const site = this.suggestion;
      if (site) return this.setSite(site);
    }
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
        this.list.select();
        return this.preview();
      }
      case "close":
      case "pin":
      case "mute":
      case "activate":
      case "copy":
        return void this.run(action);
    }
  }

  /** @param {string} host */
  async submitSearch(host) {
    if (this.busy || !this.connection) return;
    this.busy = true;
    try {
      await this.connection.search(host, this.input.value);
      this.close();
    } catch (error) {
      this.message(
        error instanceof Error ? error.message : "Could not open tab",
        true,
      );
    } finally {
      this.busy = false;
    }
  }

  /** @param {"activate"|"close"|"copy"|"pin"|"mute"} action */
  async run(action) {
    const selected = this.picker.selected;
    // An earlier Enter must never activate a history result that arrives later.
    if (this.busy || !this.connection || !selected) return;
    const tab = "tab" in selected ? selected.tab : undefined;
    if (!tab && action !== "copy" && action !== "activate") return;
    const current = tab?.active && tab.windowId === this.picker.currentWindowId;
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
    this.busy = true;
    try {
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
