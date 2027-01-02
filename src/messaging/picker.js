import { PICKER_PORT, RUN, TOGGLE } from "./types.js";
import { SuggestionClient } from "../suggestions/client.js";

/**
 * Acknowledge an embedded picker once its extension frame is ready.
 * @param {typeof chrome.runtime} runtime
 * @param {(token?: string) => boolean | void | Promise<boolean>} callback
 */
export function onToggle(runtime, callback) {
  runtime.onMessage.addListener((message, sender, respond) => {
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
  });
}

/**
 * Keep a subscription only for the lifetime of a visible picker. Commands use
 * independent messages so a sleeping service worker can still handle them.
 * @param {typeof chrome.runtime} runtime
 * @param {{
 *   onTabs: (snapshot: import("./types.js").TabSnapshot) => void,
 *   onSuggestionsChanged?: (client: SuggestionClient | undefined) => void,
 *   onError: (error: Error) => void,
 * }} handlers
 */
export function connectPicker(
  runtime,
  { onTabs, onSuggestionsChanged, onError },
) {
  let closed = false;
  /** @type {chrome.runtime.Port} */
  let port;
  /** @type {SuggestionClient | undefined} */
  let suggestions;

  /** @param {string[]} hosts */
  function setSuggestions(hosts) {
    suggestions?.dispose();
    suggestions = hosts.length ? new SuggestionClient(port, hosts) : undefined;
    onSuggestionsChanged?.(suggestions);
  }

  function subscribe() {
    let ready = false;
    port = runtime.connect({ name: PICKER_PORT });
    port.onMessage.addListener((message) => {
      if (closed) return;
      if (message.type === "suggestions-enabled")
        return setSuggestions(message.hosts);
      if (message.type === "suggestions")
        return suggestions?.receive(message.revision, message.items);
      if (message.error) {
        onError(new Error(message.error));
        return;
      }
      ready = true;
      onTabs(message);
    });
    port.onDisconnect.addListener(() => {
      const reason = runtime.lastError?.message;
      if (closed) return;
      if (suggestions) setSuggestions([]);
      // A worker can go idle during a long search. Reconnect only if the
      // previous session succeeded, never loop on connection failures.
      if (ready && runtime.id) subscribe();
      else
        onError(
          new Error(reason || "Tab search disconnected. Reopen to retry."),
        );
    });
  }

  /** @param {import("./types.js").PickerAction} request */
  async function send(request) {
    if (closed) throw new Error("Tab search is closed.");
    const response = await runtime.sendMessage({ type: RUN, ...request });
    if (!response?.ok) throw new Error(response?.error || "Tab action failed.");
  }

  subscribe();
  return {
    send,
    disconnect() {
      closed = true;
      suggestions?.dispose();
      suggestions = undefined;
      port.disconnect();
    },
  };
}
