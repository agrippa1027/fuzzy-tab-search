import { HistorySearch } from "../core/history.js";
import { FRAME_STATE } from "../messaging/types.js";

/**
 * @param {typeof chrome} api
 * @param {(id: number, message: object) => Promise<unknown>} sendToHost
 */
export function createHistoryBridge(api, sendToHost) {
  const frameUrl = api.runtime.getURL("frame.html");
  /** @type {Map<number, string>} One use, only while the user's invocation is mounting. */
  const pendingFrames = new Map();

  /** @param {number} id */
  function authorize(id) {
    const token = crypto.randomUUID();
    pendingFrames.set(id, token);
    return token;
  }

  /** @param {number} id @param {string} token */
  function revoke(id, token) {
    if (pendingFrames.get(id) === token) pendingFrames.delete(id);
  }

  /** @param {number} id @param {string} token @param {boolean} open */
  function notifyHost(id, token, open) {
    return sendToHost(id, { type: FRAME_STATE, token, open });
  }

  // A worker restart can close the history port before it notifies the host.
  // Only the frame that owns the host's token can dismiss that modal.
  /** @param {chrome.runtime.MessageSender} sender */
  function dismiss(sender) {
    if (
      sender.tab?.id == null ||
      !sender.frameId ||
      !sender.url?.startsWith(frameUrl + "#")
    )
      return;
    const token = sender.url.slice(frameUrl.length + 1);
    void notifyHost(sender.tab.id, token, false);
  }

  // The only web-accessible document is an inert shell until the extension
  // authorizes its URL, tab and one-time token. Never trust a page-created frame.
  /** @param {chrome.runtime.Port} port */
  function connect(port) {
    const sender = port.sender;
    const id = sender?.tab?.id;
    const token = id == null ? undefined : pendingFrames.get(id);
    if (
      id == null ||
      !token ||
      sender?.id !== api.runtime.id ||
      sender.tab?.incognito ||
      !sender.frameId ||
      sender.url !== frameUrl + "#" + token ||
      !api.history
    ) {
      port.disconnect();
      return;
    }
    pendingFrames.delete(id);
    serveHistory(port, api, (open) => void notifyHost(id, token, open));
  }

  return { authorize, revoke, connect, dismiss };
}

/**
 * @param {chrome.runtime.Port} port
 * @param {typeof chrome} api
 * @param {(open: boolean) => void} notifyHost
 */
function serveHistory(port, api, notifyHost) {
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
  function onRemoved(removed) {
    if (removed.permissions?.includes("history")) disable();
  }

  function close() {
    disable(false);
    port.onMessage.removeListener(onMessage);
    port.onDisconnect.removeListener(close);
    notifyHost(false);
  }

  /** @param {{ type: string, query: string, revision: number }} message */
  function onMessage({ type, query, revision }) {
    if (type === "mounted") return notifyHost(true);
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
  }

  api.permissions.onRemoved.addListener(onRemoved);
  port.onDisconnect.addListener(close);
  port.onMessage.addListener(onMessage);
  port.postMessage({ type: "ready" });
}
