import test from "node:test";
import assert from "node:assert/strict";
import { Picker } from "../../src/core/navigation.js";
import { HistorySearch } from "../../src/core/history.js";
import { setImmediate as flush } from "node:timers/promises";

const tabs = Array.from({ length: 30 }, (_, i) => ({
  id: i + 1,
  title: "Tab " + (i + 1),
  windowId: 1,
  pinned: i < 3,
}));

test("empty results never select a placeholder or keep a stale tab", () => {
  const picker = new Picker();
  picker.refresh(tabs, 1);
  picker.search("missing");
  picker.move(1);
  picker.move(-1);
  assert.equal(picker.selected, undefined);
  picker.refresh([...tabs, { id: 51, title: "missing" }], 1);
  assert.equal(picker.selected.tab.id, 51);
});

test("one-step movement wraps and page movement stops at the edges", () => {
  const picker = new Picker();
  picker.refresh(tabs, 1);
  picker.move(-1);
  assert.equal(picker.selected.tab.id, 30);
  picker.move(1);
  assert.equal(picker.selected.tab.id, 1);
  picker.move(8);
  assert.equal(picker.selected.tab.id, 9);
  picker.move(50);
  assert.equal(picker.selected.tab.id, 30);
  picker.move(-50);
  assert.equal(picker.selected.tab.id, 1);
});

test("opening selects the previous tab and follows it through pin and unpin", () => {
  const picker = new Picker();
  const previous = { ...tabs[3], lastAccessed: 20 };
  const pinned = { ...tabs[0], lastAccessed: 10 };
  picker.refresh([previous, pinned], 1);
  assert.equal(picker.position, 1);
  assert.equal(picker.selected.tab.id, previous.id);
  picker.refresh([{ ...previous, pinned: true }, pinned], 1);
  assert.equal(picker.position, 0);
  assert.equal(picker.selected.tab.id, previous.id);
  picker.refresh([previous, pinned], 1);
  assert.equal(picker.position, 1);
  assert.equal(picker.selected.tab.id, previous.id);
});

test("live filters track IDs through reorders, pin changes and closing the last result", () => {
  const picker = new Picker();
  picker.refresh(tabs, 1);
  picker.search("tab", "@pinned");
  picker.move(1);
  picker.refresh([tabs[2], tabs[0], tabs[1]], 1);
  assert.equal(picker.selected.tab.id, 2);
  assert.equal(picker.position, 2);
  picker.refresh([tabs[2], tabs[0], { ...tabs[1], pinned: false }], 1);
  assert.equal(picker.selected.tab.id, 1);
  picker.move(-1);
  picker.refresh([tabs[0]], 1);
  assert.equal(picker.selected.tab.id, 1);
  picker.refresh([], 1);
  assert.equal(picker.selected, undefined);
  picker.search("");
  assert.equal(picker.scope, "@pinned");
});

test("a selected link follows its exact tab when it opens in another window", () => {
  const picker = new Picker();
  const article = { id: 1, title: "example.org tips", windowId: 1 };
  const exact = { id: 2, url: "https://example.org/", windowId: 2 };
  picker.refresh([article], 1);
  picker.search("example.org");
  picker.move(1);
  assert.equal(picker.selected.url, exact.url);
  picker.refresh([article, exact], 1);
  assert.equal(picker.selected.tab, exact);
  assert.equal(picker.results.length, 2);
});

const video = {
  url: "https://www.youtube.com/watch?v=abc",
  title: "Orchid Terrace - YouTube",
  lastVisitTime: 100,
};

test("site completion survives late history until a history row is chosen", () => {
  const picker = new Picker();
  const page = { kind: "history", ...video };
  picker.search("you");
  assert.equal(picker.completion.host, "youtube.com");
  picker.setHistory([page]);
  assert.equal(picker.completion.host, "youtube.com");
  picker.move(1);
  assert.equal(picker.completion, page);
  picker.setHistory([{ ...page, url: page.url + "2" }]);
  assert.equal(picker.completion.host, "youtube.com");
  picker.search("you", "@here");
  assert.equal(picker.completion, undefined);
  picker.search("you", "");
  assert.equal(picker.completion.host, "youtube.com");
  picker.search("orchid");
  assert.equal(picker.completion, undefined);
  picker.setHistory([page]);
  assert.equal(picker.completion, page);
});

