import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate as flush } from "node:timers/promises";
import { suggestSite } from "../../src/core/sites.js";
import { createExtension } from "../helpers/extension.js";

test("actions target current IDs and windows, propagate stale tabs and reject private tabs", async () => {
  const { open, calls, connect } = createExtension();
  const picker = connect();
  await flush();
  Object.assign(open[1], {
    windowId: 5,
    pinned: true,
    mutedInfo: { muted: true },
  });
  await picker.send({ action: "activate", tabId: 10 });
  await picker.send({ action: "pin", tabId: 10 });
  await picker.send({ action: "mute", tabId: 10 });
  await picker.send({ action: "close", tabId: 10 });
  await assert.rejects(
    picker.send({ action: "activate", tabId: 11 }),
    /unavailable/,
  );
  await assert.rejects(
    picker.send({ action: "close", tabId: 99 }),
    /Missing tab/,
  );
  assert.deepEqual(calls, [
    ["update", 10, { active: true }],
    ["focus", 5, { focused: true }],
    ["update", 10, { pinned: false }],
    ["update", 10, { muted: false }],
    ["remove", 10],
  ]);
  picker.disconnect();
  await assert.rejects(picker.send({ action: "close", tabId: 7 }), /closed/);
});

test("activation follows the tab if it moves while being selected", async () => {
  const { api, calls, connect } = createExtension();
  api.tabs.update = async () => ({ windowId: 6 });
  const picker = connect();
  await picker.send({ action: "activate", tabId: 10 });
  assert.deepEqual(calls, [["focus", 6, { focused: true }]]);
  picker.disconnect();
});

test("site searches create active tabs in the sender's window and reject invalid requests", async () => {
  const { open, calls, sender, connect } = createExtension();
  const picker = connect();
  await picker.send({
    action: "search",
    host: suggestSite("you").host,
    query: "a & b",
  });
  await assert.rejects(
    picker.send({ action: "search", host: "example.org", query: " " }),
    /Invalid/,
  );
  await assert.rejects(
    picker.send({
      action: "search",
      host: "https://example.org",
      query: "test",
    }),
    /Invalid/,
  );
  picker.disconnect();
  await assert.rejects(
    picker.send({ action: "search", host: "google.com", query: "another" }),
    /closed/,
  );

  sender.tab = open[2];
  const privatePicker = connect();
  await privatePicker.send({
    action: "search",
    host: suggestSite("goo").host,
    query: "example",
  });
  assert.deepEqual(calls, [
    [
      "create",
      {
        windowId: 1,
        active: true,
        url: "https://www.youtube.com/results?search_query=a+%26+b",
      },
    ],
    [
      "create",
      {
        windowId: 3,
        active: true,
        url: "https://www.google.com/search?q=example",
      },
    ],
  ]);
  privatePicker.disconnect();
});

test("direct navigation validates URLs again in the worker and uses the sender's window", async () => {
  const { connect, calls, sender, open } = createExtension();
  const picker = connect();
  for (const input of [
    "javascript:alert(1)",
    "data:text/plain,test",
    "file:///tmp/test",
    "about:blank",
    "chrome://settings",
    "example.org",
    "//example.org",
    "https:///example.org",
    "https://user:pass@example.org",
    "https://@example.org",
    "https://site.test/a b",
    "https://site.test\\other",
    "https://site.test/\nx",
    "https://",
    "",
    null,
    0,
  ])
    await assert.rejects(
      picker.send({ action: "open", url: input }),
      /Invalid web address/,
    );
  const url = "https://example.org/watch?v=abc&list=xyz#t=5";
  await picker.send({ action: "open", url: "  " + url + "  " });
  picker.disconnect();
  sender.tab = open[2];
  const privatePicker = connect();
  await privatePicker.send({
    action: "open",
    url: "http://localhost:9000/test",
  });
  assert.deepEqual(calls, [
    ["create", { windowId: 1, active: true, url }],
    [
      "create",
      { windowId: 3, active: true, url: "http://localhost:9000/test" },
    ],
  ]);
  privatePicker.disconnect();
});
