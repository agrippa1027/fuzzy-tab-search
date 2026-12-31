import { historyQuery } from "../core/history.js";
import { FRAME_STATE, HISTORY_PORT } from "./types.js";

// Firefox exposes runtime messaging, but not the history API, in a nested
// extension document. The background owns the cache and debounced lookup.
export class FrameHistory {
  enabled = true;
  revision = 0;
  /** @type {{success: (rows: import("../core/history.js").LinkResult[]) => void, failure: () => void} | undefined} */
  pending;
  onRemoved = () => {};
  onDisabled = () => {};
  onDisableError = () => {};

  /** @param {typeof chrome.runtime} runtime @param {() => void} ready */
  constructor(runtime, ready) {
    this.port = runtime.connect({ name: HISTORY_PORT });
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

  /** @type {import("../core/history.js").HistorySearch["request"]} */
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
