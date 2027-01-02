import { enabledSites, providers, selectedSites } from "./catalog.js";
import { fetchSuggestions } from "./providers.js";

/**
 * A regular picker owns at most one fetch. Only accept requests while
 * both the preference and host permission are active.
 * @param {chrome.runtime.Port} port
 * @param {typeof chrome} api
 * @param {Promise<Record<string, unknown> | undefined>} settings
 * @param {import("./limits.js").SuggestionLimits} limits
 */
export function serveSuggestions(port, api, settings, limits) {
  const { permissions, storage } = api;
  /** @type {AbortController | undefined} */
  let active;
  /** @type {string[]} */
  let hosts = [];
  let closed = false;

  function cancel() {
    active?.abort();
    active = undefined;
  }

  /** @param {{type: string, revision: number, host: string, query: string}} message */
  async function handle({ type, revision, host, query }) {
    if (type === "cancel-suggestions") return cancel();
    if (
      type !== "suggest" ||
      !Number.isSafeInteger(revision) ||
      !hosts.includes(host)
    )
      return;
    cancel();
    const controller = new AbortController();
    active = controller;
    // Allow cold connections time to finish. Edits and submission never
    // wait for this deadline and can supersede the request immediately.
    const timeout = providers.get(host)?.timeoutMs ?? 4000;
    const timer = setTimeout(() => controller.abort(), timeout);
    const items = await fetchSuggestions(
      host,
      query,
      controller.signal,
      limits,
    );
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

  // A setting change can narrow this session, never grant access to text
  // that was already in the box. New opt-ins apply on the next open.
  /** @param {string[]} remaining */
  function restrict(remaining) {
    if (!hosts.length) return close();
    if (remaining.length === hosts.length) return;
    cancel();
    hosts = remaining;
    port.postMessage({ type: "suggestions-enabled", hosts });
    if (!hosts.length) close();
  }

  /** @param {chrome.permissions.Permissions} removed */
  function onRemoved(removed) {
    if (!removed.origins?.length) return;
    restrict(
      hosts.filter((host) => {
        const origin = providers.get(host)?.origin;
        return !origin || !removed.origins?.includes(origin);
      }),
    );
  }

  /** @param {Record<string, chrome.storage.StorageChange>} changes @param {string} area */
  function onChanged(changes, area) {
    const change = changes.onlineSuggestions;
    if (area !== "local" || !change) return;
    const selected = selectedSites(change.newValue);
    restrict(hosts.filter((host) => selected.includes(host)));
  }

  port.onDisconnect.addListener(close);
  permissions.onRemoved.addListener(onRemoved);
  storage.onChanged.addListener(onChanged);
  async function initialize() {
    const saved = await settings;
    if (closed) return;
    hosts = await enabledSites(saved?.onlineSuggestions, permissions);
    if (closed) return;
    if (!hosts.length) return close();
    port.onMessage.addListener(handle);
    port.postMessage({ type: "suggestions-enabled", hosts });
  }
  void initialize().catch(close);
}
