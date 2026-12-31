import { HistorySearch } from "../../core/history.js";

/** @typedef {import("../../messaging/history-frame.js").FrameHistory} FrameHistory */
/** @typedef {{extension?: typeof chrome, frameHistory?: FrameHistory}} HistoryOptions */

/** @type {chrome.permissions.Permissions} */
const historyPermission = { permissions: ["history"] };

// Only the standalone extension tab can request history directly. An authorized
// frame delegates queries to the background, and a page can only launch setup.
export class PickerHistory {
  /** @type {HistorySearch | FrameHistory | undefined} */
  source;

  /**
   * @param {import("./view.js").PickerView} view
   * @param {import("../../core/navigation.js").Picker} picker
   * @param {HistoryOptions} options
   * @param {() => void} render
   * @param {(text: string, error?: boolean) => void} message
   */
  constructor(view, picker, { extension, frameHistory }, render, message) {
    this.view = view;
    this.picker = picker;
    this.extension = extension;
    this.frame = frameHistory;
    this.render = render;
    this.message = message;
    this.button = view.el("nav .history");
    this.state = view.el(".history .state");
  }

  get enabled() {
    return !!this.source;
  }

  /** @param {AbortSignal} signal @param {string} [setupQuery] */
  init(signal, setupQuery) {
    this.signal = signal;
    this.button.hidden = false;
    this.button.title = `Include browsing history (${this.view.keys.history})`;
    signal.addEventListener("abort", () => this.source?.dispose());
    if (this.frame) {
      this.frame.onDisabled = () => this.setEnabled(false);
      this.frame.onDisableError = () =>
        this.message("Could not change history access", true);
      return this.setEnabled(this.frame.enabled);
    }
    if (!this.extension) return this.render();
    if (setupQuery !== undefined) {
      this.view.input.value = setupQuery;
      this.picker.search(setupQuery);
      this.view.setup.hidden = false;
      this.view.input.ariaLabel = `Press ${this.view.keys.activate} to enable browsing history or Escape to skip`;
    }
    this.render();
    const { permissions } = this.extension;
    /** @param {chrome.permissions.Permissions} removed */
    const afterRemoval = (removed) => {
      if (this.enabled && removed.permissions?.includes("history"))
        this.setEnabled(false);
    };
    permissions.onRemoved.addListener(afterRemoval);
    signal.addEventListener("abort", () =>
      permissions.onRemoved.removeListener(afterRemoval),
    );
    void permissions.contains(historyPermission).then(
      (allowed) => {
        if (allowed && !this.enabled) this.setEnabled(true);
      },
      () => this.message("Could not check history access", true),
    );
  }

  /** @param {boolean} enabled */
  setEnabled(enabled) {
    // A permission prompt may finish after the picker has been dismissed.
    if (this.signal?.aborted) return;
    this.view.setup.hidden = true;
    this.source?.dispose();
    this.source = undefined;
    if (enabled) {
      const removed = () => {
        this.picker.setHistory([]);
        this.search();
        this.render();
      };
      if (this.frame) {
        this.frame.onRemoved = removed;
        this.source = this.frame;
      } else if (this.extension) {
        this.source = new HistorySearch(this.extension.history, removed);
      }
    } else this.picker.setHistory([]);

    const { history } = this.view.keys;
    this.button.ariaPressed = String(enabled);
    this.state.textContent = enabled ? "on" : "off";
    this.button.title = enabled
      ? `Type @history to search closed pages. Turn off history with ${history}.`
      : `Include browsing history (${history})`;
    this.search();
    this.render();
    this.view.input.focus();
  }

  /** @param {() => Promise<void>} openSetup */
  async toggle(openSetup) {
    if (this.button.hidden) return;
    try {
      if (this.frame && this.enabled) {
        this.frame.port.postMessage({ type: "disable" });
      } else if (!this.extension) {
        await openSetup();
      } else {
        // Firefox needs a direct user gesture inside an extension document.
        const { permissions } = this.extension;
        if (this.enabled) {
          if (!(await permissions.remove(historyPermission))) throw new Error();
          if (this.enabled) this.setEnabled(false);
        } else {
          const granted = await permissions.request(historyPermission);
          this.setEnabled(granted);
          if (!granted) this.message("History is still off");
        }
      }
    } catch {
      if (!this.view.setup.hidden) this.setEnabled(false);
      this.message("Could not change history access", true);
    }
  }

  search() {
    if (!this.source) return;
    if (this.view.target || !this.picker.wantsHistory)
      return this.source.cancel();
    this.source.request(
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
}
