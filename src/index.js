import { TabSearchOverlay } from "./components/tab-search-overlay/index.js";
import { FrameHistory, FrameHost } from "./history-frame.js";
import { onToggle } from "./messages.js";

const extensionPage =
  location.protocol === "moz-extension:" ||
  location.protocol === "chrome-extension:";

/** @type {TabSearchOverlay | FrameHost | undefined} */
let overlay;

/** @param {string} [token] */
function toggle(token) {
  if (overlay) return overlay.close();
  if (!(document instanceof HTMLDocument) || !document.body) return false;
  if (token) {
    overlay = new FrameHost(() => {
      overlay = undefined;
    });
    return overlay.open(token);
  }

  const picker = new TabSearchOverlay(
    () => {
      overlay = undefined;
      if (extensionPage) window.close();
    },
    extensionPage
      ? typeof browser !== "undefined"
        ? browser
        : chrome
      : undefined,
  );
  picker.open();
  overlay = picker;
}

// The same file also powers the extension page on restricted sites.
if (extensionPage && location.pathname === "/frame.html") {
  if (window !== window.top) {
    const history = new FrameHistory(() => {
      const picker = new TabSearchOverlay(
        () => history.port.disconnect(),
        undefined,
        history,
      );
      picker.open();
    });
  }
} else if (
  extensionPage &&
  window === window.top &&
  location.pathname === "/picker.html"
) {
  document.documentElement.classList.add("standalone");
  toggle();
} else if (!extensionPage) {
  // Two near-simultaneous commands can race before the first injection finishes.
  const context =
    /** @type {typeof globalThis & { fuzzyTabSearchInstalled?: boolean }} */ (
      globalThis
    );
  if (!context.fuzzyTabSearchInstalled) {
    onToggle(toggle);
    context.fuzzyTabSearchInstalled = true;
  }
}
