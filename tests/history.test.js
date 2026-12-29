import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate as flush } from "node:timers/promises";
import { HistorySearch, historyQuery } from "../src/history.js";
import { Picker } from "../src/navigation.js";
import { shortcut } from "../src/keyboard.js";

const video = {
  url: "https://www.youtube.com/watch?v=abc",
  title: "Orchid Terrace - YouTube",
  lastVisitTime: 100,
};

test("only a real, unfiltered query looks up history", () => {
  for (const term of [
    "",
    " ",
    "y",
    "🦊",
    '""',
    "@here",
    "you @PINNED",
    "@audio you",
    "x".repeat(513),
  ])
    assert.equal(historyQuery(term, ""), undefined);
  assert.equal(historyQuery("orchid", "@here"), undefined);
  assert.equal(
    historyQuery('"orchid terrace" yt', "").text,
    "orchid terrace yt",
  );
});

test("search includes older visits and fuzzy recent titles, dedupes URLs and skips unsafe links", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const calls = [];
  const older = { ...video, url: "https://example.org/clip", lastVisitTime: 5 };
  const recent = [
    video,
    { ...video, url: "javascript:alert(1)" },
    { ...video, url: "about:config" },
    { ...video, url: "https://user:pass@example.org/" },
    { title: "Orchid" },
  ];
  const history = new HistorySearch({
    async search(options) {
      calls.push(options);
      return options.text === "orchid"
        ? [older, video]
        : options.text
          ? []
          : recent;
    },
  });
  const updates = [];
  function search(text) {
    history.request(text, "", (rows) => updates.push(rows), assert.fail);
  }
  search("or");
  search("orchid");
  assert.equal(history.pending, true);
  t.mock.timers.tick(100);
  await flush();
  assert.equal(history.pending, false);
  assert.deepEqual(calls, [
    { text: "", startTime: 0, maxResults: 250 },
    { text: "orchid", startTime: 0, maxResults: 100 },
  ]);
  assert.deepEqual(
    updates[0].map((row) => row.url),
    [video.url, older.url],
  );
  assert.deepEqual(updates[0][0].titleMatches, [0, 1, 2, 3, 4, 5]);
  search("orch trc");
  t.mock.timers.tick(100);
  await flush();
  assert.equal(calls.length, 3);
  assert.deepEqual(
    updates[1].map((row) => row.url),
    [video.url],
  );
  assert.deepEqual(updates[1][0].titleMatches, [0, 1, 2, 3, 7, 9, 12]);
  search('"orch trc"');
  t.mock.timers.tick(100);
  await flush();
  assert.deepEqual(updates[2], []);
});

test("ignore late replies after a new query, entering a filter or dismissing the picker", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const pending = new Map();
  const history = new HistorySearch({
    async search({ text }) {
      return text ? new Promise((resolve) => pending.set(text, resolve)) : [];
    },
  });
  const updates = [];
  function start(text, scope = "") {
    history.request(text, scope, (rows) => updates.push(rows), assert.fail);
    t.mock.timers.tick(100);
  }
  start("orch");
  start("terrace");
  pending.get("terrace")([video]);
  await flush();
  pending.get("orch")([video]);
  await flush();
  assert.equal(updates.length, 1);
  start("or");
  start("or", "@pinned");
  pending.get("or")([video]);
  await flush();
  start("youtube");
  history.cancel();
  pending.get("youtube")([video]);
  await flush();
  assert.equal(updates.length, 1);
  assert.equal(history.pending, false);
});

test("read failures do not poison the next history search", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let failures = 0;
  const history = new HistorySearch({
    async search() {
      if (!failures) throw Error("Denied");
      return [video];
    },
  });
  history.request("orchid", "", assert.fail, () => failures++);
  t.mock.timers.tick(100);
  await flush();
  assert.equal(failures, 1);
  assert.equal(history.pending, false);
  let result;
  history.request("orchid", "", (rows) => (result = rows), assert.fail);
  t.mock.timers.tick(100);
  await flush();
  assert.equal(result[0].url, video.url);
});

test("open tabs and direct links suppress automatic history, including late replies", () => {
  const picker = new Picker();
  const tabs = [
    { id: 1, title: "YouTube", url: "https://www.youtube.com/" },
    { id: 2, title: "YouTube music", url: "https://music.youtube.com/" },
  ];
  const history = {
    kind: "history",
    ...video,
    titleMatches: [],
    urlMatches: [],
  };
  picker.refresh(tabs, 1);
  picker.search("youtube");
  assert.equal(picker.wantsHistory, false);
  picker.move(1);
  picker.setHistory([history]);
  assert.equal(picker.selected.tab.id, 2);
  assert.equal(picker.results.length, 2);
  picker.move(1);
  assert.equal(picker.selected.tab.id, 1);
  picker.refresh([], 1);
  assert.equal(picker.wantsHistory, true);
  assert.equal(picker.selected.url, video.url);
  picker.refresh(tabs, 1);
  assert.ok(picker.results.every((row) => row.tab));
  picker.search("https://example.org/watch");
  assert.equal(picker.wantsHistory, false);
  picker.setHistory([history]);
  assert.equal(picker.results.length, 1);
  assert.equal(picker.selected.kind, "link");
});

