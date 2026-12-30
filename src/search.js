/** @typedef {chrome.tabs.Tab} Tab */
/** @typedef {{ tab: Tab, duplicate: boolean, titleMatches: readonly number[], urlMatches: readonly number[] }} Result */
/** @typedef {{ text: string, chars: string[], literal: boolean }} Term */

const TITLE_BONUS = 8;
const WORD_CHAR = /[\p{L}\p{N}]/u;
const WORD_START = 8;
const CONSECUTIVE = 10;
// Initials can jump over a long word. Inside words allow short omissions
// such as the three letters between the two f's in Firefox.
const MAX_WORD_GAP = 24;
const MAX_INNER_GAP = 3;
// Limit alignment work on pathological repeated strings. Exact matches are unlimited.
const MAX_ALIGNMENT_CELLS = 65536;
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
  // Preserve offsets into the full URL, including fragments after a query.
  // Browser metadata such as ?client=firefox should not match ordinary words.
  const query = isUrl ? text.search(/[?#]/) : -1;
  let primary = text;
  if (text[query] === "?") {
    const hash = text.indexOf("#", query);
    primary = text.slice(0, query);
    if (hash !== -1) primary = primary.padEnd(hash) + text.slice(hash);
  }
  if (text.length === raw.length && !/[\u0300-\u036f]/.test(raw))
    return { raw, text, primary, start };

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
  return { raw, text, primary, start, offsets };
}

/** @typedef {ReturnType<typeof prepare>} Field */
/** @typedef {{tab: Tab, duplicate: boolean, title?: Field, url?: Field}} Entry */

/** @param {Field} field @param {Term} term @param {boolean} single */
function match({ text, primary, start, raw, offsets }, term, single) {
  if (start && /^(?:https?:|www\.)/.test(term.text)) start = 0;
  if (!term.literal && !/[?&=]/.test(term.text)) text = primary;
  const size = term.text.length;
  if (size > text.length - start) return;

  /** @param {number} i */
  const wordStart = (i) => i === start || !WORD_CHAR.test(text[i - 1]);
  const first = text.indexOf(term.text, start);
  if (first !== -1) {
    // Prefer a standalone word over a prefix, then an interior substring.
    // Only a single-term query can match the entire field.
    let exact = first;
    let score = -Infinity;
    for (let i = first; i !== -1; i = text.indexOf(term.text, i + 1)) {
      const prefix = wordStart(i);
      const whole =
        prefix && (i + size === text.length || !WORD_CHAR.test(text[i + size]));
      const value =
        26 +
        (single && size === text.length - start ? 40 : 0) +
        (i === start ? 8 : 0) +
        (prefix ? 12 : 0) +
        (whole ? 5 : 0) -
        Math.log2(1 + i - start);
      if (value > score) {
        score = value;
        exact = i;
      }
      if (whole || i === start) break;
    }
    const positions = Array.from({ length: size }, (_, i) => exact + i);
    return { positions, score };
  }
  if (term.literal || term.chars.length === 1) return;

  // CamelCase components work as initials (gh → GitHub), but "hub" in
  // "GitHub" should not get the standalone word bonus of "Developer Hub".
  return align(text, start, term, (i) => {
    const j = offsets?.[i] ?? i;
    return wordStart(i) || (/[A-Z]/.test(raw[j]) && /[a-z]/.test(raw[j - 1]));
  });
}

/** @typedef {{ end: number, score: number, prev?: Cell }} Cell */

/**
 * @param {string} text @param {number} start @param {Term} term
 * @param {(i: number) => boolean} wordStart
 */
function align(text, start, term, wordStart) {
  // Quickly reject missing subsequences before allocating any alignment rows.
  let cursor = start;
  for (const char of term.chars) {
    const i = text.indexOf(char, cursor);
    if (i === -1) return;
    cursor = i + char.length;
  }

  // Sparse, fzy-style dynamic programming. Each cell is the best alignment
  // ending at this occurrence. Compare a consecutive match with the best
  // earlier cell, charging one point per skipped character and a gap opening
  // penalty unless the new run starts a word or CamelCase component.
  /** @type {Cell[]} */
  let previous = [];
  let budget = MAX_ALIGNMENT_CELLS;
  for (const char of term.chars) {
    /** @type {Cell[]} */
    const row = [];
    let next = 0;
    for (
      let i = text.indexOf(char, previous[0]?.end ?? start);
      i !== -1;
      i = text.indexOf(char, i + char.length)
    ) {
      if (--budget < 0) return;
      const boundary = wordStart(i);
      const end = i + char.length;
      if (!previous.length) {
        row.push({
          end,
          score: (boundary ? WORD_START : 0) + (i === start ? 2 : 0),
        });
        continue;
      }
      // Only consider valid transitions. Rejecting a loose match after
      // alignment could hide a tighter one ending at the same character.
      while (next < previous.length && previous[next].end <= i) next++;
      const limit = boundary ? MAX_WORD_GAP : MAX_INNER_GAP;
      let score = -Infinity;
      let prev;
      for (let k = next - 1; k >= 0; k--) {
        const cell = previous[k];
        const gap = i - cell.end;
        if (gap > limit) break;
        const bonus = gap === 0 ? CONSECUTIVE : boundary ? WORD_START : -1;
        const value = cell.score + bonus - gap;
        // On ties keep the earliest highlight, e.g. the first r in Terrace.
        if (value >= score) {
          score = value;
          prev = cell;
        }
      }
      if (prev) row.push({ end, score, prev });
    }
    if (!row.length) return;
    previous = row;
  }

  const best = previous.reduce((a, b) => (a.score >= b.score ? a : b));
  // Every term must qualify independently. A strong term cannot rescue a
  // second one whose matches are scattered across unrelated words.
  if (best.score <= 0) return;
  const positions = new Array(term.text.length);
  let offset = positions.length;
  let cell = best;
  for (let i = term.chars.length - 1; i >= 0; i--) {
    positions[--offset] = cell.end - 1;
    if (term.chars[i].length === 2) positions[--offset] = cell.end - 2;
    if (cell.prev) cell = cell.prev;
  }
  // Normalize to 30 points per term so long words don't dominate the query.
  return {
    positions,
    score: (30 * best.score) / (CONSECUTIVE * term.chars.length),
  };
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
  const single = terms.length === 1;
  for (const term of terms) {
    const a = match(title, term, single);
    const b = match(url, term, single);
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
    titleMatches: highlights(title, titlePositions, single),
    urlMatches: highlights(url, urlPositions, single),
  };
}

/** @param {string | undefined} title @param {string} url @param {Term[]} terms */
export function matchPage(title, url, terms) {
  return matchFields(
    prepare(title === url ? "" : title),
    prepare(url, true),
    terms,
  );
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
      entry.title ??= prepare(tab.title === tab.url ? "" : tab.title);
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
