import { Picker } from "../../core/navigation.js";
import { connectPicker } from "../../messaging/picker.js";
import { Modal } from "../modal.js";
import { bindEvents } from "./events.js";
import { PickerHistory } from "./history.js";
import { TabList } from "./list.js";
import { Preview } from "./preview.js";
import { SiteSuggestions } from "./site-suggestions.js";
import { PickerView } from "./view.js";
import styles from "./styles.css?raw";

export class TabSearchOverlay extends Modal {
  picker = new Picker();
  busy = false;
  total = 0;
  ready = false;
  /** @type {number | undefined} */
  confirmation;
  /** @type {number | undefined} */
  timeout;

  /** @param {() => void} onClose @param {import("./history.js").HistoryOptions} [options] */
  constructor(onClose, options = {}) {
    const view = new PickerView();
    super(onClose, styles, view.dialog);
    this.view = view;
    this.preview = new Preview(view);
    this.list = new TabList(view.el(".list"), this.picker);
    this.suggestions = new SiteSuggestions(view, () =>
      view.syncInput(this.picker, this.suggestions),
    );
    this.history = new PickerHistory(
      view,
      this.picker,
      options,
      () => this.render(),
      (text, error) => this.message(text, error),
    );
  }

  /** @param {typeof chrome.runtime} runtime */
  open(runtime) {
    const { signal } = this.events;
    const { view, suggestions, history } = this;
    signal.addEventListener("abort", () => {
      clearTimeout(this.timeout);
      this.list.observer.disconnect();
      this.connection?.disconnect();
    });
    try {
      this.show();
      view.input.focus({ preventScroll: true });
      this.connection = connectPicker(runtime, {
        onTabs: ({
          tabs,
          currentWindowId,
          incognito,
          setupQuery,
          shortcuts,
        }) => {
          this.total = tabs.length;
          this.picker.refresh(tabs, currentWindowId);
          if (!this.ready) {
            this.ready = true;
            suggestions.incognito = incognito;
            if (view.target) suggestions.updateSettings();
            view.applyShortcuts(shortcuts);
            // Reserve room for history without resizing as results arrive.
            const minRows =
              (history.extension || history.frame) && !incognito ? 6 : 4;
            this.dialog.style.setProperty(
              "--rows",
              String(Math.max(minRows, Math.min(this.total, 10))),
            );
            if (!incognito) return history.init(signal, setupQuery);
          }
          this.render();
        },
        onSuggestionsChanged: (client) => suggestions.setClient(client),
        onError: (error) => {
          this.message(error.message, true);
          view.emptyText.textContent = "Unable to read tabs";
        },
      });
      bindEvents(this);
    } catch (error) {
      this.close();
      throw error;
    }
  }

  /** @param {string} [scope] @param {boolean} [pasted] */
  search(scope, pasted) {
    this.message("");
    if (this.view.target) return this.suggestions.request();
    this.picker.search(this.view.input.value, scope, pasted);
    this.history.search();
    this.render();
    if (scope !== undefined) this.view.setScope(scope);
  }

  get completion() {
    if (this.view.target) return this.suggestions.completion;
    const match = this.picker.completion;
    return match && "url" in match ? match.url : match;
  }

  /** @param {import("../../core/sites.js").Site} [site] */
  setSite(site) {
    // Preserve the original tab query, filter and selection while searching a site.
    this.message("");
    this.suggestions.setSite(site?.host);
    this.view.setSite(this.picker.query, site);
    this.history.search();
    if (site) this.view.syncInput(this.picker, this.suggestions);
    else this.render();
  }

  toggleHelp() {
    const { view, suggestions } = this;
    this.message("");
    view.toggleHelp();
    if (view.target && !view.help.hidden) suggestions.clear();
    if (!view.target && view.help.hidden) this.list.select();
    view.syncInput(this.picker, suggestions);
    if (view.target && view.help.hidden) suggestions.request();
  }

  render() {
    if (this.view.target) return;
    this.view.renderTabs(this.picker, this.history, this.total);
    this.list.reset();
    this.updateSelection();
  }

