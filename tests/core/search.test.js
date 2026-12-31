import assert from "node:assert/strict";
import test from "node:test";
import { createIndex } from "../../src/core/search.js";

function ids(results) {
  return results.map(({ tab }) => tab.id);
}

test("empty queries use MRU and leave the current tab last within its group", () => {
  const tabs = Object.freeze([
    { id: 1, windowId: 1, active: true, lastAccessed: 40 },
    { id: 2, windowId: 2, active: true, lastAccessed: 30 },
    { id: 3, windowId: 1, lastAccessed: 10 },
    { id: 4, windowId: 1, lastAccessed: 20 },
  ]);
  const { search } = createIndex(tabs, 1);
  assert.deepEqual(ids(search("  ")), [2, 4, 3, 1]);
  assert.deepEqual(ids(search("@here")), [4, 3, 1]);
  assert.equal(search("")[0].tab, tabs[1]);
});

test("pinned tabs come first across windows, filters and fuzzy matches", () => {
  const { search } = createIndex(
    [
      { id: 1, windowId: 1, title: "Git", lastAccessed: 30 },
      {
        id: 2,
        windowId: 2,
        title: "Great Ideas Today",
        pinned: true,
        lastAccessed: 20,
      },
      { id: 3, windowId: 1, title: "GitHub", pinned: true, lastAccessed: 10 },
      {
        id: 4,
        windowId: 1,
        title: "Mail",
        pinned: true,
        active: true,
        lastAccessed: 40,
      },
    ],
    1,
  );
  assert.deepEqual(ids(search("")), [2, 3, 4, 1]);
  assert.deepEqual(ids(search("@here")), [3, 4, 1]);
  assert.deepEqual(ids(search("git")), [3, 2, 1]);
});

test("rank by whole fields, prefixes, word starts and subsequences, then MRU", () => {
  const { search } = createIndex(
    [
      { id: 1, title: "Great Ideas Today" },
      { id: 2, title: "legit" },
      { id: 3, title: "More Git" },
      { id: 4, title: "GitHub", lastAccessed: 1 },
      { id: 5, title: "GitHub", lastAccessed: 2 },
      { id: 6, title: "Git" },
    ],
    1,
  );
  assert.deepEqual(ids(search("GiT")), [6, 5, 4, 3, 2, 1]);
  assert.deepEqual(search("git").at(-1).titleMatches, [0, 6, 12]);
  assert.deepEqual(ids(search("tg")), []);
});

test("initials in CamelCase rank ahead of incidental fragments", () => {
  const { search } = createIndex(
    [
      { id: 1, title: "Morning highlights" },
      { id: 2, title: "GitHub" },
    ],
    1,
  );
  assert.deepEqual(ids(search("gh")), [2, 1]);
  assert.deepEqual(search("gh")[0].titleMatches, [0, 3]);
});

test("terms can span fields and return deduplicated raw offsets", () => {
  const tab = {
    title: "Pull Requests",
    url: "https://www.github.com/org/repo",
  };
  const { search } = createIndex([tab], 1);
  assert.deepEqual(search("req gh pr req"), [
    {
      tab,
      duplicate: false,
      titleMatches: [0, 5, 6, 7],
      urlMatches: [12, 15],
    },
  ]);
  assert.deepEqual(search("req missing"), []);
});

