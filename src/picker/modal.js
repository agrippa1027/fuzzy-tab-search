// Both the in-page picker and its history frame need a native modal so the
// browser traps focus and restores it to the page when the picker closes.
export class Modal {
  host = document.createElement("div");
  events = new AbortController();

  /** @param {() => void} onClose @param {string} styles @param {HTMLDialogElement} [dialog] */
  constructor(onClose, styles, dialog = document.createElement("dialog")) {
    this.onClose = onClose;
    this.dialog = dialog;
    this.host.dataset.fuzzyTabSearch = "";
    const root = this.host.attachShadow({ mode: "closed" });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(styles);
    root.adoptedStyleSheets = [sheet];
    root.append(dialog);
  }

  show() {
    document.body.append(this.host);
    try {
      this.dialog.showModal();
    } catch (error) {
      this.close();
      throw error;
    }
    const { signal } = this.events;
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
    this.dialog.close();
    this.host.remove();
    this.onClose();
  }
}
