import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate as flush } from "node:timers/promises";
import { createExtension } from "../helpers/extension.js";

const suggestionOrigin = "https://suggestqueries.google.com/*";

test("Google suggestions require explicit opt-in, a regular window and site access", async (t) => {
  const { api, sender, open, connect, connection } = createExtension();
  const fetch = t.mock.method(globalThis, "fetch", assert.fail);
  let optedIn = false;
  let permission = true;
  api.storage.local.get = async () => ({ onlineSuggestions: optedIn });
  api.permissions.contains = async () => permission;

  async function checkOff() {
    const picker = connect(assert.fail);
    await flush();
    // Even a direct port message must not be able to bypass the checks.
    connection.fromPicker.emit({
      type: "suggest",
      revision: 1,
      host: "google.com",
      query: "secret",
    });
    assert.equal(connection.fromPicker.size(), 0);
    assert.equal(fetch.mock.callCount(), 0);
    picker.disconnect();
  }
  await checkOff();
  optedIn = true;
  permission = false;
  await checkOff();
  permission = true;
  sender.tab = open[2];
  await checkOff();
});

async function suggestions(t) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  t.mock.method(performance, "now", () => Date.now());
  const { api, connect, connection } = createExtension();
  api.storage.local.get = async () => ({ onlineSuggestions: true });
  api.permissions.contains = async (request) => {
    assert.deepEqual(request, { origins: [suggestionOrigin] });
    return true;
  };
  const requests = [];
  t.mock.method(globalThis, "fetch", (url, { signal }) => {
    const query = new URL(url).searchParams.get("q");
    return new Promise((resolve) => {
      const reply = (...items) => resolve(Response.json([query, items]));
      requests.push({ query, signal, reply });
      signal.addEventListener("abort", () => reply("stale result"));
    });
  });
  const states = [];
  const results = [];
  let client;
  const picker = connect((active) => {
    client = active;
    states.push(!!active);
  });
  await flush();
  assert.deepEqual(states, [true]);
  const type = (text, host = "google.com") => {
    const local = client?.request(host, text, (items) => results.push(items));
    if (local) results.push(local);
  };
  return {
    api,
    picker,
    type,
    requests,
    results,
    states,
    connection,
    cancel: () => client.cancel(),
  };
}

test("rapid input makes one request and obsolete replies cannot replace newer results", async (t) => {
  const { type, requests, results, picker, cancel } = await suggestions(t);
  for (const text of ["d", "do", "dok", "dokcer"]) {
    type(text);
    t.mock.timers.tick(10);
  }
  assert.equal(requests.length, 0);
  t.mock.timers.tick(30);
  assert.deepEqual(
    requests.map((r) => r.query),
    ["dokcer"],
  );
  type("docker");
  assert.ok(requests[0].signal.aborted);
  t.mock.timers.tick(200);
  requests[1].reply("docker compose");
  await flush();
  assert.deepEqual(results, [["docker compose"]]);

  type("docker h");
  cancel();
  t.mock.timers.tick(150);
  assert.equal(requests.length, 2);
  type("docker hub");
  t.mock.timers.tick(150);
  picker.disconnect();
  assert.ok(requests[2].signal.aborted);
  await flush();
  assert.equal(results.length, 1);
});

test("keep a useful prefix in flight, then send only the latest refinement", async (t) => {
  const { type, requests, results, picker } = await suggestions(t);
  type("do", "youtube.com");
  t.mock.timers.tick(40);
  type("doc", "youtube.com");
  type("dock", "youtube.com");
  t.mock.timers.tick(130);
  assert.equal(requests[0].signal.aborted, false);
  requests[0].reply("dog", "docker tutorial", "dock", "docking station");
  await flush();
  assert.deepEqual(results, [["docker tutorial", "docking station"]]);
  type("docker", "youtube.com");
  assert.deepEqual(results.at(-1), ["docker tutorial"]);
  t.mock.timers.tick(140);
  assert.deepEqual(
    requests.map((r) => r.query),
    ["do", "docker"],
  );
  requests[1].reply("docker tutorial", "docker compose");
  await flush();
  assert.deepEqual(results.at(-1), ["docker tutorial", "docker compose"]);
  picker.disconnect();
});

test("a stalled prefix is superseded without waiting for the full fetch timeout", async (t) => {
  const { type, requests, results, picker } = await suggestions(t);
  type("do");
  t.mock.timers.tick(40);
  type("docker");
  t.mock.timers.tick(499);
  assert.equal(requests.length, 1);
  t.mock.timers.tick(1);
  assert.ok(requests[0].signal.aborted);
  requests[1].reply("docker install");
  await flush();
  assert.deepEqual(results, [["docker install"]]);
  picker.disconnect();
});

test("revisiting a query is immediate, bounded and specific to its provider", async (t) => {
  const { type, requests, results, picker } = await suggestions(t);
  type("mix");
  t.mock.timers.tick(200);
  requests[0].reply("mixer");
  await flush();
  type("mix", "youtube.com");
  t.mock.timers.tick(200);
  requests[1].reply("mix live");
  await flush();
  type("mix");
  assert.deepEqual(results, [["mixer"], ["mix live"], ["mixer"]]);

  for (let i = 0; i < 32; i++) {
    type("term " + i);
    t.mock.timers.tick(200);
    requests.at(-1).reply("match " + i);
    await flush();
  }
  type("mix");
  t.mock.timers.tick(200);
  assert.equal(requests.length, 35);
  picker.disconnect();
});

