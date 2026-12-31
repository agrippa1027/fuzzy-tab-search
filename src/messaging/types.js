export const PICKER_PORT = "tab-search";
export const HISTORY_PORT = "history-frame";
export const FRAME_STATE = "history-frame-state";
export const TOGGLE = "toggle-picker";
export const RUN = "run-tab-action";

/**
 * @typedef {object} TabSnapshot
 * @property {import("../core/search.js").Tab[]} tabs
 * @property {number} currentWindowId
 * @property {boolean} incognito
 * @property {string} [setupQuery]
 * @property {unknown} [shortcuts]
 */

/** @typedef {"activate" | "close" | "pin" | "mute"} TabAction */
/**
 * @typedef {{
 *   action: TabAction, tabId: number
 * } | {action: "open", url: string}
 *   | {action: "search", host: string, query: string}
 *   | {action: "setup-history", query: string}
 *   | {action: "options"}} PickerAction
 */
