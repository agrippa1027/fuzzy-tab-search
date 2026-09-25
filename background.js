import { MESSAGE_TYPES } from "./message_types.js";

console.debug("[fts/bg] background script loaded");

/**
 * This listener is triggered when the user presses the "open-fuzzy-tab-search" command.
 * It opens the overlay in the active tab.
 * The command comes from manifest.json
 *
 * @listens open-fuzzy-tab-search
 */
chrome.commands.onCommand.addListener((command) => {
  console.debug("[fts/bg] command listener triggered", command);
  if (command === "open-fuzzy-tab-search") {
    openOverlayInActiveTab();
  }
});

/**
 * Listens for messages from the content script.
 *
 * @listens MESSAGE_TYPES.GET_TABS
 * @listens MESSAGE_TYPES.HIGHLIGHT_TAB
 * @listens MESSAGE_TYPES.CLOSE_TAB
 */
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  switch (message.action) {
    case MESSAGE_TYPES.GET_TABS:
      sendAllTabs(sendResponse);
      return true;
    case MESSAGE_TYPES.HIGHLIGHT_TAB:
      focusTab(message.tabIndex)
        .then(() => sendResponse({ ok: true }))
        .catch((error) => sendResponse({ ok: false, error: String(error) }));
      return true;

    case MESSAGE_TYPES.CLOSE_TAB:
      closeTab(message.tabId)
        .then(() => sendResponse({ ok: true }))
        .catch((error) => sendResponse({ ok: false, error: String(error) }));
      return true;

    default:
      return false;
  }
});

/**
 * Finds the active tab and sends a message to open the overlay.
 * We can't directly append the overlay to the active tab, Background script don't have access to the DOM.
 * so we send a message to the content script instead.
 * This function sends the message and forgets about it.
 *
 * @fires   MESSAGE_TYPES.OPEN_OVERLAY
 * @returns {Promise<void>}
 */
async function openOverlayInActiveTab() {
  const [activeTab] = await chrome.tabs.query({
    active: true,
    currentWindow: true,
  });

  if (activeTab?.id == null) {
    console.warn("[fts/bg] no active tab id");
    return;
  }

  chrome.tabs.sendMessage(activeTab.id, {
    action: MESSAGE_TYPES.OPEN_OVERLAY,
    payload: {
      tabs: await allTabs(),
    },
  });
}

/**
 * Returns all tabs in the current window.
 *
 * @returns {Promise<chrome.tabs.Tab[]>}
 */
async function allTabs() {
  return chrome.tabs.query({});
}

/**
 * @param {(tabs: chrome.tabs.Tab[]) => void} sendResponse
 */
async function sendAllTabs(sendResponse) {
  return sendResponse(await allTabs());
}

/**
 * @param {number} tabIndex
 */
function focusTab(tabIndex) {
  return chrome.tabs.highlight({ tabs: tabIndex });
}

/**
 * @param {number} tabId
 */
function closeTab(tabId) {
  return chrome.tabs.remove(tabId);
}
