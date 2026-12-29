import { PICKER_PORT, RUN, TOGGLE } from "./message-types.js";
import { searchUrl } from "./sites.js";

const api = typeof browser !== "undefined" ? browser : chrome;
const { runtime, tabs } = api;
const pickerUrl = runtime.getURL("picker.html");

/** @param {chrome.tabs.Tab} tab */
function isPicker(tab) {
  return tab.url === pickerUrl || tab.url?.startsWith(pickerUrl + "?");
}

/** @param {number} id */
function toggle(id) {
  return tabs
    .sendMessage(id, { type: TOGGLE }, { frameId: 0 })
    .catch(() => undefined);
}

/** @param {chrome.tabs.Tab} [tab] */
async function openPicker(tab) {
  const active =
    tab ?? (await tabs.query({ active: true, currentWindow: true }))[0];
  const id = active?.id;
  if (id == null) return;
  if (isPicker(active)) return tabs.remove(id);

  let handled = await toggle(id);
  if (handled == null) {
    try {
      await api.scripting.executeScript({
        target: { tabId: id },
        files: ["content-script.js"],
        injectImmediately: true,
      });
      handled = await toggle(id);
    } catch {
      // Internal pages and other restricted documents reject injection.
    }
  }
  if (handled) return;

  // Don't steal focus if the user switched tabs while injection was pending.
  const current = await tabs.get(id);
  if (!current.active) return;
  await tabs.create({
    openerTabId: id,
    windowId: current.windowId,
    url: pickerUrl + "?origin=" + id,
  });
}

/** @param {chrome.tabs.Tab} [tab] */
function trigger(tab) {
  openPicker(tab).catch((error) =>
    console.warn("Could not open Fuzzy Tab Search", error),
  );
}

api.action.onClicked.addListener(trigger);
api.commands.onCommand.addListener((command, tab) => {
  if (command === "open-fuzzy-tab-search") trigger(tab);
});

/**
 * Always read the tab by ID. The same index can exist in several windows,
 * and both its index and window may have changed since the last snapshot.
 * @param {string} action
 * @param {number} tabId
 * @param {boolean} incognito
 */
async function runAction(action, tabId, incognito) {
  if (!Number.isInteger(tabId) || tabId < 0) throw new Error("Invalid tab.");
  const tab = await tabs.get(tabId);
  if (tab.incognito !== incognito || isPicker(tab)) {
    throw new Error("Tab is unavailable.");
  }
  switch (action) {
    case "activate":
      await tabs.update(tabId, { active: true });
      await api.windows.update(tab.windowId, { focused: true });
      break;
    case "close":
      await tabs.remove(tabId);
      break;
    case "pin":
      await tabs.update(tabId, { pinned: !tab.pinned });
      break;
    case "mute":
      await tabs.update(tabId, { muted: !tab.mutedInfo?.muted });
      break;
    default:
      throw new Error("Unknown tab action.");
  }
}

/** @param {{host: string, query: string}} request @param {number} windowId */
async function searchSite({ host, query }, windowId) {
  await tabs.create({ windowId, active: true, url: searchUrl(host, query) });
}

runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type !== RUN || sender.id !== runtime.id || !sender.tab) return;
  const task =
    message.action === "search"
      ? searchSite(message, sender.tab.windowId)
      : runAction(message.action, message.tabId, sender.tab.incognito);
  task.then(
    () => respond({ ok: true }),
    (error) => respond({ ok: false, error: error.message }),
  );
  return true;
});

/**
 * Only send searchable/displayed fields. In particular, never load arbitrary
 * favicon URLs in the page that opened the picker.
 * @param {chrome.tabs.Tab[]} all
 * @param {chrome.tabs.Tab} source
 */
function snapshot(all, source) {
  const origin =
    source.active && isPicker(source) && source.url
      ? Number(new URL(source.url).searchParams.get("origin"))
      : undefined;
  return {
    currentWindowId: source.windowId,
    tabs: all
      .filter(
        (tab) =>
          tab.id != null &&
          tab.id >= 0 &&
          !isPicker(tab) &&
          tab.incognito === source.incognito,
      )
      .map((tab) => ({
        id: tab.id,
        windowId: tab.windowId,
        index: tab.index,
        lastAccessed: tab.lastAccessed,
        title: tab.title || "",
        url: tab.url || tab.pendingUrl || "",
        active:
          tab.active || (tab.windowId === source.windowId && tab.id === origin),
        pinned: tab.pinned,
        audible: tab.audible,
        mutedInfo: { muted: !!tab.mutedInfo?.muted },
        discarded: tab.discarded,
      })),
  };
}

runtime.onConnect.addListener((port) => {
  if (port.name !== PICKER_PORT) return;
  const sourceId = port.sender?.tab?.id;
  if (sourceId == null || port.sender?.id !== runtime.id) {
    port.disconnect();
    return;
  }

  let closed = false;
  let revision = 0;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;

  async function refresh() {
    timer = undefined;
    const request = ++revision;
    let message;
    try {
      const all = await tabs.query({});
      if (closed || revision !== request) return;
      const current = all.find((tab) => tab.id === sourceId);
      if (!current) return;
      message = snapshot(all, current);
    } catch {
      if (closed || revision !== request) return;
      message = { error: "Cannot read open tabs. Reopen to retry." };
    }
    port.postMessage(message);
  }

  // Pinning, moving and loading a tab can each fire several related events.
  function scheduleRefresh() {
    timer ??= setTimeout(refresh, 35);
  }

  /** @param {number} id @param {chrome.tabs.OnUpdatedInfo} changes */
  function onUpdated(id, changes) {
    if (
      "title" in changes ||
      "url" in changes ||
      "audible" in changes ||
      "mutedInfo" in changes ||
      "pinned" in changes ||
      "discarded" in changes
    ) {
      scheduleRefresh();
    }
  }

  const events = [
    tabs.onCreated,
    tabs.onRemoved,
    tabs.onActivated,
    tabs.onMoved,
    tabs.onAttached,
    tabs.onDetached,
    tabs.onReplaced,
  ];
  for (const event of events) event?.addListener(scheduleRefresh);
  tabs.onUpdated.addListener(onUpdated);
  port.onDisconnect.addListener(() => {
    closed = true;
    clearTimeout(timer);
    for (const event of events) event?.removeListener(scheduleRefresh);
    tabs.onUpdated.removeListener(onUpdated);
  });
  void refresh();
});
