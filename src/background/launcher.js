import { TOGGLE } from "../messaging/types.js";
import { createHistoryBridge } from "./history-bridge.js";

/** @typedef {ReturnType<typeof createLauncher>} Launcher */

/** @param {typeof chrome} api */
export function createLauncher(api) {
  const { tabs } = api;
  const pickerUrl = api.runtime.getURL("picker.html");
  const frames = createHistoryBridge(api, sendToHost);
  /** @type {Map<string, {query: string, timer: number}>} */
  const setupQueries = new Map();

  /** @param {chrome.tabs.Tab} tab */
  function address(tab) {
    const url = tab.url || tab.pendingUrl;
    if (url === pickerUrl || url?.startsWith(pickerUrl + "?")) return url;
  }

  /** @param {number} id @param {object} message */
  async function sendToHost(id, message) {
    try {
      return await tabs.sendMessage(id, message, { frameId: 0 });
    } catch {
      return undefined;
    }
  }

  /** @param {chrome.tabs.Tab} [tab] */
  async function openPicker(tab) {
    const active =
      tab ?? (await tabs.query({ active: true, currentWindow: true }))[0];
    const id = active?.id;
    if (id == null) return;
    if (address(active)) return tabs.remove(id);

    const withHistory =
      !active.incognito &&
      (await api.permissions.contains({ permissions: ["history"] }));
    const token = withHistory ? frames.authorize(id) : undefined;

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
      if (token) frames.revoke(id, token);
    }
    return openStandalone(id);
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
      tabs.create({
        openerTabId: id,
        windowId: current.windowId,
        url: url.href,
      });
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

  return { trigger, frames, address, openStandalone, takeSetupQuery };
}
