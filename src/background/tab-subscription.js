/** @typedef {import("./launcher.js").Launcher} Launcher */

/**
 * Only send searchable/displayed fields. In particular, never load arbitrary
 * favicon URLs in the page that opened the picker.
 * @param {chrome.tabs.Tab[]} all
 * @param {chrome.tabs.Tab} source
 * @param {Launcher} launcher
 * @returns {import("../messaging/types.js").TabSnapshot}
 */
function snapshot(all, source, launcher) {
  const address = source.active && launcher.address(source);
  const params = address ? new URL(address).searchParams : undefined;
  const origin = Number(params?.get("origin") ?? -1);
  const token = params?.get("setup");
  /** @type {import("../core/search.js").Tab[]} */
  const rows = [];
  for (const tab of all) {
    if (
      tab.id == null ||
      tab.id < 0 ||
      tab.incognito !== source.incognito ||
      launcher.address(tab)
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
    setupQuery:
      token && !source.incognito ? launcher.takeSetupQuery(token) : undefined,
    tabs: rows,
  };
}

/**
 * @param {chrome.runtime.Port} port
 * @param {typeof chrome.tabs} tabs
 * @param {Launcher} launcher
 * @param {Promise<Record<string, unknown> | undefined> | undefined} preferences
 */
export function subscribeTabs(port, tabs, launcher, preferences) {
  const sourceId = port.sender?.tab?.id;
  const incognito = port.sender?.tab?.incognito;
  let closed = false;
  let reading = false;
  let changed = false;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;

  async function refresh() {
    timer = undefined;
    reading = true;
    changed = false;
    let all, settings;
    try {
      [all, settings] = await Promise.all([tabs.query({}), preferences]);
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
    if (!current) return;
    port.postMessage({
      ...snapshot(all, current, launcher),
      shortcuts: settings?.shortcuts,
    });
  }

  // Collapse bursts into one read and at most one follow-up while it runs.
  function scheduleRefresh() {
    if (reading) changed = true;
    else timer ??= setTimeout(refresh, 35);
  }

  /** @param {number} _id @param {chrome.tabs.OnUpdatedInfo} changes @param {chrome.tabs.Tab} tab */
  function onUpdated(_id, changes, tab) {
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

  function close() {
    closed = true;
    clearTimeout(timer);
    for (const event of events) event?.removeListener(scheduleRefresh);
    tabs.onUpdated.removeListener(onUpdated);
    port.onDisconnect.removeListener(close);
  }

  port.onDisconnect.addListener(close);
  void refresh();
}