  updateSelection() {
    this.view.syncInput(this.picker, this.suggestions);
    this.preview.update(this.picker, this.view.keys);
  }

  /** @param {number} index */
  activateRow(index) {
    if (this.view.target) this.suggestions.select(index);
    else {
      this.picker.position = index;
      this.list.select();
      this.updateSelection();
    }
    this.act("activate");
  }

  /** @param {string} text @param {boolean} [error] */
  message(text, error = false) {
    if (this.events.signal.aborted || (!text && this.timeout === undefined))
      return;
    clearTimeout(this.timeout);
    this.confirmation = undefined;
    const note = this.view.el(".notice");
    note.textContent = text;
    note.classList.toggle("error", error);
    this.view.el(".keys").hidden = !!text;
    this.view.el(".submit").hidden = !!text;
    this.timeout = text
      ? window.setTimeout(() => this.message(""), 3000)
      : undefined;
  }

  /** @param {string} action */
  act(action) {
    const { view, picker } = this;
    const { input, help, target } = view;
    if (!view.setup.hidden) {
      if (action === "dismiss") return this.history.setEnabled(false);
      if (action === "activate" || action === "history")
        return void this.run("history");
      return;
    }
    if (action === "help" || (action === "dismiss" && !help.hidden))
      return this.toggleHelp();
    if (
      action === "suggestions" ||
      (!help.hidden && (action === "options" || action === "activate"))
    ) {
      void this.connection
        ?.send({ action: "options" })
        .catch(() => this.message("Could not open settings", true));
      return;
    }
    if (!help.hidden) {
      if (action === "next") help.scrollTop += 40;
      if (action === "previous") help.scrollTop -= 40;
      if (action === "page-down") help.scrollTop += help.clientHeight;
      if (action === "page-up") help.scrollTop -= help.clientHeight;
      return;
    }
    if (action === "complete") {
      const completion = this.completion;
      if (!completion) return;
      if (typeof completion !== "string") return this.setSite(completion);
      input.value = completion;
      return this.search();
    }
    if (target) {
      if (action === "dismiss" || action === "leave-site")
        return this.setSite();
      if (action === "clear") {
        input.value = "";
        this.suggestions.clear();
        this.message("");
        return;
      }
      if (action === "activate" && input.value.trim())
        return void this.run("activate");
      return this.suggestions.move(action);
    }
    switch (action) {
      case "dismiss":
        return this.close();
      case "reset":
      case "clear":
        input.value = "";
        return this.search(action === "reset" ? "" : picker.scope);
      case "forward":
      case "back":
        return this.search(
          view.nextScope(picker.scope, action === "forward" ? 1 : -1),
        );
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
        return this.updateSelection();
      }
      case "history":
      case "close":
      case "pin":
      case "mute":
      case "activate":
      case "copy":
        return void this.run(action);
    }
  }

  /** @param {"history"|"activate"|"close"|"copy"|"pin"|"mute"} action */
  async run(action) {
    const { connection, view, picker } = this;
    if (this.busy || !connection) return;
    this.busy = true;
    try {
      if (action === "history") {
        await this.history.toggle(async () => {
          await connection.send({
            action: "setup-history",
            query: view.input.value,
          });
          this.close();
        });
        return;
      }
      if (view.target) {
        const query = this.suggestions.selected ?? view.input.value;
        this.suggestions.clear();
        await connection.send({
          action: "search",
          host: view.target.host,
          query,
        });
        this.close();
        return;
      }

      // An earlier Enter must never activate a history result that arrives later.
      const { selected } = picker;
      if (!selected) return;
      const tab = "tab" in selected ? selected.tab : undefined;
      if (!tab && action !== "copy" && action !== "activate") return;
      const current = tab?.active && tab.windowId === picker.currentWindowId;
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
        await connection.send({ action: "open", url: selected.url });
        this.close();
      } else if (tab?.id != null) {
        await connection.send({ action, tabId: tab.id });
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
