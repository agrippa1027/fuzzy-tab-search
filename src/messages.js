import { MESSAGE_TYPES } from "../message_types.js";

/**
 * Sends a message to the background script.
 *
 * @param   {string}      action - The action to perform.
 * @param   {object}      [payload] - The payload to send.
 * @returns {Promise<*>}
 */
function sendMessage(action, payload = {}) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ action, ...payload }, (response) => {
      if (chrome.runtime.lastError) {
        console.error("[fts/msg] runtime error", {
          action,
          message: chrome.runtime.lastError.message,
        });
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }

      resolve(response);
    });
  });
}

/**
 * Fetches the list of tabs from the background script.
 * @returns {Promise<chrome.tabs.Tab[]>}
 */
export async function getTabs() {
  const tabs = await sendMessage(MESSAGE_TYPES.GET_TABS);
  return Array.isArray(tabs) ? tabs : [];
}

/**
 * Highlights a tab by its index.
 * @param   {number}      tabIndex - The index of the tab to highlight.
 * @returns {Promise<*>}
 */
export async function highlightTab(tabIndex) {
  return sendMessage(MESSAGE_TYPES.HIGHLIGHT_TAB, { tabIndex });
}

/**
 * Closes a tab by its ID.
 * @param   {number}      tabId - The ID of the tab to close.
 * @returns {Promise<*>}
 */
export function closeTab(tabId) {
  return sendMessage(MESSAGE_TYPES.CLOSE_TAB, { tabId });
}
