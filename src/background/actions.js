import { searchUrl, webUrl } from "../core/sites.js";

/**
 * @param {import("../messaging/types.js").PickerAction} message
 * @param {chrome.tabs.Tab} source
 * @param {typeof chrome} api
 * @param {import("./launcher.js").Launcher} launcher
 */
export async function handleAction(message, source, api, launcher) {
  const { runtime, tabs } = api;
  const { action } = message;
  if (action === "options") return runtime.openOptionsPage();
  if (action === "setup-history") {
    const { query } = message;
    if (
      source.incognito ||
      source.id == null ||
      typeof query !== "string" ||
      query.length > 65536
    )
      throw new Error("History unavailable.");
    return launcher.openStandalone(source.id, query);
  }
  if (action === "search" || action === "open") {
    const url =
      action === "search"
        ? searchUrl(message.host, message.query)
        : webUrl(message.url);
    if (!url) throw new Error("Invalid web address.");
    return tabs.create({ windowId: source.windowId, active: true, url });
  }

  // Both the index and window can change between a snapshot and the action.
  // Re-read the tab by ID and check its privacy context before acting.
  const { tabId } = message;
  if (!Number.isInteger(tabId) || tabId < 0) throw new Error("Invalid tab.");
  const tab = await tabs.get(tabId);
  if (tab.incognito !== source.incognito || launcher.address(tab)) {
    throw new Error("Tab is unavailable.");
  }
  switch (action) {
    case "activate": {
      const updated = await tabs.update(tabId, { active: true });
      return api.windows.update(updated?.windowId ?? tab.windowId, {
        focused: true,
      });
    }
    case "close":
      return tabs.remove(tabId);
    case "pin":
      return tabs.update(tabId, { pinned: !tab.pinned });
    case "mute":
      return tabs.update(tabId, { muted: !tab.mutedInfo?.muted });
    default:
      throw new Error("Unknown tab action.");
  }
}
