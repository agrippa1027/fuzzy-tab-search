const origin = "https://suggestqueries.google.com";
export const suggestionOrigin = origin + "/*";

/** @param {string} host */
export function supportsSuggestions(host) {
  return host === "google.com" || host === "youtube.com";
}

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

/** @param {unknown} data @param {string} query */
function parseSuggestions(data, query) {
  if (
    !Array.isArray(data) ||
    typeof data[0] !== "string" ||
    !Array.isArray(data[1])
  )
    return [];
  // The picker already offers the original query. Preserve provider ranking,
  // including spelling corrections that don't start with the typed prefix.
  const seen = new Set([query.trim().toLowerCase()]);
  const results = [];
  for (const value of data[1]) {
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
 * @returns {Promise<string[]>}
 */
export async function fetchSuggestions(host, query, signal) {
  if (
    signal.aborted ||
    !supportsSuggestions(host) ||
    !validSuggestionQuery(query)
  )
    return [];

  // Only the dataset varies. Never derive the request origin from picker input.
  const url = new URL(
    "/complete/search?client=chrome&ie=utf-8&oe=utf-8",
    origin,
  );
  if (host === "youtube.com") url.searchParams.set("ds", "yt");
  // Preserve the trailing space when asking for the next word.
  url.searchParams.set("q", query.trimStart());
  try {
    const response = await fetch(url.href, {
      signal,
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
      cache: "no-store",
    });
    if (!response.ok || signal.aborted) return [];
    const data = await response.json();
    return signal.aborted ? [] : parseSuggestions(data, query);
  } catch {
    // Aborted, offline or malformed responses must never block a search.
    return [];
  }
}