test("skip common URL prefixes unless the query explicitly includes one", () => {
  const { search } = createIndex([{ url: "https://www.test.com" }], 1);
  assert.deepEqual(search("h"), []);
  assert.deepEqual(search("w"), []);
  assert.deepEqual(search("https://")[0].urlMatches, [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(search("www.")[0].urlMatches, [8, 9, 10, 11]);
});

test("quoted phrases are contiguous, unknown or quoted filter tokens are text", () => {
  const { search } = createIndex(
    [
      { id: 1, title: "Guide to CSS Grid @work" },
      { id: 2, title: "CSS display grid @pinned" },
    ],
    1,
  );
  assert.deepEqual(ids(search("CSS grid")), [2, 1]);
  assert.deepEqual(ids(search('"css grid" @work')), [1]);
  assert.deepEqual(ids(search('"@pinned"')), [2]);
  assert.deepEqual(ids(search("@pinned")), []);
});

test("combine an independent scope with case-insensitive filter tokens", () => {
  const { search } = createIndex(
    [
      { id: 1, windowId: 1, pinned: true, audible: true, title: "Radio" },
      { id: 2, windowId: 1, discarded: true, mutedInfo: { muted: true } },
      { id: 3, windowId: 2, audible: true, title: "Radio" },
    ],
    1,
  );
  assert.deepEqual(ids(search("@AUDIO radio", "@here")), [1]);
  assert.deepEqual(ids(search("@pinned @audio")), [1]);
  assert.deepEqual(ids(search("@sleeping", "@muted")), [2]);
  assert.deepEqual(ids(search("@muted @audio")), []);
  assert.deepEqual(ids(search("radio")), [1, 3]);
});

test("duplicates require an identical nonempty URL across the whole snapshot", () => {
  const { search } = createIndex(
    [
      { id: 1, url: "https://test/1", windowId: 1 },
      { id: 2, url: "https://test/1#part", windowId: 1 },
      { id: 3, url: "https://test/1", windowId: 2 },
      { id: 4, title: null },
      { id: 5 },
      { id: 6, url: "" },
      { id: 7, url: "" },
    ],
    1,
  );
  assert.deepEqual(ids(search("@dupes")), [1, 3]);
  assert.deepEqual(ids(search("@dupes", "@here")), [1]);
  assert.equal(search("test")[0].duplicate, true);
});

test("highlight UTF-16 offsets for combining marks, precomposed accents and emoji", () => {
  const { search } = createIndex([{ title: "Cafe\u0301 🦊Résumé" }], 1);
  assert.deepEqual(search("CAFE")[0].titleMatches, [0, 1, 2, 3, 4]);
  assert.deepEqual(search("🦊sum")[0].titleMatches, [6, 7, 10, 11, 12]);
  assert.deepEqual(search("resume")[0].titleMatches, [8, 9, 10, 11, 12, 13]);
  assert.deepEqual(search("🦉"), []);
});

test("case-insensitive matching handles final sigma in either the query or title", () => {
  const { search } = createIndex([{ title: "Αστέρι" }, { title: "ΟΣ" }], 1);
  assert.deepEqual(search("ΑΣ")[0].titleMatches, [0, 1]);
  assert.deepEqual(search("οσ")[0].titleMatches, [0, 1]);
});

test("folded syllables and repeated emoji map to unique UTF-16 highlights", () => {
  const { search } = createIndex([{ title: "한글 🦊 Search" }], 1);
  assert.deepEqual(search("글 🦊s 🦊")[0].titleMatches, [1, 3, 4, 6]);
});

test("prefer a tighter match after a long gap", () => {
  const { search } = createIndex([{ title: "a very long abc" }], 1);
  assert.deepEqual(search("ac")[0].titleMatches, [12, 14]);
});

test("look past the first subsequence for a better alignment", () => {
  const { search } = createIndex([{ title: "going home to GitHub" }], 1);
  assert.deepEqual(search("gh")[0].titleMatches, [14, 17]);
  const { search: exact } = createIndex([{ title: "legit GitHub" }], 1);
  assert.deepEqual(exact("git")[0].titleMatches, [6, 7, 8]);
  const { search: compact } = createIndex([{ title: "for Firefox" }], 1);
  assert.deepEqual(compact("frfx")[0].titleMatches, [4, 6, 8, 10]);
});

test("keep compact fragments and initials, reject scattered letters for each term", () => {
  const { search } = createIndex(
    [
      { id: 1, title: "Neovim" },
      { id: 2, title: "Firefox Developer Dashboard" },
      { id: 3, title: "Firefox — indesign craft - Google Search" },
      { id: 4, title: "Keyboard tab switcher for Firefox" },
      { id: 5, title: "Firefox", url: "https://example.org/dashboard" },
      { id: 6, title: "Firefox designcraft-0.23.3-macos-aarch64.dmg" },
      { id: 7, title: "Downloads Search for Firefox" },
    ],
    1,
  );
  assert.deepEqual(search("nvim")[0].titleMatches, [0, 3, 4, 5]);
  assert.deepEqual(search("fdd")[0].titleMatches, [0, 8, 18]);
  assert.deepEqual(ids(search("firefox dash")), [2, 5]);
  assert.deepEqual(ids(search("frfx dash")), [2, 5]);
});

test("query parameters need an explicit search, even when the URL doubles as a title", () => {
  const url = "https://example.org/dashboard?client=firefox-b-d";
  const { search } = createIndex(
    [
      { id: 1, title: "Dashboard", url },
      { id: 2, title: url, url },
    ],
    1,
  );
  assert.deepEqual(search("firefox dash"), []);
  assert.deepEqual(ids(search('"firefox" dash')), [1, 2]);
  assert.deepEqual(ids(search("client=firefox")), [1, 2]);
  assert.deepEqual(ids(search("example dash")), [1, 2]);
});

test("keep URL fragment highlights at the original offsets after query parameters", () => {
  const url = "https://example.org/?client=firefox#dashboard";
  const { search } = createIndex([{ url }], 1);
  const start = url.indexOf("dash");
  assert.deepEqual(search("dash")[0].urlMatches, [
    start,
    start + 1,
    start + 2,
    start + 3,
  ]);
  assert.deepEqual(search("firefox"), []);
});
