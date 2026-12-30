import test from "node:test";
import assert from "node:assert/strict";
import { Picker } from "../src/navigation.js";
import { shortcut } from "../src/keyboard.js";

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

test("shortcuts preserve IME composition, normal Cut and URL queries", () => {
  const input = { value: "abc", selectionStart: 0, selectionEnd: 2 };
  const ctrlX = { ctrlKey: true, key: "x" };
  assert.equal(shortcut(ctrlX, input), undefined);
  assert.equal(shortcut({ key: "Enter", isComposing: true }, input), undefined);
  assert.equal(shortcut({ key: "?", shiftKey: true }, input), undefined);
  assert.equal(shortcut({ key: "Tab", shiftKey: true }, input), "back");
  assert.equal(shortcut({ key: "n", ctrlKey: true }, input), "next");
  assert.equal(shortcut({ key: "p", ctrlKey: true }, input), "previous");
  input.selectionStart = input.selectionEnd;
  assert.equal(shortcut(ctrlX, input), "close");
  assert.equal(shortcut({ ...ctrlX, metaKey: true }, input), undefined);
});

test("site mode keeps literal questions and only exits on an empty Backspace", () => {
  const input = { value: "" };
  const backspace = { key: "Backspace" };
  assert.equal(shortcut({ key: "Tab" }, input), "forward");
  assert.equal(shortcut({ key: "Tab", isComposing: true }, input), undefined);
  assert.equal(shortcut(backspace, input), undefined);
  assert.equal(shortcut(backspace, input, true), "leave-site");
  assert.equal(shortcut({ key: "?" }, input, true), undefined);
  input.value = "q";
  assert.equal(shortcut(backspace, input, true), undefined);
});
