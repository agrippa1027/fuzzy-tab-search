import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate as flush } from "node:timers/promises";
import { FRAME_STATE, HISTORY_PORT } from "../../src/messaging/types.js";
import { createExtension, event } from "../helpers/extension.js";

test("history opens in the active tab and private pickers never receive a frame token", async () => {
  const { api, open, calls, connect, sender, updates, onToggle } =
    createExtension();
  let checks = 0;
  api.permissions.contains = async (request) => {
    checks++;
    assert.deepEqual(request, { permissions: ["history"] });
    return true;
  };
  api.scripting.executeScript = async ({ target }) => {
    calls.push(target.tabId);
    onToggle(async (token) => {
      calls.push(token);
      return true;
    });
  };
  api.commands.onCommand.emit("open-fuzzy-tab-search", open[0]);
  await flush();
  assert.equal(calls[0], 7);
  assert.equal(typeof calls[1], "string");
  assert.equal(calls.length, 2);
  sender.tab = open[2];
  api.action.onClicked.emit(sender.tab);
  await flush();
  assert.deepEqual(calls.slice(2), [undefined]);
  assert.equal(checks, 1);
  const picker = connect();
  await flush();
  assert.equal(updates[0].incognito, true);
  await assert.rejects(
    picker.send({ action: "setup-history", query: "orchid" }),
    /unavailable/,
  );
  picker.disconnect();
});

test("only a single authorized extension frame can receive history for the invoking tab", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { api, open, calls } = createExtension();
  api.permissions.contains = async () => true;
  api.history = {
    onVisitRemoved: event(),
    async search() {
      return [
        { title: "Orchid Terrace", url: "https://example.org/orchid" },
        { title: "Unrelated", url: "https://example.org/unrelated" },
      ];
    },
  };
  let finish;
  let token;
  api.tabs.sendMessage = async (id, message) => {
    if (message.type === FRAME_STATE) {
      calls.push([id, message.open]);
      return;
    }
    token = message.token;
    return new Promise((resolve) => {
      finish = resolve;
    });
  };
  api.action.onClicked.emit(open[0]);
  await flush();
  const url = api.runtime.getURL("frame.html#" + token);
  function connectFrame(overrides = {}) {
    const replies = [];
    const port = {
      sender: {
        id: api.runtime.id,
        tab: open[0],
        frameId: 4,
        url,
        ...overrides,
      },
      name: HISTORY_PORT,
      onMessage: event(),
      onDisconnect: event(),
      disconnect: () => replies.push("rejected"),
      postMessage: (message) => replies.push(message),
    };
    api.runtime.onConnect.emit(port);
    return { port, replies };
  }
  for (const invalid of [
    { tab: open[1] },
    { tab: open[2] },
    { frameId: 0 },
    { url: "https://example.org/" },
    { url: url + "invalid" },
  ]) {
    assert.deepEqual(connectFrame(invalid).replies, ["rejected"]);
  }
  const { port, replies } = connectFrame();
  assert.deepEqual(replies, [{ type: "ready" }]);
  assert.deepEqual(connectFrame().replies, ["rejected"]);
  port.onMessage.emit({ type: "mounted" });
  finish(true);
  port.onMessage.emit({ type: "search", query: "orchid", revision: 1 });
  t.mock.timers.tick(100);
  await flush();
  assert.equal(replies[1].matches.length, 1);
  assert.equal(replies[1].matches[0].title, "Orchid Terrace");
  api.history.onVisitRemoved.emit();
  assert.deepEqual(replies.at(-1), { type: "cleared" });
  api.permissions.onRemoved.emit({ permissions: ["history"] });
  assert.deepEqual(replies.at(-1), { type: "disabled" });
  assert.equal(api.permissions.onRemoved.size(), 0);
  assert.equal(api.history.onVisitRemoved.size(), 0);
  port.onDisconnect.emit();
  assert.deepEqual(calls, [
    [open[0].id, true],
    [open[0].id, false],
  ]);
});

test("setup hands off the query once without embedding it in the picker URL", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { open, calls, connect, sender, updates, connection } =
    createExtension();
  const original = connect();
  await original.send({ action: "setup-history", query: "orchid" });
  original.disconnect();
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1].url.includes("orchid"), false);
  sender.tab = open.at(-1);
  // Chrome can report a pending URL before the temporary tab commits.
  sender.tab.pendingUrl = sender.tab.url;
  delete sender.tab.url;
  const picker = connect();
  await flush();
  assert.equal(updates.at(-1).setupQuery, "orchid");
  assert.deepEqual(
    updates.at(-1).tabs.map(({ id }) => id),
    [7, 10],
  );
  connection.suspend();
  await flush();
  assert.equal(updates.at(-1).setupQuery, undefined);
  picker.disconnect();
});

test("failed setup immediately discards its pending query", async () => {
  const { api, connect, open, sender, updates } = createExtension();
  let attemptedUrl;
  api.tabs.create = async ({ url }) => {
    attemptedUrl = url;
    throw Error("Creation failed");
  };
  const original = connect();
  await assert.rejects(
    original.send({ action: "setup-history", query: "orchid" }),
    /Creation failed/,
  );
  original.disconnect();
  sender.tab = { ...open[0], id: 12, url: attemptedUrl };
  open.push(sender.tab);
  const picker = connect();
  await flush();
  assert.equal(updates.at(-1).setupQuery, undefined);
  picker.disconnect();
});
