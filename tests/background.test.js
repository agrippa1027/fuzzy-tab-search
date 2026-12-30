import test from "node:test";
import assert from "node:assert/strict";
import { suggestSite } from "../src/sites.js";
import { FRAME_STATE, HISTORY_PORT } from "../src/message-types.js";
import { setImmediate as flush } from "node:timers/promises";

function event() {
  const listeners = new Set();
  return {
    addListener: (fn) => listeners.add(fn),
    removeListener: (fn) => listeners.delete(fn),
    emit: (...args) => [...listeners].map((fn) => fn(...args)),
    size: () => listeners.size,
  };
}

function message(event, payload, sender) {
  return new Promise((respond) => {
    const replies = event.emit(payload, sender, respond);
    if (!replies.includes(true)) respond();
  });
}

// Separate runtime objects model the extension worker and a single picker.
// Both messages and port updates go through their actual registered handlers.
let instance = 0;
async function setup() {
  const first = {
    id: 7,
    index: 0,
    windowId: 1,
    active: true,
    incognito: false,
  };
  const second = {
    ...first,
    id: 10,
    windowId: 2,
    favIconUrl: "https://example.org/icon",
  };
  const secret = { ...first, id: 11, windowId: 3, incognito: true };
  const open = [first, second, secret];
  const calls = [];
  const runtime = {
    id: "finder",
    getURL: (name) => "moz-extension://finder/" + name,
    onMessage: event(),
    onConnect: event(),
  };
  const sender = { id: runtime.id, tab: first };
  const client = {
    id: runtime.id,
    onMessage: event(),
    sendMessage: (msg) => message(runtime.onMessage, msg, sender),
    connect({ name }) {
      const onDisconnect = event();
      const workerDisconnected = event();
      const onMessage = event();
      runtime.suspend = () => {
        onDisconnect.emit();
        workerDisconnected.emit();
      };
      runtime.onConnect.emit({
        name,
        sender,
        onDisconnect,
        postMessage: (data) => onMessage.emit(data),
        disconnect: () => onDisconnect.emit(),
      });
      return {
        onMessage,
        onDisconnect: workerDisconnected,
        disconnect: () => onDisconnect.emit(),
      };
    },
  };
  const tabs = {
    onUpdated: event(),
    onRemoved: event(),
    onMoved: event(),
    async get(id) {
      const tab = open.find((tab) => tab.id === id);
      if (!tab) throw new Error("Missing tab");
      return tab;
    },
    async query({ active }) {
      return active ? [first] : open;
    },
    async sendMessage(id, payload) {
      if (!client.onMessage.size()) throw new Error("No receiver");
      return message(client.onMessage, payload, { id: runtime.id });
    },
    async create(options) {
      calls.push(["create", options]);
      open.push({ ...first, ...options, id: 12 });
    },
    async remove(id) {
      calls.push(["remove", id]);
    },
    async update(id, changes) {
      calls.push(["update", id, changes]);
    },
  };
  const api = {
    runtime,
    tabs,
    permissions: { contains: async () => false, onRemoved: event() },
    commands: { onCommand: event() },
    storage: { local: { get: async () => ({}) } },
    action: { onClicked: event() },
    scripting: {
      async executeScript() {
        throw new Error("Restricted page");
      },
    },
    windows: {
      async update(id, changes) {
        calls.push(["focus", id, changes]);
      },
    },
  };
  const key = ++instance;
  globalThis.browser = api;
  await import("../src/background.js?" + key);
  globalThis.browser = { runtime: client };
  const { onToggle, connectPicker } = await import("../src/messages.js?" + key);
  delete globalThis.browser;

  const updates = [];
  const connect = () =>
    connectPicker({
      onError: assert.fail,
      onTabs: (tabs, windowId, incognito, setupQuery, shortcuts) =>
        updates.push({ tabs, windowId, incognito, setupQuery, shortcuts }),
    });
  return { api, sender, calls, open, updates, connect, onToggle };
}

