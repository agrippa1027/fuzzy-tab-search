/** @typedef {chrome.tabs.Tab} Tab */
/** @typedef {{ tab: Tab, duplicate: boolean, titleMatches: readonly number[], urlMatches: readonly number[] }} Result */
/** @typedef {{ text: string, chars: string[], literal: boolean }} Term */

const TITLE_BONUS = 8;
/** @type {readonly number[]} Shared by fields with no highlights. */
const NO_HIGHLIGHTS = Object.freeze([]);

/** @param {string} text */
function fold(text) {
  const lower = text.toLowerCase();
  if (!/[^\x00-\x7f]/.test(lower)) return lower;
  return lower
    .replaceAll("ς", "σ") // A final sigma may be in the middle of a longer match.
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
/** @typedef {{tab: Tab, duplicate: boolean, title?: Field, url?: Field}} Entry */

/**
 * @param {Field} field
 * @param {Term} term
 */
function match({ text, start, raw, offsets }, term) {
  if (start && /^(?:https?:|www\.)/.test(term.text)) start = 0;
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
  if (exact === -1 && (term.literal || term.chars.length === 1)) return;
  const forward = new Array(term.text.length);
  if (exact !== -1) {
    for (let i = 0; i < forward.length; i++) forward[i] = exact + i;
    return { positions: forward, score: score(forward) };
  }

  // A forward subsequence catches initials. A reverse pass from its end
  // also finds the tighter match in e.g. "a very long abc" for "ac".
  let offset = 0;
  let cursor = start;
  for (const char of term.chars) {
    const i = text.indexOf(char, cursor);
    if (i === -1) return;
    forward[offset++] = i;
    if (char.length === 2) forward[offset++] = i + 1;
    cursor = i + char.length;
  }

  const tight = new Array(forward.length);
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
 * @param {number[] | undefined} positions @param {boolean} single
 */
function highlights({ offsets }, positions, single) {
  // One term already produces ordered, unique indices unless folding changed offsets.
  if (!positions) return NO_HIGHLIGHTS;
  if (single && !offsets) return positions;
  const indices = new Set(offsets ? undefined : positions);
  if (offsets) {
    for (const pos of positions) {
      indices.add(offsets[pos]);
      // Include any combining marks stripped by fold().
      for (let i = offsets[pos] + 1; i < offsets[pos + 1]; i++) indices.add(i);
    }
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
  let titlePositions, urlPositions;
  for (const term of terms) {
    const a = match(title, term);
    const b = match(url, term);
    if (a && (!b || a.score + TITLE_BONUS >= b.score)) {
      score += a.score + TITLE_BONUS;
      if (titlePositions) titlePositions.push(...a.positions);
      else titlePositions = a.positions;
    } else if (b) {
      score += b.score;
      if (urlPositions) urlPositions.push(...b.positions);
      else urlPositions = b.positions;
    } else {
      return;
    }
  }
  return {
    score,
    titleMatches: highlights(title, titlePositions, terms.length === 1),
    urlMatches: highlights(url, urlPositions, terms.length === 1),
  };
}

/** @param {string | undefined} title @param {string} url @param {Term[]} terms */
export function matchPage(title, url, terms) {
  return matchFields(prepare(title), prepare(url, true), terms);
}

/**
 * Keep tabs in display order. Normalize each field only when text is queried.
 * @param {readonly Tab[]} tabs
 * @param {number} currentWindowId
 */
export function createIndex(tabs, currentWindowId) {
  /** @param {Tab} tab */
  const isCurrent = (tab) =>
    Number(tab.active === true && tab.windowId === currentWindowId);
  /** @param {Tab} a @param {Tab} b */
  const byRecency = (a, b) =>
    isCurrent(a) - isCurrent(b) ||
    (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0);
  /** @type {Map<string, Tab>} */
  const byUrl = new Map();
  const duplicates = new Set();
  let previous;
  for (const tab of tabs) {
    if (!previous || byRecency(tab, previous) < 0) previous = tab;
    if (!tab.url) continue;
    if (byUrl.has(tab.url)) duplicates.add(tab.url);
    else byUrl.set(tab.url, tab);
  }

  /** @param {Tab} a @param {Tab} b */
  const pinnedFirst = (a, b) => Number(!!b.pinned) - Number(!!a.pinned);
  /** @type {Entry[]} */
  const entries = [...tabs]
    .sort((a, b) => pinnedFirst(a, b) || byRecency(a, b))
    .map((tab) => ({
      tab,
      duplicate: duplicates.has(tab.url),
      title: undefined,
      url: undefined,
    }));

  /**
   * @param {string} query
   * @param {string} [scope] Additional filter token selected in the UI.
   * @returns {Result[]}
   */
  function search(query, scope = "") {
    const { terms, filters } = parse(query);
    if (scope) filters.add(scope.toLowerCase());
    const here = filters.has("@here");
    const pinned = filters.has("@pinned");
    const audio = filters.has("@audio");
    const muted = filters.has("@muted");
    const sleeping = filters.has("@sleeping");
    const dupes = filters.has("@dupes");
    const results = [];
    const ranked = [];
    for (const entry of entries) {
      const { tab, duplicate } = entry;
      if (
        (pinned && !tab.pinned) ||
        (audio && !tab.audible) ||
        (muted && !tab.mutedInfo?.muted) ||
        (sleeping && !tab.discarded) ||
        (dupes && !duplicate) ||
        (here && tab.windowId !== currentWindowId)
      )
        continue;
      if (!terms.length) {
        results.push({
          tab,
          duplicate,
          titleMatches: NO_HIGHLIGHTS,
          urlMatches: NO_HIGHLIGHTS,
        });
        continue;
      }
      entry.title ??= prepare(tab.title);
      entry.url ??= prepare(tab.url, true);
      const matched = matchFields(entry.title, entry.url, terms);
      if (!matched) continue;
      const { score, titleMatches, urlMatches } = matched;
      ranked.push({
        score,
        result: { tab, duplicate, titleMatches, urlMatches },
      });
    }
    if (!terms.length) return results;
    // Rank matches within each group, preserving MRU order for ties.
    ranked.sort(
      (a, b) => pinnedFirst(a.result.tab, b.result.tab) || b.score - a.score,
    );
    return ranked.map(({ result }) => result);
  }

  return { search, byUrl, duplicates, previousTabId: previous?.id };
}
