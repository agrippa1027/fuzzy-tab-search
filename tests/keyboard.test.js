import test from "node:test";
import assert from "node:assert/strict";
import {
  defaults,
  keyMap,
  keyName,
  readShortcuts,
  shortcut,
} from "../src/keyboard.js";

const input = { value: "docs", selectionStart: 4, selectionEnd: 4 };

test("each default shortcut can be recorded and used for its action", () => {
  const events = [
    ...["p", "n", ",", "s", "m", "y", "x", "u", "/"].map((key) => ({
      ctrlKey: true,
      key,
    })),
    ...["PageUp", "PageDown", "Enter", "Tab", "ArrowRight"].map((key) => ({
      key,
    })),
    { key: "Tab", shiftKey: true },
  ];
  const recorded = Object.fromEntries(
    events.map((event) => [shortcut(event, input), keyName(event)]),
  );
  assert.deepEqual(recorded, defaults);
});

test("remapping replaces old shortcuts and permits swaps and exact modifiers", () => {
  const keys = readShortcuts({
    next: "Ctrl J",
    previous: "Ctrl K",
    help: "Meta /",
    forward: "Enter",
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
  assert.equal(press("Enter"), "forward");
  assert.equal(press("Tab"), "activate");
  assert.equal(press("ArrowUp"), "previous");
  assert.equal(press("ArrowDown"), "next");
  assert.equal(press("Escape"), "dismiss");
  assert.equal(press("s", { ctrlKey: true }), "pin");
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
  const right = { key: "ArrowRight" };
  assert.equal(shortcut(right, selected, false, keys), undefined);
  assert.equal(shortcut(right, input, true, keys), undefined);
  assert.equal(shortcut(right, input, false, keys), "complete");
});

test("remapped URL completion only runs at the end of the search", () => {
  const keys = keyMap(readShortcuts({ complete: "Ctrl L" }));
  const fill = { key: "l", ctrlKey: true };
  const middle = { ...input, selectionStart: 2, selectionEnd: 2 };
  assert.equal(shortcut(fill, middle, false, keys), undefined);
  assert.equal(shortcut(fill, input, true, keys), undefined);
  assert.equal(shortcut(fill, input, false, keys), "complete");
  assert.equal(shortcut({ key: "ArrowRight" }, input, false, keys), undefined);
});

test("Shift Enter can be customized separately and never inherits a remapped close action", () => {
  const enter = { key: "Enter", shiftKey: true };
  assert.equal(shortcut(enter, input), "activate");
  const swapped = keyMap(readShortcuts({ activate: "Ctrl X", close: "Enter" }));
  assert.equal(shortcut(enter, input, false, swapped), undefined);
  const custom = keyMap(readShortcuts({ copy: "Shift Enter" }));
  assert.equal(shortcut(enter, input, false, custom), "copy");
});
