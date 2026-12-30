import {
  FRAME_STATE,
  HISTORY_PORT,
  PICKER_PORT,
  RUN,
  TOGGLE,
} from "./message-types.js";
import { HistorySearch } from "./history.js";
import { searchUrl, webUrl } from "./sites.js";

const api = typeof browser !== "undefined" ? browser : chrome;
const { runtime, tabs } = api;
const pickerUrl = runtime.getURL("picker.html");
const frameUrl = runtime.getURL("frame.html");
/** @type {Map<number, string>} One use, only while the user's invocation is mounting. */
const pendingFrames = new Map();
/** @type {Map<string, {query: string, timer: number}>} */
const setupQueries = new Map();

/** @param {chrome.tabs.Tab} tab */
function pickerAddress(tab) {
  const url = tab.url || tab.pendingUrl;
  if (url === pickerUrl || url?.startsWith(pickerUrl + "?")) return url;
}

/** @param {number} id @param {object} message */
function sendToHost(id, message) {
  return tabs.sendMessage(id, message, { frameId: 0 }).catch(() => undefined);
}

/** @param {chrome.tabs.Tab} [tab] */
async function openPicker(tab) {
  const active =
    tab ?? (await tabs.query({ active: true, currentWindow: true }))[0];
  const id = active?.id;
  if (id == null) return;
  if (pickerAddress(active)) return tabs.remove(id);

  const withHistory =
    !active.incognito &&
    (await api.permissions.contains({ permissions: ["history"] }));
  const token = withHistory ? crypto.randomUUID() : undefined;
  if (token) pendingFrames.set(id, token);

  try {
    const message = { type: TOGGLE, token };
    let handled = await sendToHost(id, message);
    if (handled == null) {
      await api.scripting.executeScript({
        target: { tabId: id },
        files: ["content-script.js"],
        injectImmediately: true,
      });
      handled = await sendToHost(id, message);
    }
    if (handled) return;
  } catch {
    // Internal pages and other restricted documents reject injection.
  } finally {
    if (pendingFrames.get(id) === token) pendingFrames.delete(id);
  }
  return openStandalone(id);
}

/** @param {number} id @param {string} token @param {boolean} open */
function notifyHost(id, token, open) {
  return sendToHost(id, { type: FRAME_STATE, token, open });
}

// The only web-accessible document is an inert shell until the extension
// authorizes its URL, tab and one-time token. Never trust a page-created frame.
/** @param {chrome.runtime.Port} port */
function connectHistoryFrame(port) {
  const sender = port.sender;
  const id = sender?.tab?.id;
  const token = id == null ? undefined : pendingFrames.get(id);
  if (
    id == null ||
    !token ||
    sender?.id !== runtime.id ||
    sender.tab?.incognito ||
    !sender.frameId ||
    sender.url !== frameUrl + "#" + token ||
    !api.history
  ) {
    port.disconnect();
    return;
  }
  pendingFrames.delete(id);
  /** @type {HistorySearch | undefined} */
  let search = new HistorySearch(api.history, () =>
    port.postMessage({ type: "cleared" }),
  );
  function disable(notify = true) {
    if (!search) return;
    search.dispose();
    search = undefined;
    api.permissions.onRemoved.removeListener(onRemoved);
    if (notify) port.postMessage({ type: "disabled" });
  }
  /** @param {chrome.permissions.Permissions} removed */
  const onRemoved = (removed) => {
    if (removed.permissions?.includes("history")) disable();
  };
  api.permissions.onRemoved.addListener(onRemoved);
  port.onDisconnect.addListener(() => {
    disable(false);
    void notifyHost(id, token, false);
  });
  port.onMessage.addListener(({ type, query, revision }) => {
    if (type === "mounted") return void notifyHost(id, token, true);
    if (!search) return;
    if (type === "disable") {
      const failed = () => {
        if (search) port.postMessage({ type: "disable-error" });
      };
      void api.permissions
        .remove({ permissions: ["history"] })
        .then((removed) => (removed ? disable() : failed()), failed);
      return;
    }
    if (type === "cancel") return search.cancel();
    if (
      type !== "search" ||
      typeof query !== "string" ||
      !Number.isInteger(revision)
    )
      return;
    search.request(
      query,
      "",
      (matches) => port.postMessage({ type: "matches", revision, matches }),
      () => port.postMessage({ type: "error", revision }),
    );
  });
  port.postMessage({ type: "ready" });
}

