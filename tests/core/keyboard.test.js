import test from "node:test";
import assert from "node:assert/strict";
import {
  defaults,
  keyMap,
  keyName,
  readShortcuts,
  shortcut,
} from "../../src/core/keyboard.js";

const input = { value: "docs", selectionStart: 4, selectionEnd: 4 };
const empty = { value: "", selectionStart: 0, selectionEnd: 0 };

test("each default shortcut can be recorded and used for its action", () => {
  const events = [
    ...["p", "n", ",", "s", "m", "y", "x", "u", "/"].map((key) => ({
      ctrlKey: true,
      key,
    })),
    ...["PageUp", "PageDown", "Enter", "Tab", "ArrowLeft", "ArrowRight"].map(
      (key) => ({ key }),
    ),
  ];
  const recorded = Object.fromEntries(
    events.map((event) => [shortcut(event, empty), keyName(event)]),
  );
  assert.deepEqual(recorded, defaults);
});

test("remapping replaces old shortcuts and permits swaps and exact modifiers", () => {
  const keys = readShortcuts({
    next: "Ctrl J",
    previous: "Ctrl K",
    help: "Meta /",
    complete: "Enter",
    activate: "Tab",
    close: "Alt Shift X",
  });
  const bindings = keyMap(keys);
  const press = (key, modifiers = {}) =>
    shortcut({ key, ...modifiers }, input, false, bindings);
  assert.equal(press("j", { ctrlKey: true }), "next");
  assert.equal(press("K", { ctrlKey: true }), "previous");
  assert.equal(press("j"), undefined);
  assert.equal(press("j", { ctrlKey: true, shiftKey: true }), undefined);
  for (const key of ["n", "p", "x", "/"])
    assert.equal(press(key, { ctrlKey: true }), undefined);
  assert.equal(press("/", { metaKey: true }), "help");
  assert.equal(press("X", { altKey: true, shiftKey: true }), "close");
  assert.equal(press("Enter"), "complete");
  assert.equal(press("Tab"), "activate");
  assert.equal(press("ArrowUp"), "previous");
  assert.equal(press("ArrowDown"), "next");
  assert.equal(press("Escape"), "dismiss");
  assert.equal(press("s", { ctrlKey: true }), "pin");
});

test("saved swaps with the previous Tab and Right defaults keep unrelated bindings", () => {
  const custom = { next: "Ctrl J" };
  assert.deepEqual(readShortcuts(custom), { ...defaults, ...custom });
  const tabSwap = { ...custom, forward: "Enter", activate: "Tab" };
  assert.deepEqual(readShortcuts(tabSwap), {
    ...defaults,
    ...tabSwap,
    complete: "→",
  });
  const arrowSwap = { ...custom, complete: "Enter", activate: "→" };
  assert.deepEqual(readShortcuts(arrowSwap), {
    ...defaults,
    ...arrowSwap,
    forward: "Tab",
  });
});

test("recording leaves typing, composition, AltGr and fixed keys alone", () => {
  for (const key of [
    "a",
    "?",
    " ",
    "/",
    "Escape",
    "ArrowUp",
    "ArrowDown",
    "Backspace",
    "Control",
    "Shift",
  ])
    assert.equal(keyName({ key }), undefined);
  assert.equal(keyName({ key: "J", shiftKey: true }), undefined);
  assert.equal(
    keyName({ key: "n", ctrlKey: true, isComposing: true }),
    undefined,
  );
  assert.equal(
    keyName({
      key: "@",
      ctrlKey: true,
      altKey: true,
      getModifierState: (name) => name === "AltGraph",
    }),
    undefined,
  );
  assert.equal(keyName({ key: "∆", code: "KeyJ", altKey: true }), "Alt J");
  assert.equal(keyName({ key: "ArrowDown", ctrlKey: true }), "Ctrl ↓");
  assert.equal(keyName({ key: " ", altKey: true }), "Alt Space");
});

test("invalid, reserved or conflicting stored keys never shadow working defaults", () => {
  for (const next of [
    "x",
    "Shift A",
    "Ctrl P",
    "Escape",
    "Ctrl Control",
    42,
    {},
  ])
    assert.deepEqual(readShortcuts({ next }), defaults);
  assert.deepEqual(readShortcuts({ forward: "Tab" }), defaults);
  assert.deepEqual(readShortcuts({ complete: "→" }), defaults);
  assert.deepEqual(readShortcuts({ unknown: "Ctrl J" }), defaults);
  assert.deepEqual(readShortcuts(null), defaults);
});

test("custom controls keep native text selection and URL editing intact", () => {
  const keys = keyMap(readShortcuts({ copy: "Ctrl C", close: "Meta X" }));
  const selected = { ...input, selectionStart: 1 };
  for (const event of [
    { key: "c", ctrlKey: true },
    { key: "x", metaKey: true },
  ]) {
    assert.equal(shortcut(event, selected, false, keys), undefined);
    assert.ok(shortcut(event, input, false, keys));
  }
  const tab = { key: "Tab" };
  assert.equal(shortcut(tab, selected, false, keys), undefined);
  assert.equal(shortcut(tab, selected, true, keys), undefined);
  assert.equal(shortcut(tab, input, true, keys), "complete");
  assert.equal(shortcut(tab, input, false, keys), "complete");
});

