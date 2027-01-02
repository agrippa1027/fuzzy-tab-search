// Shared across picker sessions in this background instance. Only timestamps
// survive a closed picker, never the search terms or returned suggestions.
export class SuggestionLimits {
  /** @type {Map<string, number>} */
  pausedUntil = new Map();
  /** @type {number[]} */
  githubRequests = [];

  /** @param {string} host */
  allow(host) {
    const now = Date.now();
    if ((this.pausedUntil.get(host) ?? 0) > now) return false;
    if (host === "github.com") {
      // Unauthenticated repository search has a ten-request minute budget.
      const times = this.githubRequests;
      while (times.length && times[0] <= now - 60000) times.shift();
      if (times.length >= 10) return false;
      times.push(now);
    }
    return true;
  }

  /** @param {string} host @param {Response} response */
  observe(host, response) {
    const { headers, status } = response;
    if (host === "github.com" && headers.get("x-ratelimit-remaining") === "0") {
      const reset = Number(headers.get("x-ratelimit-reset")) * 1000;
      this.pause(host, reset > Date.now() ? reset : Date.now() + 60000);
    }
    if (status === 429 || status === 403) {
      const retry = headers.get("retry-after") || "60";
      const until = /^\d+$/.test(retry)
        ? Date.now() + Number(retry) * 1000
        : Date.parse(retry);
      this.pause(host, until || Date.now() + 60000);
    }
  }

  /** @param {string} host @param {number} until */
  pause(host, until) {
    this.pausedUntil.set(
      host,
      Math.max(this.pausedUntil.get(host) ?? 0, until),
    );
  }
}
