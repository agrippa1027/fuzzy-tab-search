import {
  createOverlay,
  isOverlayMounted,
  mountOverlay,
  unmountOverlay,
} from "./dom.js";
import { bindGlobalShortcuts, bindSearchShortcuts } from "./keyboard.js";
import {
  closeTab as closeTabById,
  getTabs,
  highlightTab as highlightTabByIndex,
} from "./messages.js";
import {
  clickSelectedItem,
  getSelectedItem,
  moveSelection,
  selectFirstItem,
} from "./navigation.js";
import { filterTabs } from "./search.js";

import { MESSAGE_TYPES } from "../message_types.js";

const overlay = createOverlay();

/** @type {{ tabs: chrome.tabs.Tab[] }} */
const state = {
  tabs: [],
};

/**
 * Listens for messages from the background script MESSAGE_TYPES.OPEN_OVERLAY
 * and injects the overlay to the document body.
 */
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === MESSAGE_TYPES.OPEN_OVERLAY) {

    const opened = await openOverlay();




    void openOverlay()
      .then(() => {
        sendResponse({
          ...diagnostics,
          opened: true,
          overlayMounted: Boolean(
            overlay && document.body?.contains(overlay.host),
          ),
        });
      })
      .catch((error) => {
        console.error("[fts/cs] openOverlay failed", error);
        sendResponse({
          ...diagnostics,
          opened: false,
          error: String(error),
        });
      });

    return true;
  }

  return undefined;
});

/**
 * Checks if the overlay is open.
 *
 * @returns {boolean}
 */
function isOpen() {
  return isOverlayMounted(overlay);
}

function closeOverlay() {
  unmountOverlay(overlay);
}

/**
 * Activates a tab by its index.
 *
 * @param   {number}        tabIndex - The index of the tab to activate.
 * @returns {Promise<void>}
 */
async function activateTab(tabIndex) {
  try {
    await highlightTabByIndex(tabIndex);
    closeOverlay();
  } catch (error) {
    console.error("Failed to activate tab:", error);
  }
}

async function closeCurrentTab() {
  if (!overlay) {
    console.warn("[fts/cs] closeCurrentTab skipped: no overlay");
    return;
  }

  const selectedItem = getSelectedItem(overlay.tabList);

  if (!selectedItem) {
    return;
  }

  const tabId = Number(selectedItem.dataset.tabId);

  if (Number.isNaN(tabId)) {
    return;
  }

  try {
    await closeTabById(tabId);
    await refreshTabs();
    overlay.focusSearch();
  } catch (error) {
    console.error("Failed to close tab:", error);
  }
}

/**
 * Renders the filtered tabs in the overlay.
 *
 * @returns {boolean} - Whether the tabs were rendered successfully.
 */
function renderTabs() {
  if (!overlay) {
    console.warn("[fts/cs] renderTabs skipped: no overlay");
    return false;
  }

  const filteredTabs = filterTabs(state.tabs, overlay.query);
  overlay.setTabs(filteredTabs);
  selectFirstItem(overlay.tabList);

  return true;
}

async function refreshTabs() {
  try {
    state.tabs = await getTabs();
  } catch (error) {
    state.tabs = [];
    console.error("Failed to fetch tabs:", error);
  }

  return renderTabs();
}

async function openOverlay() {
  if (!overlay) {
    console.warn("[fts/cs] openOverlay skipped: no overlay");
    return;
  }

  mountOverlay(overlay);
  overlay.query = "";
  await refreshTabs();
  overlay.focusSearch();
}

if (overlay) {
  overlay.searchInput.addEventListener("input", renderTabs);
  overlay.addEventListener("overlay-close", closeOverlay);
  overlay.addEventListener("tab-activate", (event) => {
    void activateTab(event.detail.tab.index);
  });
}

bindGlobalShortcuts({ isOpen, closeOverlay });

if (overlay) {
  bindSearchShortcuts(
    isOpen,
    () => clickSelectedItem(overlay.tabList),
    () => moveSelection(overlay.tabList, "previous"),
    () => moveSelection(overlay.tabList, "next"),
    () => {
      void closeCurrentTab();
    },
  );
}
