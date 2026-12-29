import { PICKER_PORT, RUN, TOGGLE } from "./message-types.js";
import { searchUrl, webUrl } from "./sites.js";

const api = typeof browser !== "undefined" ? browser : chrome;
const { runtime, tabs } = api;
const pickerUrl = runtime.getURL("picker.html");
/** @type {Map<string, string>} */
const setupQueries = new Map();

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

  // Keep browsing history entirely inside the extension's own document.
  if (
    !active.incognito &&
    (await api.permissions.contains({ permissions: ["history"] }))
  )
    return openStandalone(id);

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
  return openStandalone(id);
}

/** @param {number} id @param {string} [setupQuery] */
async function openStandalone(id, setupQuery) {
  // Don't steal focus if the user switched tabs while injection was pending.
  const current = await tabs.get(id);
  if (!current.active) return;
  const url = new URL(pickerUrl);
  url.searchParams.set("origin", String(id));
  if (setupQuery !== undefined) {
    if (current.incognito)
      throw new Error("History unavailable in private windows.");
    // Hand the query to the new picker once, without putting it in a URL.
    const token = crypto.randomUUID();
    setupQueries.set(token, setupQuery);
    setTimeout(() => setupQueries.delete(token), 15000);
    url.searchParams.set("setup", token);
  }
  await tabs.create({
    openerTabId: id,
    windowId: current.windowId,
    url: url.href,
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

/**
 * @param {{action: string, host: string, query: string, url: string, tabId: number}} message
 * @param {chrome.tabs.Tab} source
 */
async function handleAction(message, source) {
  const { action, host, query } = message;
  if (action === "setup-history") {
    if (
      source.incognito ||
      source.id == null ||
      typeof query !== "string" ||
      query.length > 65536
    )
      throw new Error("History unavailable.");
    return openStandalone(source.id, query);
  }
  if (action === "search" || action === "open") {
    const url =
      action === "search" ? searchUrl(host, query) : webUrl(message.url);
    if (!url) throw new Error("Invalid web address.");
    await tabs.create({ windowId: source.windowId, active: true, url });
    return;
  }
  return runAction(action, message.tabId, source.incognito);
}

runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type !== RUN || sender.id !== runtime.id || !sender.tab) return;
  handleAction(message, sender.tab).then(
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
  const params =
    source.active && isPicker(source) && source.url
      ? new URL(source.url).searchParams
      : undefined;
  const origin = Number(params?.get("origin"));
  const token = params?.get("setup");
  const setupQuery =
    token && !source.incognito ? setupQueries.get(token) : undefined;
  if (token) setupQueries.delete(token);
  return {
    currentWindowId: source.windowId,
    incognito: source.incognito,
    setupQuery,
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