/** @param {string} token */
function takeSetupQuery(token) {
  const setup = setupQueries.get(token);
  if (!setup) return;
  clearTimeout(setup.timer);
  setupQueries.delete(token);
  return setup.query;
}

/** @param {number} id @param {string} [setupQuery] */
async function openStandalone(id, setupQuery) {
  // Don't steal focus if the user switched tabs while injection was pending.
  const current = await tabs.get(id);
  if (!current.active) return;
  const url = new URL(pickerUrl);
  url.searchParams.set("origin", String(id));
  const create = () =>
    tabs.create({ openerTabId: id, windowId: current.windowId, url: url.href });
  if (setupQuery === undefined) return create();
  if (current.incognito)
    throw new Error("History unavailable in private windows.");

  // Hand the query to the new picker once, without putting it in a URL.
  const token = crypto.randomUUID();
  url.searchParams.set("setup", token);
  const timer = setTimeout(() => setupQueries.delete(token), 15000);
  setupQueries.set(token, { query: setupQuery, timer });
  try {
    await create();
  } catch (error) {
    takeSetupQuery(token);
    throw error;
  }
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
  if (tab.incognito !== incognito || pickerAddress(tab)) {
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

/**
 * @param {{action: string, host: string, query: string, url: string, tabId: number}} message
 * @param {chrome.tabs.Tab} source
 */
async function handleAction(message, source) {
  const { action, host, query } = message;
  if (action === "options") return runtime.openOptionsPage();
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
    return tabs.create({ windowId: source.windowId, active: true, url });
  }
  return runAction(action, message.tabId, source.incognito);
}

runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== runtime.id || !sender.tab) return;
  // A worker restart can close the history port before it notifies the host.
  // Only the frame that owns the host's token can dismiss that modal.
  if (
    message?.type === FRAME_STATE &&
    message.open === false &&
    sender.tab.id != null &&
    sender.frameId &&
    sender.url?.startsWith(frameUrl + "#")
  ) {
    const token = sender.url.slice(frameUrl.length + 1);
    void notifyHost(sender.tab.id, token, false);
    return;
  }
  if (message?.type !== RUN) return;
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
  const address = source.active && pickerAddress(source);
  const params = address ? new URL(address).searchParams : undefined;
  const origin = Number(params?.get("origin") ?? -1);
  const token = params?.get("setup");
  const rows = [];
  for (const tab of all) {
    if (
      tab.id == null ||
      tab.id < 0 ||
      tab.incognito !== source.incognito ||
      pickerAddress(tab)
    )
      continue;
    rows.push({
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
      mutedInfo: tab.mutedInfo?.muted ? { muted: true } : undefined,
      discarded: tab.discarded,
    });
  }
  return {
    currentWindowId: source.windowId,
    incognito: source.incognito,
    setupQuery: token && !source.incognito ? takeSetupQuery(token) : undefined,
    tabs: rows,
  };
}

runtime.onConnect.addListener((port) => {
  if (port.name === HISTORY_PORT) return connectHistoryFrame(port);
  if (port.name !== PICKER_PORT) return;
  const sourceId = port.sender?.tab?.id;
  const incognito = port.sender?.tab?.incognito;
  if (sourceId == null || port.sender?.id !== runtime.id) {
    port.disconnect();
    return;
  }

  // Read once alongside the initial tab query, including in history frames.
  /** @type {Promise<unknown> | undefined} */
  let preferences = api.storage.local.get("shortcuts").then(
    ({ shortcuts }) => shortcuts,
    () => undefined,
  );
  let closed = false;
  let reading = false;
  let changed = false;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;

  async function refresh() {
    timer = undefined;
    reading = true;
    changed = false;
    let all, shortcuts;
    try {
      [all, shortcuts] = await Promise.all([tabs.query({}), preferences]);
      preferences = undefined;
    } catch {
      if (!closed)
        port.postMessage({ error: "Cannot read open tabs. Reopen to retry." });
      return;
    } finally {
      reading = false;
      if (changed && !closed) scheduleRefresh();
    }
    if (closed) return;
    const current = all.find((tab) => tab.id === sourceId);
    if (current) port.postMessage({ ...snapshot(all, current), shortcuts });
  }

  // Collapse bursts into one read and at most one follow-up while it runs.
  function scheduleRefresh() {
    if (reading) changed = true;
    else timer ??= setTimeout(refresh, 35);
  }

  /** @param {number} id @param {chrome.tabs.OnUpdatedInfo} changes @param {chrome.tabs.Tab} tab */
  function onUpdated(id, changes, tab) {
    if (tab && tab.incognito !== incognito) return;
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
