/** @param {string} name @param {string} host @param {string} url @param {string} [param] */
function provider(name, host, url, param = "q") {
  return { name, host, url, param };
}

// Site searches use fixed destinations. Direct navigation is separate.
const google = provider(
  "Google",
  "google.com",
  "https://www.google.com/search",
);
const providers = [
  google,
  provider(
    "YouTube",
    "youtube.com",
    "https://www.youtube.com/results",
    "search_query",
  ),
  provider("Reddit", "reddit.com", "https://www.reddit.com/search/"),
  provider("DuckDuckGo", "duckduckgo.com", "https://duckduckgo.com/"),
  provider("Bing", "bing.com", "https://www.bing.com/search"),
  provider(
    "Brave Search",
    "search.brave.com",
    "https://search.brave.com/search",
  ),
  provider("GitHub", "github.com", "https://github.com/search"),
  provider(
    "Wikipedia",
    "wikipedia.org",
    "https://en.wikipedia.org/w/index.php",
    "search",
  ),
  provider(
    "Stack Overflow",
    "stackoverflow.com",
    "https://stackoverflow.com/search",
  ),
  provider("Amazon", "amazon.com", "https://www.amazon.com/s", "k"),
  provider("npm", "npmjs.com", "https://www.npmjs.com/search"),
];

/** @param {string} host */
function validHost(host) {
  return (
    typeof host === "string" &&
    host.length <= 253 &&
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host) &&
    !/\.(?:local|localhost|internal|lan|home|onion)$/.test(host)
  );
}

/**
 * Parse explicit web links from input, history or extension messages.
 * Only the input field may infer HTTPS from a bare domain.
 * @param {string} value @param {boolean} [allowDomain]
 */
export function webUrl(value, allowDomain = false) {
  if (typeof value !== "string") return;
  const text = value.trim();
  if (!text || text.length > 65536 || /[\s\\\x00-\x1f\x7f]/.test(text)) return;
  const explicit = /^https?:\/\//i.test(text);
  const authority = text.replace(/^https?:\/\//i, "").split(/[/?#]/, 1)[0];
  if (!authority || authority.includes("@")) return;
  if (!explicit) {
    const host = authority.replace(/:\d+$/, "").toLowerCase();
    if (!allowDomain || !validHost(host)) return;
  }
  try {
    const url = new URL(explicit ? text : "https://" + text);
    if (
      url.username ||
      url.password ||
      !url.hostname ||
      url.href.length > 65536
    )
      return;
    return url.href;
  } catch {
    return;
  }
}

/** @typedef {{name: string, host: string, viaGoogle: boolean}} Site */

/** @param {string} query @returns {Site | undefined} */
export function suggestSite(query) {
  const prefix = query.toLowerCase().replace(/^www\./, "");
  if (prefix.length < 2) return;
  const exact = validHost(prefix);
  const match = providers.find(({ name, host }) =>
    exact
      ? host === prefix
      : name.toLowerCase().startsWith(prefix) || host.startsWith(prefix),
  );
  if (match) return { name: match.name, host: match.host, viaGoogle: false };
  if (exact) return { name: prefix, host: prefix, viaGoogle: true };
}

/** @param {string} host @param {string} query */
export function searchUrl(host, query) {
  if (
    !validHost(host) ||
    typeof query !== "string" ||
    !query.trim() ||
    query.length > 512
  )
    throw new Error("Invalid site search.");
  const site = providers.find((provider) => provider.host === host);
  const { url, param } = site ?? google;
  const destination = new URL(url);
  destination.searchParams.set(
    param,
    site ? query.trim() : "site:" + host + " " + query.trim(),
  );
  return destination.href;
}
