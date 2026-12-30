import { FRAME_STATE, HISTORY_PORT } from "./message-types.js";
import { historyQuery } from "./history.js";

const { runtime } = typeof browser !== "undefined" ? browser : chrome;

// The host only handles mounting, focus and dismissal. No queries or results
// cross the page DOM or a window.postMessage channel.
export class FrameHost {
  host = document.createElement("div");
  modal = document.createElement("dialog");
  events = new AbortController();

  /** @param {() => void} onClose */
  constructor(onClose) {
    this.onClose = onClose;
  }

  /** @param {string} token @returns {Promise<boolean>} */
  open(token) {
    this.host.dataset.fuzzyTabSearch = "";
    const root = this.host.attachShadow({ mode: "closed" });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`
      :host { all: initial !important; position: fixed !important; }
      dialog { all: initial; position: fixed; inset: 0; }
      dialog[open] { display: block; }
      dialog::backdrop { background: transparent; }
      iframe { display: block; border: 0; width: 100%; height: 100%; }
    `);
    root.adoptedStyleSheets = [sheet];
    const frame = document.createElement("iframe");
    frame.title = "Fuzzy Tab Search";
    frame.src = runtime.getURL("frame.html") + "#" + token;
    frame.allow = "clipboard-write";
    this.modal.append(frame);
    root.append(this.modal);
    const { signal } = this.events;
    return new Promise((resolve) => {
      // A blocked navigation must not leave an invisible modal over the page.
      const timer = setTimeout(() => {
        resolve(false);
        this.close();
      }, 2000);
      /** @type {Parameters<typeof runtime.onMessage.addListener>[0]} */
      const state = (message, sender) => {
        if (
          sender.id !== runtime.id ||
          message?.type !== FRAME_STATE ||
          message.token !== token
        )
          return;
        clearTimeout(timer);
        if (!message.open) return this.close();
        frame.focus({ preventScroll: true });
        resolve(true);
      };
      runtime.onMessage.addListener(state);
      signal.addEventListener("abort", () => {
        clearTimeout(timer);
        runtime.onMessage.removeListener(state);
        resolve(true);
      });
      window.addEventListener("pagehide", () => this.close(), { signal });
      document.addEventListener(
        "visibilitychange",
        () => {
          if (document.hidden) this.close();
        },
        { signal },
      );
      this.modal.addEventListener("cancel", () => this.close(), { signal });
      try {
        document.body.append(this.host);
        this.modal.showModal();
      } catch {
        resolve(false);
        this.close();
      }
    });
  }

  close() {
    if (this.events.signal.aborted) return;
    this.events.abort();
    this.modal.close();
    this.host.remove();
    this.onClose();
  }
}

// Firefox exposes runtime messaging, but not the history API, in a nested
// extension document. The background owns the cache and debounced lookup.
export class FrameHistory {
  port = runtime.connect({ name: HISTORY_PORT });
  pending = false;
  revision = 0;
  /** @type {((rows: import("./history.js").LinkResult[]) => void) | undefined} */
  success;
  /** @type {(() => void) | undefined} */
  failure;
  onRemoved = () => {};
  onDisabled = () => {};
  onDisableError = () => {};

  /** @param {() => void} ready */
  constructor(ready) {
    this.port.onMessage.addListener((message) => {
      if (message.type === "ready") {
        ready();
        // A fresh message can still dismiss the modal after a worker restart.
        this.port.onDisconnect.addListener(() => {
          this.pending = false;
          void runtime
            .sendMessage({ type: FRAME_STATE, open: false })
            .catch(() => {});
        });
        this.port.postMessage({ type: "mounted" });
      } else if (message.type === "cleared") this.onRemoved();
      else if (message.type === "disabled") this.onDisabled();
      else if (message.type === "disable-error") this.onDisableError();
      else if (this.pending && message.revision === this.revision) {
        this.pending = false;
        if (message.type === "matches") this.success?.(message.matches);
        else this.failure?.();
      }
    });
  }

  /** @type {import("./history.js").HistorySearch["request"]} */
  request = (query, scope, success, failure) => {
    if (!historyQuery(query, scope)) return this.cancel();
    this.pending = true;
    this.success = success;
    this.failure = failure;
    this.port.postMessage({ type: "search", query, revision: ++this.revision });
  };

  cancel() {
    if (this.pending) this.port.postMessage({ type: "cancel" });
    this.pending = false;
  }

  dispose() {
    this.cancel();
  }
}
