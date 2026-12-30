import { TabSearchOverlay } from "./components/tab-search-overlay/index.js";
import { FrameHistory, FrameHost } from "./history-frame.js";
import { onToggle } from "./messages.js";

const extensionPage =
  location.protocol === "moz-extension:" ||
  location.protocol === "chrome-extension:";

function install() {
  // Two commands can race before the first injection finishes.
  const context =
    /** @type {typeof globalThis & { fuzzyTabSearchInstalled?: boolean }} */ (
      globalThis
    );
  if (context.fuzzyTabSearchInstalled) return;

  /** @type {TabSearchOverlay | FrameHost | undefined} */
  let overlay;
  const reset = () => {
    overlay = undefined;
  };
  onToggle((token) => {
    if (overlay) return overlay.close();
    // The user may have switched tabs during injection.
    if (document.hidden) return;
    if (!(document instanceof HTMLDocument) || !document.body) return false;
    if (token) {
      overlay = new FrameHost(reset);
      return overlay.open(token);
    }
    overlay = new TabSearchOverlay(reset);
    overlay.open();
  });
  context.fuzzyTabSearchInstalled = true;
}

if (!extensionPage) {
  install();
} else if (location.pathname === "/frame.html" && window !== window.top) {
  const history = new FrameHistory(() => {
    new TabSearchOverlay(() => history.port.disconnect(), {
      frameHistory: history,
    }).open();
  });
} else if (location.pathname === "/picker.html" && window === window.top) {
  document.documentElement.classList.add("standalone");
  const extension = typeof browser !== "undefined" ? browser : chrome;
  new TabSearchOverlay(() => window.close(), { extension }).open();
}