test("history arrives below all matching tabs without moving the selection", () => {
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
  assert.equal(picker.wantsHistory, true);
  picker.move(1);
  picker.setHistory([{ ...history, url: tabs[0].url }, history]);
  assert.equal(picker.selected.tab.id, 2);
  assert.deepEqual(
    picker.primary.map((row) => row.tab),
    tabs,
  );
  assert.equal(picker.historyCount, 1);
  assert.deepEqual(picker.results, [...picker.primary, history]);
  picker.move(1);
  assert.equal(picker.selected, history);
  assert.equal(picker.completion, history);
  picker.move(1);
  assert.equal(picker.selected.tab.id, 1);
  assert.equal(picker.completion.host, "youtube.com");
  picker.move(-1);
  assert.equal(picker.selected, history);
  picker.move(-1);
  assert.equal(picker.selected.tab.id, 2);
  picker.refresh([tabs[0]], 1);
  assert.equal(picker.selected.tab.id, 1);
  picker.setHistory([]);
  assert.equal(picker.historyCount, 0);
  assert.equal(picker.results.length, 1);
});

test("live tab changes recheck open URLs and keep the selected history page", () => {
  const picker = new Picker();
  const items = Array.from({ length: 5 }, (_, i) => ({
    kind: "history",
    ...video,
    url: video.url + i,
  }));
  const tab = { id: 1, title: "YouTube", url: items[0].url };
  picker.refresh([tab], 1);
  picker.search("youtube");
  picker.setHistory(items);
  assert.deepEqual(picker.results.slice(1), items.slice(1));
  picker.move(1);
  picker.refresh([], 1);
  assert.deepEqual(picker.results, items);
  assert.equal(picker.selected, items[1]);
  picker.refresh([tab, { ...tab, id: 2, url: items[2].url }], 1);
  assert.deepEqual(picker.results.slice(2), [items[1], items[3], items[4]]);
  assert.equal(picker.selected, items[1]);
  picker.search("tube");
  assert.equal(picker.historyCount, 0);
  assert.equal(picker.selected.tab.id, 1);
});

test("direct links suppress history even when they match open tabs", () => {
  const picker = new Picker();
  const history = { kind: "history", ...video };
  picker.refresh([{ id: 1, title: "YouTube", url: video.url }], 1);
  picker.search(video.url);
  assert.equal(picker.wantsHistory, false);
  picker.setHistory([history]);
  assert.equal(picker.results.length, 1);
  assert.equal(picker.selected.tab.id, 1);
  picker.search("https://example.org/watch");
  assert.equal(picker.wantsHistory, false);
  picker.setHistory([history]);
  assert.equal(picker.historyCount, 0);
  assert.equal(picker.selected.kind, "link");
});

test("all matching closed pages are reachable below open tabs and in @history", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const picker = new Picker();
  const items = Array.from({ length: 501 }, (_, i) => ({
    ...video,
    url: video.url + String(i).padStart(3, "0"),
    lastVisitTime: 501 - i,
  }));
  const history = new HistorySearch({
    async search({ maxResults = 100 }) {
      return items.slice(0, maxResults);
    },
  });
  async function search(query) {
    picker.search(query);
    history.request(
      picker.historyText,
      "",
      (rows) => picker.setHistory(rows),
      assert.fail,
    );
    t.mock.timers.tick(100);
    await flush();
  }
  picker.refresh([{ id: 1, title: "YouTube", url: items[0].url }], 1);
  await search("youtube");
  assert.equal(picker.selected.tab.id, 1);
  assert.equal(picker.historyCount, 500);
  const closed = picker.results.slice(1);
  assert.deepEqual(
    closed.map((row) => row.url),
    items.slice(1).map((item) => item.url),
  );
  picker.move(-1);
  assert.equal(picker.selected.url, items.at(-1).url);
  picker.move(1);
  assert.equal(picker.selected.tab.id, 1);
  await search("  @History  youtube");
  assert.equal(picker.historyText, "youtube");
  assert.equal(picker.wantsHistory, true);
  assert.deepEqual(picker.results, closed);
  picker.move(1);
  picker.refresh([], 1);
  assert.equal(picker.selected.url, items[2].url);
  picker.search("youtube", "@here");
  assert.equal(picker.wantsHistory, false);
  picker.setHistory(closed);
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
