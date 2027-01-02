import { providers } from "./catalog.js";

/** @typedef {import("./limits.js").SuggestionLimits} SuggestionLimits */

// Keep links, local paths and email addresses out of as-you-type requests.
const schemeOrPath = /^(?:[a-z][\w+.-]*:|(?:~|\.{1,2})?[/\\])|:\/\//i;
const address =
  /\S@|(?:^|\s)(?:localhost|\d+(?:\.\d+){3}|\[[\da-f:]+\]|[^\s/:?#]+\.[a-z]{2,})(?:[/:?#]|$)/i;
const unsafeText = /[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/;

/** @param {string} query */
export function validSuggestionQuery(query) {
  if (typeof query !== "string" || query.length > 512) return false;
  const text = query.trim();
  return (
    /^../u.test(text) &&
    !unsafeText.test(query) &&
    !schemeOrPath.test(text) &&
    !address.test(text)
  );
}

// Use fixed HTTPS endpoints only. A custom site searched via Google must
// never become an autocomplete destination.
const google =
  "https://suggestqueries.google.com/complete/search?client=chrome&ie=utf-8&oe=utf-8";

/** @param {string} host @param {string} query */
function suggestionUrl(host, query) {
  const text = encodeURIComponent(query.trimStart());
  switch (host) {
    case "google.com":
      return google + "&q=" + text;
    case "youtube.com":
      return google + "&ds=yt&q=" + text;
    case "duckduckgo.com":
      return "https://ac.duckduckgo.com/ac/?type=list&q=" + text;
    case "bing.com":
      return "https://api.bing.com/osjson.aspx?query=" + text;
    case "wikipedia.org":
      return (
        "https://en.wikipedia.org/w/api.php?action=opensearch&format=json&origin=*&limit=8&search=" +
        text
      );
    case "npmjs.com":
      return "https://registry.npmjs.org/-/v1/search?size=8&text=" + text;
    case "github.com":
      return (
        "https://api.github.com/search/repositories?sort=stars&per_page=8&q=" +
        text +
        "+in:name"
      );
    case "stackoverflow.com":
      return (
        "https://api.stackexchange.com/2.3/tags?site=stackoverflow&pagesize=8&inname=" +
        text
      );
  }
}

/** @param {string} host @param {unknown} data @param {SuggestionLimits} limits @returns {unknown[]} */
function candidates(host, data, limits) {
  if (!data || typeof data !== "object") return [];
  switch (host) {
    case "npmjs.com":
      if (!("objects" in data) || !Array.isArray(data.objects)) return [];
      return data.objects.map((item) => item?.package?.name);
    case "github.com":
      if (!("items" in data) || !Array.isArray(data.items)) return [];
      return data.items.map((item) => item?.full_name);
    case "stackoverflow.com":
      if ("backoff" in data && typeof data.backoff === "number")
        limits.pause(host, Date.now() + data.backoff * 1000);
      if (!("items" in data) || !Array.isArray(data.items)) return [];
      return data.items.map((item) => item?.name);
    default:
      // Google, YouTube, DuckDuckGo, Bing and Wikipedia use OpenSearch lists.
      return Array.isArray(data) &&
        typeof data[0] === "string" &&
        Array.isArray(data[1])
        ? data[1]
        : [];
  }
}

/** @param {unknown[]} values @param {string} query */
function uniqueSuggestions(values, query) {
  // Keep the provider's order and let the picker offer the original query.
  const seen = new Set([query.trim().toLowerCase()]);
  const results = [];
  for (const value of values) {
    if (typeof value !== "string" || value.length > 512) continue;
    if (unsafeText.test(value) || /<[^>]+>/.test(value)) continue;
    const text = value.trim();
    const key = text.toLowerCase();
    if (!text || seen.has(key)) continue;
    seen.add(key);
    results.push(text);
    if (results.length === 8) break;
  }
  return results;
}

/**
 * @param {string} host
 * @param {string} query
 * @param {AbortSignal} signal
 * @param {SuggestionLimits} limits
 * @returns {Promise<string[]>}
 */
export async function fetchSuggestions(host, query, signal, limits) {
  if (signal.aborted || !providers.has(host) || !validSuggestionQuery(query))
    return [];
  try {
    const url = suggestionUrl(host, query);
    if (!url || !limits.allow(host)) return [];
    const response = await fetch(url, {
      signal,
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
      cache: "no-store",
      headers:
        host === "wikipedia.org"
          ? {
              "Api-User-Agent":
                "FuzzyTabSearch (https://github.com/agrippa1027/fuzzy-tab-search)",
            }
          : undefined,
    });
    limits.observe(host, response);
    if (!response.ok || signal.aborted) return [];
    const data = await response.json();
    return signal.aborted
      ? []
      : uniqueSuggestions(candidates(host, data, limits), query);
  } catch {
    // Aborted, offline or malformed responses must never block a search.
    return [];
  }
}
