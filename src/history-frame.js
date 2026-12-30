import { Modal } from "./components/modal.js";
import { FRAME_STATE, HISTORY_PORT } from "./message-types.js";
import { historyQuery } from "./history.js";

const { runtime } = typeof browser !== "undefined" ? browser : chrome;

// The host only handles mounting, focus and dismissal. No queries or results
// cross the page DOM or a window.postMessage channel.
export class FrameHost extends Modal {
  /** @param {() => void} onClose */
  constructor(onClose) {
    super(
      onClose,
      `
      :host { all: initial !important; position: fixed !important; }
      dialog { all: initial; position: fixed; inset: 0; }
      dialog[open] { display: block; }
      dialog::backdrop { background: transparent; }
      iframe { display: block; border: 0; width: 100%; height: 100%; }
    `,
    );
  }

  /** @param {string} token @returns {Promise<boolean>} */
  open(token) {
    const frame = document.createElement("iframe");
    frame.title = "Fuzzy Tab Search";
    frame.src = runtime.getURL("frame.html") + "#" + token;
    frame.allow = "clipboard-write";
    this.dialog.append(frame);
    this.dialog.addEventListener("cancel", () => this.close());
    this.show();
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
    });
  }
}

// Firefox exposes runtime messaging, but not the history API, in a nested
// extension document. The background owns the cache and debounced lookup.
export class FrameHistory {
  port = runtime.connect({ name: HISTORY_PORT });
  enabled = true;
  revision = 0;
  /** @type {{success: (rows: import("./history.js").LinkResult[]) => void, failure: () => void} | undefined} */
  pending;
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
          this.pending = undefined;
          void runtime
            .sendMessage({ type: FRAME_STATE, open: false })
            .catch(() => {});
        });
        this.port.postMessage({ type: "mounted" });
      } else if (message.type === "cleared") {
        this.pending = undefined;
        this.onRemoved();
      } else if (message.type === "disabled") {
        // Permission can disappear before the first tab snapshot arrives.
        this.enabled = false;
        this.pending = undefined;
        this.onDisabled();
      } else if (message.type === "disable-error") this.onDisableError();
      else if (this.pending && message.revision === this.revision) {
        const { success, failure } = this.pending;
        this.pending = undefined;
        if (message.type === "matches") success(message.matches);
        else failure();
      }
    });
  }

  /** @type {import("./history.js").HistorySearch["request"]} */
  request = (query, scope, success, failure) => {
    if (!this.enabled || !historyQuery(query, scope)) return this.cancel();
    this.pending = { success, failure };
    this.port.postMessage({ type: "search", query, revision: ++this.revision });
  };

  cancel() {
    if (this.pending) this.port.postMessage({ type: "cancel" });
    this.pending = undefined;
  }

  dispose() {
    this.cancel();
  }
}
