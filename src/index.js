import { TabSearchOverlay } from "./components/tab-search-overlay/index.js";
import { onToggle } from "./messages.js";

const standalone =
  location.protocol === "moz-extension:" ||
  location.protocol === "chrome-extension:";

/** @type {TabSearchOverlay | undefined} */
let overlay;

function toggle() {
  if (overlay) return overlay.close();
  if (!(document instanceof HTMLDocument) || !document.body) return false;

  const picker = new TabSearchOverlay(
    () => {
      overlay = undefined;
      if (standalone) window.close();
    },
    standalone
      ? typeof browser !== "undefined"
        ? browser
        : chrome
      : undefined,
  );
  picker.open();
  overlay = picker;
}

// The same file also powers the extension page on restricted sites.
if (standalone) {
  toggle();
} else {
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