test("shortcut injects once, then the toolbar toggles the existing picker", async () => {
  const { api, calls, onToggle, open } = await setup();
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
  const { api, calls, open, sender, updates, connect } = await setup();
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
  assert.equal(updates[0].windowId, 1);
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

test("actions target current IDs and windows, propagate stale tabs and reject private tabs", async () => {
  const { open, calls, connect } = await setup();
  const picker = connect();
  await flush();
  Object.assign(open[1], {
    windowId: 5,
    pinned: true,
    mutedInfo: { muted: true },
  });
  await picker.run("activate", 10);
  await picker.run("pin", 10);
  await picker.run("mute", 10);
  await picker.run("close", 10);
  await assert.rejects(picker.run("activate", 11), /unavailable/);
  await assert.rejects(picker.run("close", 99), /Missing tab/);
  assert.deepEqual(calls, [
    ["update", 10, { active: true }],
    ["focus", 5, { focused: true }],
    ["update", 10, { pinned: false }],
    ["update", 10, { muted: false }],
    ["remove", 10],
  ]);
  picker.disconnect();
  await assert.rejects(picker.run("close", 7), /closed/);
});

test("activation follows the tab if it moves while being selected", async () => {
  const { api, calls, connect } = await setup();
  api.tabs.update = async () => ({ windowId: 6 });
  const picker = connect();
  await picker.run("activate", 10);
  assert.deepEqual(calls, [["focus", 6, { focused: true }]]);
  picker.disconnect();
});

test("coalesces relevant tab events and detaches listeners on dismiss", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { api, open, updates, connect } = await setup();
  const picker = connect();
  await flush();
  api.tabs.onUpdated.emit(11, { title: "Private" }, open[2]);
  api.tabs.onUpdated.emit(10, { status: "loading" }, open[1]);
  t.mock.timers.tick(50);
  await flush();
  assert.equal(updates.length, 1);

  open[1].title = "Edited";
  api.tabs.onUpdated.emit(10, { title: open[1].title }, open[1]);
  api.tabs.onMoved.emit();
  t.mock.timers.tick(50);
  await flush();
  assert.equal(updates.length, 2);
  assert.equal(updates[1].tabs[1].title, "Edited");
  api.tabs.onRemoved.emit();
  picker.disconnect();
  assert.equal(api.tabs.onUpdated.size(), 0);
  assert.equal(api.tabs.onMoved.size(), 0);
  t.mock.timers.tick(50);
  await flush();
  assert.equal(updates.length, 2);
});

test("slow tab queries cannot overlap or starve the picker on busy pages", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { api, open, updates, connect } = await setup();
  const reads = [];
  api.tabs.query = () => new Promise((resolve) => reads.push(resolve));
  const picker = connect();
  for (let i = 0; i < 3; i++) {
    api.tabs.onMoved.emit();
    t.mock.timers.tick(50);
  }
  assert.equal(reads.length, 1);
  reads[0](open);
  await flush();
  assert.equal(updates.length, 1);
  t.mock.timers.tick(50);
  assert.equal(reads.length, 2);
  picker.disconnect();
  reads[1](open);
  await flush();
  assert.equal(updates.length, 1);
});

test("resubscribes after worker suspension without leaking extra listeners", async () => {
  const { api, open, updates, connect } = await setup();
  const picker = connect();
  await flush();
  open[0].title = "Changed";
  api.runtime.suspend();
  await flush();
  assert.equal(updates.length, 2);
  assert.equal(updates[1].tabs[0].title, "Changed");
  assert.equal(api.tabs.onUpdated.size(), 1);
  picker.disconnect();
  assert.equal(api.tabs.onUpdated.size(), 0);
});

test("site searches create active tabs in the sender's window and reject invalid requests", async () => {
  const { open, calls, sender, connect } = await setup();
  const picker = connect();
  await picker.search(suggestSite("you").host, "a & b");
  await assert.rejects(picker.search("example.org", " "), /Invalid/);
  await assert.rejects(picker.search("https://example.org", "test"), /Invalid/);
  picker.disconnect();
  await assert.rejects(picker.search("google.com", "another"), /closed/);

  sender.tab = open[2];
  const privatePicker = connect();
  await privatePicker.search(suggestSite("goo").host, "example");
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
  const { connect, calls, sender, open } = await setup();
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
    await assert.rejects(picker.open(input), /Invalid web address/);
  const url = "https://example.org/watch?v=abc&list=xyz#t=5";
  await picker.open("  " + url + "  ");
  picker.disconnect();
  sender.tab = open[2];
  const privatePicker = connect();
  await privatePicker.open("http://localhost:9000/test");
  assert.deepEqual(calls, [
    ["create", { windowId: 1, active: true, url }],
    [
      "create",
      { windowId: 3, active: true, url: "http://localhost:9000/test" },
    ],
  ]);
  privatePicker.disconnect();
});

test("history opens in the active tab and private pickers never receive a frame token", async () => {
  const { api, open, calls, connect, sender, updates, onToggle } =
    await setup();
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
  await assert.rejects(picker.setupHistory("orchid"), /unavailable/);
  picker.disconnect();
});

test("only a single authorized extension frame can receive history for the invoking tab", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { api, open, calls } = await setup();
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
      calls.push(message.open);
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
  assert.deepEqual(calls, [true, false]);
});

test("setup hands off the query once without embedding it in the picker URL", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { open, calls, connect, sender, updates, api } = await setup();
  const original = connect();
  await original.setupHistory("orchid");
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
  api.runtime.suspend();
  await flush();
  assert.equal(updates.at(-1).setupQuery, undefined);
  picker.disconnect();
});

test("failed setup immediately discards its pending query", async () => {
  const { api, connect, open, sender, updates } = await setup();
  let attemptedUrl;
  api.tabs.create = async ({ url }) => {
    attemptedUrl = url;
    throw Error("Creation failed");
  };
  const original = connect();
  await assert.rejects(original.setupHistory("orchid"), /Creation failed/);
  original.disconnect();
  sender.tab = { ...open[0], id: 12, url: attemptedUrl };
  open.push(sender.tab);
  const picker = connect();
  await flush();
  assert.equal(updates.at(-1).setupQuery, undefined);
  picker.disconnect();
});

test("picker loads shortcuts once per connection and can open the editor", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { api, connect, updates, open } = await setup();
  let reads = 0;
  api.storage.local.get = async (key) => {
    assert.equal(key, "shortcuts");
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
  await picker.options();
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