test("timeouts permit retry and permission or setting changes stop active suggestions", async (t) => {
  const { type, requests, results, picker, api, states, connection } =
    await suggestions(t);
  type("cat");
  t.mock.timers.tick(150);
  t.mock.timers.tick(2000);
  await flush();
  assert.ok(requests[0].signal.aborted);
  assert.deepEqual(results, [[]]);
  type("cat");
  t.mock.timers.tick(150);
  api.permissions.onRemoved.emit({ permissions: ["history"] });
  assert.equal(requests[1].signal.aborted, false);
  api.permissions.onRemoved.emit({ origins: [suggestionOrigin] });
  assert.ok(requests[1].signal.aborted);
  assert.deepEqual(states, [true, false]);
  assert.equal(api.storage.onChanged.size(), 0);
  type("cat");
  t.mock.timers.tick(150);
  assert.equal(requests.length, 2);

  connection.suspend();
  await flush();
  type("another");
  api.storage.onChanged.emit(
    { onlineSuggestions: { oldValue: true } },
    "local",
  );
  t.mock.timers.tick(150);
  assert.deepEqual(states, [true, false, true, false]);
  assert.equal(requests.length, 2);
  picker.disconnect();
});

test("opting out during startup overrides an older preference even with site access", async () => {
  const { api, connect, connection } = createExtension();
  const stored = Promise.withResolvers();
  api.storage.local.get = () => stored.promise;
  api.permissions.contains = async () => true;
  const states = [];
  const picker = connect((state) => states.push(!!state));
  api.storage.onChanged.emit(
    { onlineSuggestions: { oldValue: true } },
    "local",
  );
  stored.resolve({ onlineSuggestions: true });
  await flush();
  assert.ok(!states.includes(true));
  assert.equal(connection.fromPicker.size(), 0);
  assert.equal(api.storage.onChanged.size(), 0);
  picker.disconnect();
});

test("legacy consent covers only Google and YouTube, even for direct messages", async (t) => {
  const { api, connect, connection } = createExtension();
  api.storage.local.get = async () => ({ onlineSuggestions: true });
  api.permissions.contains = async () => true;
  const fetch = t.mock.method(globalThis, "fetch", assert.fail);
  let client;
  const picker = connect((active) => (client = active));
  await flush();
  assert.deepEqual([...client.hosts], ["google.com", "youtube.com"]);
  for (const host of [
    "wikipedia.org",
    "bing.com",
    "github.com",
    "amazon.com",
    "example.org",
  ]) {
    connection.fromPicker.emit({
      type: "suggest",
      host,
      revision: 1,
      query: "secret",
    });
  }
  assert.equal(fetch.mock.callCount(), 0);
  picker.disconnect();
});

test("site consent and host permissions are independent, including revocation", async (t) => {
  const { api, connect, connection } = createExtension();
  const saved = [
    "youtube.com",
    "duckduckgo.com",
    "bing.com",
    "npmjs.com",
    "stackoverflow.com",
    "github.com",
    "wikipedia.org",
    "search.brave.com",
    "amazon.com",
  ];
  api.storage.local.get = async () => ({ onlineSuggestions: saved });
  const grants = [];
  api.permissions.contains = async ({ origins }) => {
    grants.push(...origins);
    return origins[0] !== "https://api.bing.com/*";
  };
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ objects: [] }),
  );
  let client;
  const picker = connect((active) => (client = active));
  await flush();
  assert.deepEqual(grants.sort(), [
    "https://ac.duckduckgo.com/*",
    "https://api.bing.com/*",
    suggestionOrigin,
  ]);
  assert.deepEqual(
    [...client.hosts],
    [
      "youtube.com",
      "duckduckgo.com",
      "wikipedia.org",
      "npmjs.com",
      "github.com",
      "stackoverflow.com",
    ],
  );
  const request = (host) =>
    connection.fromPicker.emit({
      type: "suggest",
      host,
      revision: 1,
      query: "docker",
    });
  request("google.com");
  request("bing.com");
  request("amazon.com");
  request("npmjs.com");
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(
    new URL(fetch.mock.calls[0].arguments[0]).hostname,
    "registry.npmjs.org",
  );
  api.permissions.onRemoved.emit({ origins: ["https://ac.duckduckgo.com/*"] });
  request("duckduckgo.com");
  assert.ok(!client.hosts.has("duckduckgo.com"));
  assert.ok(client.hosts.has("youtube.com"));
  api.storage.onChanged.emit(
    { onlineSuggestions: { newValue: ["npmjs.com"] } },
    "local",
  );
  assert.deepEqual([...client.hosts], ["npmjs.com"]);
  request("youtube.com");
  assert.equal(fetch.mock.callCount(), 1);
  picker.disconnect();
});
