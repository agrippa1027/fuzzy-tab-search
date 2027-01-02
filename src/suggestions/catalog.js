// Keys are the picker's search destinations. Only providers that don't allow
// cross-origin reads need an optional host grant, separate from user consent.
const google = {
  origin: "https://suggestqueries.google.com/*",
  timeoutMs: 2000,
};

/** @typedef {{name: string, detail: string, origin?: string, delayMs?: number, timeoutMs?: number}} Provider */
/** @type {Map<string, Provider>} */
export const providers = new Map([
  ["google.com", { name: "Google", detail: "Search queries", ...google }],
  [
    "youtube.com",
    {
      name: "YouTube",
      detail: "Search queries via Google",
      ...google,
    },
  ],
  [
    "duckduckgo.com",
    {
      name: "DuckDuckGo",
      detail: "Search queries",
      origin: "https://ac.duckduckgo.com/*",
    },
  ],
  [
    "bing.com",
    {
      name: "Bing",
      detail: "Search queries",
      origin: "https://api.bing.com/*",
    },
  ],
  [
    "wikipedia.org",
    { name: "Wikipedia", detail: "Article titles", delayMs: 140 },
  ],
  ["npmjs.com", { name: "npm", detail: "Package names", delayMs: 200 }],
  [
    "github.com",
    { name: "GitHub", detail: "Public repositories", delayMs: 400 },
  ],
  [
    "stackoverflow.com",
    { name: "Stack Overflow", detail: "Tags via Stack Exchange", delayMs: 300 },
  ],
]);

/** @param {unknown} saved @returns {string[]} */
export function selectedSites(saved) {
  // Before per-site settings, the single checkbox covered just these two.
  if (saved === true) return ["google.com", "youtube.com"];
  if (!Array.isArray(saved)) return [];
  return [...providers.keys()].filter((host) => saved.includes(host));
}

/** @param {unknown} saved @param {typeof chrome.permissions} permissions */
export async function enabledSites(saved, permissions) {
  const sites = selectedSites(saved);
  const origins = new Set(sites.map((host) => providers.get(host)?.origin));
  await Promise.all(
    [...origins].map(async (origin) => {
      if (!origin) return;
      const granted = await permissions
        .contains({ origins: [origin] })
        .catch(() => false);
      if (!granted) origins.delete(origin);
    }),
  );
  return sites.filter((host) => origins.has(providers.get(host)?.origin));
}
