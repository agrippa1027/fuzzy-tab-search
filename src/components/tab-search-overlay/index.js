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

  /** @param {() => void} onClose */
  constructor(onClose) {
    this.onClose = onClose;
    this.host.dataset.fuzzyTabSearch = "";
    this.root.adoptedStyleSheets = [sheet];
    this.root.append(document.importNode(template.body.children[0], true));
    this.dialog = /** @type {HTMLDialogElement} */ (this.el("dialog"));
    this.input = /** @type {HTMLInputElement} */ (this.el(".search"));
    this.help = this.el(".help");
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
        onTabs: (tabs, windowId) => {
          this.total = tabs.length;
          this.dialog.style.setProperty(
            "--rows",
            String(Math.max(4, Math.min(this.total, 10))),
          );
          this.picker.refresh(tabs, windowId);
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
    this.input.addEventListener("input", () => this.search());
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
        if (!action) return;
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
    clearTimeout(this.timeout);
    this.list.observer.disconnect();
    this.connection?.disconnect();
    this.dialog.close();
    this.host.remove();
    this.onClose();
  }

  /** @param {string} [scope] */
  search(scope) {
    this.message("");
    if (this.target) return;
    this.picker.search(this.input.value, scope);
    this.render();
    if (scope !== undefined) {
      this.el("nav [aria-pressed=true]").scrollIntoView({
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

  renderSuggestion() {
    const { query } = this.picker;
    const site = this.suggestion;
    const button = this.el("#suggestion");
    button.hidden = !site;
    this.el(".cycle").hidden = !!site;
    const completion = this.el(".completion");
    completion.replaceChildren();
    this.input.removeAttribute("aria-describedby");
    if (!site) return;

    this.el("#suggestion .name").textContent = "Search " + site.name;
    this.el("#suggestion .via").hidden = !site.viaGoogle;
    this.input.setAttribute("aria-describedby", "suggestion");
    // Paint the untyped suffix without changing the input or tab matches.
    const text = [site.name, site.host].find((value) =>
      value.toLowerCase().startsWith(query.toLowerCase()),
    );
    if (text && text.length > query.length) {
      const prefix = document.createElement("span");
      prefix.textContent = query;
      completion.append(prefix, text.slice(query.length));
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
    this.input.placeholder = site ? "Search…" : "Search tabs…";
    this.input.setAttribute(
      "aria-label",
      site
        ? "Search " + site.name + (site.viaGoogle ? " via Google" : "")
        : "Search open tabs",
    );
    this.input.setAttribute("aria-expanded", String(!site));
    this.updateBackButton();
    if (site) {
      this.input.removeAttribute("aria-activedescendant");
      this.el("footer [data-action=help] kbd").textContent = "Ctrl /";
      this.renderSuggestion();
    } else this.render();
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
    this.renderSuggestion();
    const { results, scope } = this.picker;
    this.el(".count strong").textContent = String(results.length);
    this.el(".count span").textContent = " / " + this.total;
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
    if (empty)
      this.el(".empty strong").textContent = this.picker.query
        ? "No matching tabs"
        : (emptyMessages.get(scope) ?? "No open tabs");
    this.el("[data-action=reset]").hidden = !scope && !this.picker.query;
    this.list.reset();
    this.preview();
  }

  preview() {
    const { selected, currentWindowId } = this.picker;
    this.el(".preview").classList.toggle("empty-selection", !selected);
    if (!selected) {
      this.input.removeAttribute("aria-activedescendant");
      return;
    }
    const { tab, urlMatches } = selected;
    this.input.setAttribute("aria-activedescendant", "tab-" + tab.id);
    const url = this.el(".url");
    highlight(url, tab.url || "", urlMatches);
    url.title = tab.url || "";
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
    const tab = this.picker.selected?.tab;
    if (this.busy || tab?.id == null || !this.connection) return;
    const current = tab.active && tab.windowId === this.picker.currentWindowId;
    if (
      action === "close" &&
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
        if (!navigator.clipboard || !tab.url)
          throw new Error("Copy unavailable on this page");
        await navigator.clipboard.writeText(tab.url);
        this.message("Copied URL");
      } else {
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
