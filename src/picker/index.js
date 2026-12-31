import { TabSearchOverlay } from "./overlay/index.js";
import { FrameHistory } from "../messaging/history-frame.js";
import { FrameHost } from "./frame-host.js";
import { extension } from "../extension.js";
import { onToggle } from "../messaging/picker.js";

const { runtime } = extension;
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
  onToggle(runtime, (token) => {
    if (overlay) return overlay.close();
    // The user may have switched tabs during injection.
    if (document.hidden) return;
    if (!(document instanceof HTMLDocument) || !document.body) return false;
    if (token) {
      overlay = new FrameHost(reset);
      return overlay.open(runtime, token);
    }
    overlay = new TabSearchOverlay(reset);
    overlay.open(runtime);
  });
  context.fuzzyTabSearchInstalled = true;
}

if (!extensionPage) {
  install();
} else if (location.pathname === "/frame.html" && window !== window.top) {
  const history = new FrameHistory(runtime, () => {
    new TabSearchOverlay(() => history.port.disconnect(), {
      frameHistory: history,
    }).open(runtime);
  });
} else if (location.pathname === "/picker.html" && window === window.top) {
  document.documentElement.classList.add("standalone");
  new TabSearchOverlay(() => window.close(), { extension }).open(runtime);
}
