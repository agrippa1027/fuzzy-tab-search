import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate as flush } from "node:timers/promises";
import { HistorySearch, historyQuery } from "../../src/core/history.js";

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
    '"   "',
    '"  a  "',
    '"   " 🦊',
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
    { text: "orchid", startTime: 0, maxResults: 0x7fffffff },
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

test("rank history by relevance, keeping the newest matching visit for each URL", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const exact = {
    ...video,
    title: "Orchid",
    url: "https://example.org/exact",
    lastVisitTime: 10,
  };
  const recent = { ...video, title: "The orchid guide", lastVisitTime: 300 };
  const fuzzy = {
    ...video,
    title: "Orchard ideas",
    url: "https://example.org/fuzzy",
    lastVisitTime: 400,
  };
  const tie = {
    ...exact,
    url: "https://example.org/another",
    lastVisitTime: 20,
  };
  const history = new HistorySearch({
    async search({ text }) {
      return text ? [exact, video, tie] : [recent, fuzzy];
    },
  });
  let rows;
  history.request("orchid", "", (matches) => (rows = matches), assert.fail);
  t.mock.timers.tick(100);
  await flush();
  assert.deepEqual(
    rows.map((row) => row.title),
    [tie.title, exact.title, recent.title, fuzzy.title],
  );
  assert.deepEqual(
    rows.map((row) => row.lastVisitTime),
    [20, 10, 300, 400],
  );
});

test("older Firefox pages are reachable without matching unrelated recent searches", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const hub = {
    title: "Developer Hub :: Add-ons for Firefox",
    url: "https://addons.mozilla.org/en-US/developers/",
    lastVisitTime: 1,
  };
  const recent = [
    {
      title: "indesign open source alternative - Google Search",
      url: "https://www.google.com/search?client=firefox-b-d&q=indesign",
      lastVisitTime: 3,
    },
    {
      title: "Keyboard tab switcher for Firefox",
      url: "https://github.com/example/fuzzy-tab-search",
      lastVisitTime: 2,
    },
    {
      title: "Firefox – GitHub",
      url: "https://github.com/example/firefox",
      lastVisitTime: 4,
    },
  ];
  const history = new HistorySearch({
    async search({ text }) {
      if (!text) return recent;
      return text === "firefox hub" ? [hub] : [];
    },
  });
  async function search(query) {
    let rows;
    history.request(query, "", (matches) => (rows = matches), assert.fail);
    t.mock.timers.tick(100);
    await flush();
    return rows.map((row) => row.url);
  }
  assert.deepEqual(await search("firefox dash"), []);
  // "hub" is a whole word in the older title and a substring in both newer hits.
  assert.deepEqual(await search("firefox hub"), [
    hub.url,
    recent[2].url,
    recent[1].url,
  ]);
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

test("a failed recent lookup after cancellation is retried on the next query", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let reads = 0;
  const history = new HistorySearch({
    async search({ text }) {
      if (text) return [];
      if (++reads === 1) throw Error("Unavailable");
      return [video];
    },
  });
  history.request("or", "", assert.fail, assert.fail);
  t.mock.timers.tick(100);
  history.cancel();
  await flush();
  let rows;
  history.request(
    "orch",
    "",
    (matches) => (rows = matches),
    () => {},
  );
  t.mock.timers.tick(100);
  await flush();
  assert.equal(reads, 2);
  assert.equal(rows[0].url, video.url);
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
