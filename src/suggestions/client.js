import { providers } from "./catalog.js";
import { validSuggestionQuery } from "./providers.js";

// Start quickly when the list is empty. Once we have useful matches, give
// consecutive keystrokes longer to settle before asking for a new ranking.
const firstDelayMs = 40;
const refinementDelayMs = 140;
const minIntervalMs = 200;
const prefixTimeoutMs = 500;
const maxCachedQueries = 32;

/**
 * @typedef {object} Query
 * @property {string} host
 * @property {string} query
 * @property {string} key
 * @property {number} editedAt
 * @property {boolean} hasPreview
 * @property {(items: string[]) => void} show
 */

/** Only exact replies may offer spelling corrections. A shorter query's
 * suggestions must still complete the text that's in the box right now.
 * @param {string[]} items @param {Query} target */
function completions(items, target) {
  const prefix = target.query.toLowerCase();
  return items.filter((text) => {
    const candidate = text.toLowerCase();
    if (candidate.startsWith(prefix)) return candidate.length > prefix.length;
    // Repository results include the owner even when typing just the name.
    return (
      target.host === "github.com" &&
      candidate.startsWith(prefix, candidate.indexOf("/") + 1)
    );
  });
}

// One picker, one in-flight request and one replaceable target. Only the
// background sees dispatched queries. The cache dies with the picker.
export class SuggestionClient {
  /** @type {Map<string, string[]>} */
  cache = new Map();
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  timer;
  /** @type {Query | undefined} */
  latest;
  /** @type {string | undefined} */
  inFlight;
  sentAt = -Infinity;
  revision = 0;

  /** @param {chrome.runtime.Port} port @param {string[]} hosts */
  constructor(port, hosts) {
    this.port = port;
    this.hosts = new Set(hosts);
  }

  // The cache is small. A scan avoids indexing every possible prefix, and
  // still works after backspacing or returning from a different search.
  /** @param {Query} target */
  preview(target) {
    let longest = 0;
    let matches;
    for (const [prefix, items] of this.cache) {
      if (prefix.length <= longest || !target.key.startsWith(prefix)) continue;
      const candidates = completions(items, target);
      if (candidates.length) {
        matches = candidates;
        longest = prefix.length;
      }
    }
    return matches;
  }

  /**
   * Return local matches immediately. Send later replies only to the newest
   * callback, even if several edits shared a single network request.
   * @param {string} host
   * @param {string} query
   * @param {(items: string[]) => void} show
   */
  request(host, query, show) {
    if (!this.hosts.has(host) || !validSuggestionQuery(query)) {
      this.cancel();
      return;
    }
    query = query.trimStart();
    const key = host + "/" + query.toLowerCase();
    const cached = this.cache.get(key);
    if (cached || (this.inFlight && !key.startsWith(this.inFlight)))
      this.cancel();
    if (cached) return cached;

    this.latest = {
      host,
      query,
      key,
      show,
      editedAt: performance.now(),
      hasPreview: false,
    };
    const matches = this.preview(this.latest);
    this.latest.hasPreview = !!matches;
    this.schedule();
    return matches;
  }

  schedule() {
    clearTimeout(this.timer);
    const target = this.latest;
    if (!target || this.inFlight === target.key) return;

    // Heavier APIs get a longer pause and more time to finish a useful prefix.
    const siteDelay = providers.get(target.host)?.delayMs;
    const delay =
      siteDelay ?? (target.hasPreview ? refinementDelayMs : firstDelayMs);
    const prefixWait = siteDelay ? 1000 : prefixTimeoutMs;
    const due = Math.max(
      target.editedAt + delay,
      this.sentAt + (this.inFlight ? prefixWait : minIntervalMs),
    );
    this.timer = setTimeout(
      () => {
        this.timer = undefined;
        this.sentAt = performance.now();
        this.inFlight = target.key;
        this.port.postMessage({
          type: "suggest",
          host: target.host,
          query: target.query,
          revision: ++this.revision,
        });
      },
      Math.max(0, due - performance.now()),
    );
  }

  /** @param {number} revision @param {string[]} items */
  receive(revision, items) {
    const target = this.latest;
    const key = this.inFlight;
    if (!target || !key || revision !== this.revision) return;
    this.inFlight = undefined;
    // An empty reply may be a timeout or temporary failure. Allow a retry.
    if (items.length) {
      if (this.cache.size === maxCachedQueries) {
        const oldest = this.cache.keys().next().value;
        if (oldest !== undefined) this.cache.delete(oldest);
      }
      this.cache.set(key, items);
    }
    if (key === target.key) {
      this.latest = undefined;
      return target.show(items);
    }

    const matches = completions(items, target);
    if (matches.length) target.hasPreview = true;
    this.schedule();
    if (matches.length) target.show(matches);
  }

  cancel() {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.latest = undefined;
    if (this.inFlight) {
      this.inFlight = undefined;
      this.port.postMessage({ type: "cancel-suggestions" });
    }
  }

  // The other end aborts any active fetch when its port closes.
  dispose() {
    this.inFlight = undefined;
    this.cancel();
    this.cache.clear();
  }
}
