import assert from "node:assert/strict";
import test from "node:test";
import { providers } from "../../src/suggestions/catalog.js";
import { SuggestionClient } from "../../src/suggestions/client.js";

function picker(t) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  t.mock.method(performance, "now", () => Date.now());
  const messages = [];
  const displays = [];
  const client = new SuggestionClient(
    {
      postMessage(message) {
        messages.push({ ...message, time: Date.now() });
      },
    },
    [...providers.keys()],
  );
  const edit = (query, host = "google.com") => {
    const show = (items) => displays.push({ query, items, time: Date.now() });
    const local = client.request(host, query, show);
    if (local) show(local);
  };
  const advance = (ms) => t.mock.timers.tick(ms);
  return { client, messages, displays, edit, advance };
}

test("100 ms keystrokes and a 130 ms reply give an early preview and one final lookup", (t) => {
  const { client, messages, displays, edit, advance } = picker(t);
  edit("d");
  advance(100);
  edit("do");
  advance(40);
  assert.equal(messages[0].time, 140);
  advance(60);
  edit("doc");
  advance(70);
  client.receive(1, ["dog", "docker desktop", "doctor"]);
  assert.deepEqual(displays[0], {
    query: "doc",
    items: ["docker desktop", "doctor"],
    time: 270,
  });
  advance(30);
  for (const text of ["dock", "docke", "docker"]) {
    edit(text);
    assert.deepEqual(displays.at(-1).items, ["docker desktop"]);
    advance(100);
  }
  assert.equal(messages.length, 1);
  advance(40);
  assert.deepEqual(
    messages.map((m) => m.query),
    ["do", "docker"],
  );
  client.receive(2, ["docker install"]);
  assert.deepEqual(displays.at(-1).items, ["docker install"]);
});

test("fast replies without useful matches cannot trigger a request per key", (t) => {
  const { client, messages, displays, edit, advance } = picker(t);
  for (const text of ["do", "doc", "dock", "docke", "docker"]) {
    edit(text);
    advance(40);
    const last = messages.at(-1);
    if (last?.query === text) client.receive(last.revision, []);
    advance(60);
  }
  assert.deepEqual(
    messages.map((m) => m.query),
    ["do", "dock", "docker"],
  );
  assert.deepEqual(
    messages.map((m) => m.time),
    [40, 240, 440],
  );
  assert.equal(displays.length, 3);
});

test("returning to an in-flight query drops its queued refinement without another request", (t) => {
  const { client, messages, displays, edit, advance } = picker(t);
  edit("doc");
  advance(40);
  edit("docker");
  edit("DOC");
  advance(600);
  client.receive(1, ["documents"]);
  advance(1000);
  assert.equal(messages.length, 1);
  assert.equal(displays.length, 1);
  assert.equal(displays[0].query, "DOC");
});

test("backspace finds earlier matches and exact cache hits suppress queued work", (t) => {
  const { client, messages, displays, edit, advance } = picker(t);
  edit("do");
  advance(40);
  client.receive(1, ["dogs", "docker help"]);
  edit("dogs");
  advance(200);
  client.receive(2, ["dogs playing"]);
  edit("doc");
  assert.deepEqual(displays.at(-1).items, ["docker help"]);
  edit("  DO");
  assert.deepEqual(displays.at(-1).items, ["dogs", "docker help"]);
  advance(300);
  assert.equal(messages.length, 2);
  edit("do ");
  advance(40);
  assert.equal(messages[2].query, "do ");
});

test("provider changes, invalid input and cancellation cannot leak a reply or a queued edit", (t) => {
  const { client, messages, displays, edit, advance } = picker(t);
  edit("ruby");
  advance(40);
  edit("ruby tutorial", "youtube.com");
  assert.equal(messages[1].type, "cancel-suggestions");
  advance(200);
  client.receive(1, ["ruby tutorial gem"]);
  assert.deepEqual(displays, []);
  edit("ruby tutorial full", "youtube.com");
  edit("https://example.com/", "youtube.com");
  assert.equal(messages[3].type, "cancel-suggestions");
  client.receive(2, ["ruby tutorial full course"]);
  advance(1000);
  assert.deepEqual(displays, []);
  assert.equal(messages.length, 4);
  edit("ruby");
  client.dispose();
  advance(1000);
  assert.equal(messages.length, 4);
});

test("a prefix miss keeps the slower refresh when another preview is visible", (t) => {
  const { client, messages, displays, edit, advance } = picker(t);
  edit("do");
  advance(40);
  client.receive(1, ["docker install"]);
  edit("doc");
  advance(200);
  advance(160);
  edit("dock");
  advance(10);
  client.receive(2, ["doctor"]);
  advance(129);
  assert.equal(messages.length, 2);
  assert.deepEqual(displays.at(-1).items, ["docker install"]);
  advance(1);
  assert.equal(messages.at(-1).query, "dock");
});

test("repository search waits for a pause and reuses name matches within owner/repo", (t) => {
  const { client, edit, advance, messages, displays } = picker(t);
  for (const q of ["doc", "dock", "docke"]) {
    edit(q, "github.com");
    advance(120);
  }
  advance(279);
  assert.equal(messages.length, 0);
  advance(1);
  assert.equal(messages[0].query, "docke");
  client.receive(1, ["owner/docker-compose", "another/thing"]);
  edit("docker", "github.com");
  assert.deepEqual(displays.at(-1).items, ["owner/docker-compose"]);
  client.cancel();
  advance(500);
  assert.equal(messages.length, 1);
});
