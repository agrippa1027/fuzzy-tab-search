import { fetchSuggestions, suggestionOrigin } from "./providers.js";

const timeoutMs = 2000;

/**
 * A regular picker owns at most one fetch. Only accept requests while
 * both the preference and host permission are active.
 * @param {chrome.runtime.Port} port
 * @param {typeof chrome} api
 * @param {Promise<Record<string, unknown> | undefined>} settings
 */
export function serveSuggestions(port, api, settings) {
  const { permissions, storage } = api;
  /** @type {AbortController | undefined} */
  let active;
  let closed = false;

  function cancel() {
    active?.abort();
    active = undefined;
  }

  /** @param {{type: string, revision: number, host: string, query: string}} message */
  async function handle({ type, revision, host, query }) {
    if (type === "cancel-suggestions") return cancel();
    if (type !== "suggest" || !Number.isSafeInteger(revision)) return;
    cancel();
    const controller = new AbortController();
    active = controller;
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const items = await fetchSuggestions(host, query, controller.signal);
    clearTimeout(timer);
    if (active !== controller) return;
    active = undefined;
    port.postMessage({ type: "suggestions", revision, items });
  }

  function close() {
    closed = true;
    cancel();
    port.onMessage.removeListener(handle);
    port.onDisconnect.removeListener(close);
    permissions.onRemoved.removeListener(onRemoved);
    storage.onChanged.removeListener(onChanged);
  }

  function disable() {
    close();
    port.postMessage({ type: "suggestions-enabled", enabled: false });
  }

  /** @param {chrome.permissions.Permissions} removed */
  function onRemoved(removed) {
    if (removed.origins?.includes(suggestionOrigin)) disable();
  }

  /** @param {Record<string, chrome.storage.StorageChange>} changes @param {string} area */
  function onChanged(changes, area) {
    const change = changes.onlineSuggestions;
    if (area === "local" && change && change.newValue !== true) disable();
  }

  port.onDisconnect.addListener(close);
  permissions.onRemoved.addListener(onRemoved);
  storage.onChanged.addListener(onChanged);
  async function initialize() {
    const saved = await settings;
    if (closed) return;
    if (saved?.onlineSuggestions !== true) return close();
    const granted = await permissions.contains({ origins: [suggestionOrigin] });
    if (closed) return;
    if (!granted) return close();
    port.onMessage.addListener(handle);
    port.postMessage({ type: "suggestions-enabled", enabled: true });
  }
  void initialize().catch(close);
}