test("remapped completion only runs at the end of editable searches", () => {
  const keys = keyMap(readShortcuts({ complete: "Ctrl L" }));
  const fill = { key: "l", ctrlKey: true };
  const middle = { ...input, selectionStart: 2, selectionEnd: 2 };
  for (const inSite of [false, true]) {
    assert.equal(shortcut(fill, middle, inSite, keys), undefined);
    assert.equal(
      shortcut(fill, { ...input, readOnly: true }, inSite, keys),
      undefined,
    );
    assert.equal(
      shortcut({ ...fill, isComposing: true }, input, inSite, keys),
      undefined,
    );
    assert.equal(shortcut(fill, input, inSite, keys), "complete");
    assert.equal(shortcut({ key: "Tab" }, input, inSite, keys), undefined);
  }
});

test("Shift Enter can be customized separately and never inherits a remapped close action", () => {
  const enter = { key: "Enter", shiftKey: true };
  assert.equal(shortcut(enter, input), "activate");
  const swapped = keyMap(readShortcuts({ activate: "Ctrl X", close: "Enter" }));
  assert.equal(shortcut(enter, input, false, swapped), undefined);
  const custom = keyMap(readShortcuts({ copy: "Shift Enter" }));
  assert.equal(shortcut(enter, input, false, custom), "copy");
});

test("shortcuts preserve IME composition, normal Cut and URL queries", () => {
  const input = { value: "abc", selectionStart: 0, selectionEnd: 2 };
  const ctrlX = { ctrlKey: true, key: "x" };
  assert.equal(shortcut(ctrlX, input), undefined);
  assert.equal(shortcut({ key: "Enter", isComposing: true }, input), undefined);
  assert.equal(shortcut({ key: "?", shiftKey: true }, input), undefined);
  assert.equal(shortcut({ key: "n", ctrlKey: true }, input), "next");
  assert.equal(shortcut({ key: "p", ctrlKey: true }, input), "previous");
  input.selectionStart = input.selectionEnd;
  assert.equal(shortcut(ctrlX, input), "close");
  assert.equal(shortcut({ ...ctrlX, metaKey: true }, input), undefined);
});

test("site mode keeps literal questions and only exits on an empty Backspace", () => {
  const input = { value: "" };
  const backspace = { key: "Backspace" };
  assert.equal(shortcut(backspace, input), undefined);
  assert.equal(shortcut(backspace, input, true), "leave-site");
  assert.equal(shortcut({ key: "?" }, input, true), undefined);
  input.value = "q";
  assert.equal(shortcut(backspace, input, true), undefined);
});

test("Tab only completes editable queries at the end and Shift Tab never cycles filters", () => {
  const tab = { key: "Tab" };
  for (const inSite of [false, true]) {
    assert.equal(shortcut(tab, input, inSite), "complete");
    assert.equal(
      shortcut(tab, { ...input, readOnly: true }, inSite),
      undefined,
    );
    assert.equal(
      shortcut(tab, { ...input, selectionStart: 0 }, inSite),
      undefined,
    );
    assert.equal(
      shortcut(tab, { ...input, selectionStart: 1, selectionEnd: 1 }, inSite),
      undefined,
    );
    assert.equal(
      shortcut({ ...tab, shiftKey: true }, empty, inSite),
      undefined,
    );
  }
  for (const modifier of [
    "ctrlKey",
    "shiftKey",
    "altKey",
    "metaKey",
    "isComposing",
  ])
    assert.equal(shortcut({ ...tab, [modifier]: true }, input), undefined);
  assert.equal(shortcut({ key: ",", ctrlKey: true }, input), "history");
});

test("horizontal arrows cycle filters only beyond the caret's editing range", () => {
  const start = { ...input, selectionStart: 0, selectionEnd: 0 };
  const left = { key: "ArrowLeft" };
  const right = { key: "ArrowRight" };
  assert.equal(shortcut(left, empty), "back");
  assert.equal(shortcut(right, empty), "forward");
  assert.equal(shortcut(left, start), "back");
  assert.equal(shortcut(right, input), "forward");
  assert.equal(shortcut(left, input), undefined);
  assert.equal(shortcut(right, start), undefined);
  for (const arrow of [left, right]) {
    assert.equal(shortcut(arrow, { ...input, selectionStart: 0 }), undefined);
    assert.equal(
      shortcut(arrow, { ...input, selectionStart: 2, selectionEnd: 2 }),
      undefined,
    );
    assert.equal(shortcut(arrow, empty, true), undefined);
    assert.equal(shortcut(arrow, { ...empty, readOnly: true }), undefined);
    for (const modifier of [
      "ctrlKey",
      "shiftKey",
      "altKey",
      "metaKey",
      "isComposing",
    ])
      assert.equal(shortcut({ ...arrow, [modifier]: true }, empty), undefined);
  }
});
