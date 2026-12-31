import { FRAME_STATE } from "../messaging/types.js";
import { Modal } from "./modal.js";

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

  /** @param {typeof chrome.runtime} runtime @param {string} token @returns {Promise<boolean>} */
  open(runtime, token) {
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
