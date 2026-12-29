/** @typedef {chrome.tabs.Tab} Tab */
/** @typedef {{ tab: Tab, duplicate: boolean, titleMatches: number[], urlMatches: number[] }} Result */
/** @typedef {{ text: string, chars: string[], literal: boolean }} Term */

const TITLE_BONUS = 8;

/** @param {string} text */
function fold(text) {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/**
 * Keep search offsets in the original strings even when normalization joins
 * or expands characters. Ordinary ASCII titles and URLs need no offset map.
 * @param {string} [raw]
 * @param {boolean} [isUrl]
 */
function prepare(raw = "", isUrl = false) {
  if (typeof raw !== "string") raw = "";
  const text = fold(raw);
  const start = isUrl
    ? (/^(?:https?:\/\/)?(?:www\.)?/.exec(text)?.[0].length ?? 0)
    : 0;
  if (text.length === raw.length && !/[\u0300-\u036f]/.test(raw))
    return { raw, text, start };

  /** @type {number[]} */
  const offsets = [];
  let offset = 0;
  for (const char of raw) {
    const size = fold(char).length;
    for (let i = 0; i < size; i++)
      offsets.push(offset + Math.min(i, char.length - 1));
    offset += char.length;
  }
  offsets.push(offset);
  return { raw, text, start, offsets };
}

/** @typedef {ReturnType<typeof prepare>} Field */

/**
 * @param {Field} field
 * @param {Term} term
 */
function match({ text, start, raw, offsets }, term) {
  if (/^(?:https?:|www\.)/.test(term.text)) start = 0;
  if (term.text.length > text.length - start) return;

  // Prefer whole fields, prefixes and word starts. Gap penalties are
  // logarithmic so initials still work well across long words.
  /** @param {number[]} positions */
  function score(positions) {
    const first = positions[0];
    const span = positions[positions.length - 1] - first + 1;
    let boundaries = 0;
    for (const i of positions) {
      const j = offsets?.[i] ?? i;
      if (
        i === start ||
        !/[\p{L}\p{N}]/u.test(text[i - 1]) ||
        (/[A-Z]/.test(raw[j]) && /[a-z]/.test(raw[j - 1]))
      )
        boundaries++;
    }
    return (
      (term.text.length === text.length - start ? 40 : 0) +
      (first === start ? 8 : 0) +
      (span === positions.length ? 30 : 0) +
      (32 * boundaries) / positions.length -
      5 * Math.log2(1 + span - positions.length) -
      Math.log2(1 + first - start)
    );
  }

  const exact = text.indexOf(term.text, start);
  if (exact !== -1) {
    const positions = Array.from(
      { length: term.text.length },
      (_, i) => exact + i,
    );
    return { positions, score: score(positions) };
  }
  if (term.literal) return;

  // A forward subsequence catches initials. A reverse pass from its end
  // also finds the tighter match in e.g. "a very long abc" for "ac".
  const forward = [];
  let cursor = start;
  for (const char of term.chars) {
    const i = text.indexOf(char, cursor);
    if (i === -1) return;
    forward.push(i);
    if (char.length === 2) forward.push(i + 1);
    cursor = i + char.length;
  }

  const tight = new Array(forward.length);
  let offset = tight.length;
  for (let i = term.chars.length - 1; i >= 0; i--) {
    const char = term.chars[i];
    cursor = text.lastIndexOf(char, cursor - char.length);
    if (char.length === 2) tight[--offset] = cursor + 1;
    tight[--offset] = cursor;
  }
  const early = score(forward);
  const compact = score(tight);
  return compact > early
    ? { positions: tight, score: compact }
    : { positions: forward, score: early };
}

/**
 * @param {Field} field
 * @param {number[]} positions
 */
function highlights({ offsets }, positions) {
  if (!positions.length) return positions;
  const indices = new Set();
  for (const pos of positions) {
    if (!offsets) {
      indices.add(pos);
      continue;
    }
    indices.add(offsets[pos]);
    // Include any combining marks stripped by fold().
    for (let i = offsets[pos] + 1; i < offsets[pos + 1]; i++) indices.add(i);
  }
  return [...indices].sort((a, b) => a - b);
}

/** @param {string} query */
export function parse(query) {
  /** @type {Term[]} */
  const terms = [];
  const filters = new Set();
  for (const [, quoted, bare] of query.matchAll(/"([^"]*)(?:"|$)|(\S+)/g)) {
    if (bare && /^@(here|audio|pinned|muted|sleeping|dupes)$/i.test(bare)) {
      filters.add(bare.toLowerCase());
    } else {
      const text = fold(quoted ?? bare);
      if (text)
        terms.push({ text, chars: [...text], literal: quoted !== undefined });
    }
  }
  return { terms, filters };
}

/**
 * @param {Field} title @param {Field} url @param {Term[]} terms
 */
function matchFields(title, url, terms) {
  let score = 0;
  const titlePositions = [];
  const urlPositions = [];
  for (const term of terms) {
    const a = match(title, term);
    const b = match(url, term);
    if (a && (!b || a.score + TITLE_BONUS >= b.score)) {
      score += a.score + TITLE_BONUS;
      for (const pos of a.positions) titlePositions.push(pos);
    } else if (b) {
      score += b.score;
      for (const pos of b.positions) urlPositions.push(pos);
    } else {
      return;
    }
  }
  return {
    score,
    titleMatches: highlights(title, titlePositions),
    urlMatches: highlights(url, urlPositions),
  };
}

/** @param {string | undefined} title @param {string} url @param {Term[]} terms */
export function matchPage(title, url, terms) {
  return matchFields(prepare(title), prepare(url, true), terms);
}

/**
 * Normalize once per tab snapshot. Search results refer to the original tabs.
 * @param {readonly Tab[]} tabs
 * @param {number} currentWindowId
 */
export function createIndex(tabs, currentWindowId) {
  /** @param {Tab} tab */
  const isCurrent = (tab) =>
    Number(tab.active === true && tab.windowId === currentWindowId);
  const hasPinned = tabs.some((tab) => tab.pinned);
  /** @type {Map<string, Tab>} */
  const byUrl = new Map();
  const duplicates = new Set();
  for (const tab of tabs) {
    if (!tab.url) continue;
    if (byUrl.has(tab.url)) duplicates.add(tab.url);
    else byUrl.set(tab.url, tab);
  }

  const entries = [...tabs]
    .sort(
      (a, b) =>
        isCurrent(a) - isCurrent(b) ||
        (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0),
    )
    .map((tab) => ({
      tab,
      duplicate: duplicates.has(tab.url),
      title: prepare(tab.title),
      url: prepare(tab.url, true),
    }));

  /**
   * @param {string} query
   * @param {string} [scope] Additional filter token selected in the UI.
   * @returns {Result[]}
   */
  function search(query, scope = "") {
    const { terms, filters } = parse(query);
    if (scope) filters.add(scope.toLowerCase());
    const results = [];
    for (const { tab, title, url, duplicate } of entries) {
      if (
        (filters.has("@here") && tab.windowId !== currentWindowId) ||
        (filters.has("@pinned") && !tab.pinned) ||
        (filters.has("@audio") && !tab.audible) ||
        (filters.has("@muted") && !tab.mutedInfo?.muted) ||
        (filters.has("@sleeping") && !tab.discarded) ||
        (filters.has("@dupes") && !duplicate)
      )
        continue;

      const matched = matchFields(title, url, terms);
      if (!matched) continue;
      const { score, titleMatches, urlMatches } = matched;
      results.push({
        score,
        result: { tab, duplicate, titleMatches, urlMatches },
      });
    }
    // Rank matches within each group, preserving MRU order for ties.
    if (terms.length || hasPinned) {
      results.sort(
        (a, b) =>
          Number(!!b.result.tab.pinned) - Number(!!a.result.tab.pinned) ||
          b.score - a.score,
      );
    }
    return results.map(({ result }) => result);
  }

  return { search, byUrl, duplicates, previousTabId: entries[0]?.tab.id };
}