test("show three closed pages automatically, or search more with @history even when a tab matches", () => {
  const picker = new Picker();
  const items = Array.from({ length: 30 }, (_, i) => ({
    kind: "history",
    ...video,
    url: video.url + i,
    titleMatches: [],
    urlMatches: [],
  }));
  picker.refresh([{ id: 1, title: "New title", url: items[0].url }], 1);
  picker.search("orchid");
  picker.setHistory(items);
  assert.deepEqual(picker.results, items.slice(1, 4));
  picker.refresh([{ id: 1, title: "YouTube", url: items[0].url }], 1);
  picker.search("  @History  youtube");
  assert.equal(picker.historyText, "youtube");
  assert.equal(picker.wantsHistory, true);
  picker.setHistory(items);
  assert.deepEqual(picker.results, items.slice(1, 13));
  picker.move(1);
  picker.refresh([], 1);
  assert.equal(picker.selected.url, items[2].url);
  picker.search("youtube", "@here");
  assert.equal(picker.wantsHistory, false);
  picker.setHistory(items);
  assert.equal(picker.results.length, 0);
  picker.search('"@history"', "");
  assert.equal(picker.historyOnly, false);
});

test("direct links win over fuzzy results, but bare dotted tab queries keep working", () => {
  const picker = new Picker();
  const path = "https://example.org/path";
  picker.refresh(
    [
      { id: 1, title: "example.org tips", url: path + "-other" },
      { id: 2, title: "Orchid", url: video.url },
    ],
    1,
  );
  picker.search("example.org");
  assert.equal(picker.selected.tab.id, 1);
  assert.equal(picker.results[1].url, "https://example.org/");
  picker.search("example.org", "", true);
  assert.equal(picker.selected.url, "https://example.org/");
  picker.search("example.org/path");
  assert.equal(picker.selected.url, path);
  picker.search(video.url);
  assert.equal(picker.selected.tab.id, 2);
  assert.equal(picker.results.length, 1);
  picker.search(path + "?id=" + "x".repeat(1500));
  assert.equal(picker.selected.url, picker.query);
  picker.search(path, "@pinned");
  assert.equal(picker.selected, undefined);
});

test("URL completion leaves selection, cursor editing, site mode, IME and Tab alone", () => {
  const input = { value: "you", selectionStart: 3, selectionEnd: 3 };
  const right = { key: "ArrowRight" };
  assert.equal(shortcut(right, input), "complete");
  assert.equal(shortcut(right, input, true), undefined);
  for (const modifier of [
    "ctrlKey",
    "shiftKey",
    "altKey",
    "metaKey",
    "isComposing",
  ])
    assert.equal(shortcut({ ...right, [modifier]: true }, input), undefined);
  assert.equal(shortcut(right, { ...input, selectionStart: 0 }), undefined);
  assert.equal(
    shortcut(right, { ...input, selectionStart: 1, selectionEnd: 1 }),
    undefined,
  );
  assert.equal(shortcut({ key: "Tab" }, input), "forward");
  assert.equal(shortcut({ key: "Tab", shiftKey: true }, input), "back");
  assert.equal(shortcut({ key: ",", ctrlKey: true }, input), "history");
});

test("deleting history drops cached visits and disconnect removes the listener", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let removed;
  let cacheReads = 0;
  let cleared = false;
  const history = new HistorySearch(
    {
      onVisitRemoved: {
        addListener: (fn) => (removed = fn),
        removeListener: (fn) => {
          assert.equal(fn, removed);
          removed = undefined;
        },
      },
      async search({ text }) {
        if (text) return [];
        cacheReads++;
        return cleared ? [] : [video];
      },
    },
    () => (cleared = true),
  );
  let rows;
  async function run() {
    history.request("orch", "", (results) => (rows = results), assert.fail);
    t.mock.timers.tick(100);
    await flush();
  }
  await run();
  assert.equal(rows[0].url, video.url);
  removed();
  await run();
  assert.equal(cacheReads, 2);
  assert.deepEqual(rows, []);
  history.dispose();
  assert.equal(removed, undefined);
});
