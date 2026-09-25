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

// This is will be deprecated
/** @type {{ tabs: chrome.tabs.Tab[] }} */
const state = {
  tabs: [],
};

/**
 * Listens for messages from the background script MESSAGE_TYPES.OPEN_OVERLAY
 * and injects the overlay to the document body.
 *
 * @listens MESSAGE_TYPES.OPEN_OVERLAY
 */
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === MESSAGE_TYPES.OPEN_OVERLAY) {
    openOverlay(message.payload.tabs);
  }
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

/**
 * Opens the overlay and refreshes the list of tabs.
 *
 * @param {chrome.tabs.Tab[]} [tabs] - The list of tabs to display.
 * @returns {Promise<void>}          - Whether the overlay was opened successfully.
 */
async function openOverlay(tabs) {
  if (!overlay) {
    console.warn("[fts/cs] openOverlay skipped: no overlay");
    return;
  }

  mountOverlay(overlay);
  overlay.query = "";

  if (tabs) {
    state.tabs = tabs;
  }

  const rendered = renderTabs();
  if (!rendered) {
    console.warn("[fts/cs] openOverlay skipped: no tabs rendered");
    return;
  }

  overlay.focusSearch();
}

/**
 * Refreshes the list of tabs by fetching them from the background script.
 *
 * @returns {Promise<boolean>} - Whether the tabs were refreshed successfully.
 */

async function refreshTabs() {
  try {
    state.tabs = await getTabs();
  } catch (error) {
    state.tabs = [];
    console.error("Failed to fetch tabs:", error);
  }

  return renderTabs();
}
