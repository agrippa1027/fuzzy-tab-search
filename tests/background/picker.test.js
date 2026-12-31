import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate as flush } from "node:timers/promises";
import { createExtension } from "../helpers/extension.js";

test("shortcut injects once, then the toolbar toggles the existing picker", async () => {
  const { api, calls, onToggle, open } = createExtension();
  api.scripting.executeScript = async (options) => {
    calls.push(options.target.tabId);
    onToggle(() => {
      calls.push("toggle");
    });
  };
  api.commands.onCommand.emit("open-fuzzy-tab-search");
  await flush();
  api.action.onClicked.emit(open[0]);
  await flush();
  assert.deepEqual(calls, [7, "toggle", "toggle"]);
});

test("restricted page opens one standalone picker and preserves the originating tab", async () => {
  const { api, calls, open, sender, updates, connect } = createExtension();
  api.commands.onCommand.emit("open-fuzzy-tab-search", open[0]);
  await flush();
  assert.deepEqual(calls, [
    [
      "create",
      {
        windowId: 1,
        openerTabId: 7,
        url: api.runtime.getURL("picker.html?origin=7"),
      },
    ],
  ]);
  sender.tab = open.at(-1);
  open[0].active = false;
  const picker = connect();
  await flush();
  assert.equal(updates[0].currentWindowId, 1);
  assert.deepEqual(
    updates[0].tabs.map((tab) => tab.id),
    [7, 10],
  );
  assert.equal(updates[0].tabs[0].active, true);
  assert.equal(updates[0].tabs[1].favIconUrl, undefined);
  api.commands.onCommand.emit("open-fuzzy-tab-search", sender.tab);
  await flush();
  assert.deepEqual(calls.at(-1), ["remove", 12]);
  picker.disconnect();
});

test("picker loads shortcuts once per connection and can open the editor", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { api, connect, updates, open } = createExtension();
  let reads = 0;
  api.storage.local.get = async (key) => {
    assert.deepEqual(key, ["shortcuts", "onlineSuggestions"]);
    reads++;
    return { shortcuts: { next: "Ctrl J" } };
  };
  let opened = false;
  api.runtime.openOptionsPage = async () => {
    opened = true;
  };
  const picker = connect();
  await flush();
  assert.deepEqual(updates[0].shortcuts, { next: "Ctrl J" });
  await picker.send({ action: "options" });
  assert.ok(opened);
  api.tabs.onUpdated.emit(7, { title: "Changed" }, open[0]);
  t.mock.timers.tick(50);
  await flush();
  assert.equal(updates.length, 2);
  assert.equal(updates[1].shortcuts, undefined);
  assert.equal(reads, 1);
  picker.disconnect();

  api.storage.local.get = async () => {
    throw Error("Unavailable");
  };
  const fallback = connect();
  await flush();
  assert.equal(updates.length, 3);
  assert.equal(updates[2].shortcuts, undefined);
  fallback.disconnect();
});
