import { PICKER_PORT, RUN, TOGGLE } from "./message-types.js";

const { runtime } = typeof browser !== "undefined" ? browser : chrome;

/**
 * Acknowledge an embedded picker once its extension frame is ready.
 * @param {(token?: string) => boolean | void | Promise<boolean>} callback
 */
export function onToggle(callback) {
  /** @type {Parameters<typeof runtime.onMessage.addListener>[0]} */
  const listener = (message, sender, respond) => {
    if (sender.id !== runtime.id || message?.type !== TOGGLE) return;
    try {
      const result = callback(message.token);
      if (result instanceof Promise) {
        result.then(respond, () => respond(false));
        return true;
      }
      respond(result !== false);
    } catch (error) {
      console.error("Could not mount Fuzzy Tab Search", error);
      respond(false);
    }
  };
  runtime.onMessage.addListener(listener);
  return () => runtime.onMessage.removeListener(listener);
}

/**
 * Keep a subscription only for the lifetime of a visible picker. Commands use
 * independent messages so a sleeping service worker can still handle them.
 * @param {{
 *   onTabs: (tabs: chrome.tabs.Tab[], currentWindowId: number, incognito: boolean, setupQuery?: string) => void,
 *   onError: (error: Error) => void,
 * }} handlers
 */
export function connectPicker({ onTabs, onError }) {
  let closed = false;
  /** @type {chrome.runtime.Port} */
  let port;

  function subscribe() {
    let ready = false;
    port = runtime.connect({ name: PICKER_PORT });
    port.onMessage.addListener((message) => {
      if (closed) return;
      if (message.error) {
        onError(new Error(message.error));
        return;
      }
      ready = true;
      onTabs(
        message.tabs,
        message.currentWindowId,
        message.incognito,
        message.setupQuery,
      );
    });
    port.onDisconnect.addListener(() => {
      const reason = runtime.lastError?.message;
      if (closed) return;
      // A worker can go idle during a long search. Reconnect only if the
      // previous session succeeded, never loop on connection failures.
      if (ready && runtime.id) subscribe();
      else
        onError(
          new Error(reason || "Tab search disconnected. Reopen to retry."),
        );
    });
  }

  /** @param {object} request */
  async function send(request) {
    if (closed) throw new Error("Tab search is closed.");
    const response = await runtime.sendMessage({ type: RUN, ...request });
    if (!response?.ok) throw new Error(response?.error || "Tab action failed.");
  }

  subscribe();
  return {
    /**
     * @param {"activate" | "close" | "pin" | "mute"} action
     * @param {number} tabId
     */
    run(action, tabId) {
      return send({ action, tabId });
    },
    /** @param {string} host @param {string} query */
    search(host, query) {
      return send({ action: "search", host, query });
    },
    /** @param {string} url */
    open(url) {
      return send({ action: "open", url });
    },
    /** @param {string} query */
    setupHistory(query) {
      return send({ action: "setup-history", query });
    },
    disconnect() {
      closed = true;
      port.disconnect();
    },
  };
}
