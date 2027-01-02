import test from "node:test";
import assert from "node:assert/strict";
import {
  fetchSuggestions,
  validSuggestionQuery,
} from "../../src/suggestions/providers.js";
import { providers } from "../../src/suggestions/catalog.js";
import { SuggestionLimits } from "../../src/suggestions/limits.js";

const lookup = (host, query, signal, limits = new SuggestionLimits()) =>
  fetchSuggestions(host, query, signal, limits);

test("only explicitly supported sites can trigger a request", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", assert.fail);
  for (const host of [
    "google.com.example.org",
    "www.youtube.com",
    "search.brave.com",
    "amazon.com",
    "reddit.com",
    "github.com.evil.test",
    "constructor",
    "example.org",
    "https://google.com/",
    undefined,
  ]) {
    assert.equal(providers.has(host), false);
    assert.deepEqual(await lookup(host, "docker", t.signal), []);
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test("short, oversized and address-like queries stay local", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", assert.fail);
  for (const query of [
    null,
    "",
    "   ",
    " z ",
    "🦊",
    "x".repeat(513),
    "x".repeat(512) + " ",
    "https://example.com/?token=secret",
    "open https://example.com/",
    "Example.org:3000/path",
    "localhost:3000/",
    "192.168.0.1",
    "[::1]/",
    "me@example.org",
    "file:///tmp",
    "~/documents",
    "javascript:alert(1)",
    "foo\nbar",
  ]) {
    assert.equal(validSuggestionQuery(query), false, query);
    assert.deepEqual(await lookup("google.com", query, t.signal), []);
  }
  assert.equal(fetch.mock.callCount(), 0);
  for (const query of [" go ", "🦊x", "東京", "node.js guide", "x".repeat(512)])
    assert.equal(validSuggestionQuery(query), true, query);
});

test("queries use the fixed host, UTF-8, and the selected dataset only", async (t) => {
  const query = "c++ &ds=other #café 東京 ";
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    Response.json([query, ["one", "two"], [], { unused: true }]),
  );
  for (const [host, dataset] of [
    ["google.com", null],
    ["youtube.com", "yt"],
  ]) {
    assert.deepEqual(await lookup(host, query, t.signal), ["one", "two"]);
    const [url, init] = fetch.mock.calls.at(-1).arguments;
    const { origin, pathname, searchParams } = new URL(url);
    assert.equal(origin, "https://suggestqueries.google.com");
    assert.equal(providers.get(host).origin, origin + "/*");
    assert.equal(pathname, "/complete/search");
    assert.equal(searchParams.get("client"), "chrome");
    assert.equal(searchParams.get("ie"), "utf-8");
    assert.equal(searchParams.get("oe"), "utf-8");
    assert.equal(searchParams.get("ds"), dataset);
    assert.equal(searchParams.get("q"), query);
    assert.equal(init.signal, t.signal);
    assert.equal(init.credentials, "omit");
    assert.equal(init.referrerPolicy, "no-referrer");
    assert.equal(init.redirect, "error");
    assert.equal(init.cache, "no-store");
  }
});

test("keep up to eight unique plain-text predictions including corrections", async (t) => {
  const queries = [
    "  DOKCER  ",
    "Docker ",
    " docker",
    null,
    ["nested"],
    " ",
    "x".repeat(513),
    "<b>docker</b>",
    "malicious\u202etext",
    "line\nbreak",
    ...Array.from({ length: 12 }, (_, i) => "docker " + i),
  ];
  t.mock.method(globalThis, "fetch", async () =>
    Response.json(["dokcer", queries]),
  );
  assert.deepEqual(await lookup("google.com", "dokcer", t.signal), [
    "Docker",
    "docker 0",
    "docker 1",
    "docker 2",
    "docker 3",
    "docker 4",
    "docker 5",
    "docker 6",
  ]);
});

test("network errors, JSONP and malformed responses give no suggestions", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("Offline");
  });
  const search = () => lookup("google.com", "query", t.signal);
  assert.deepEqual(await search(), []);
  for (const response of [
    new Response("blocked", { status: 429 }),
    new Response('callback(["q",["result"]])'),
    Response.json({ 1: ["result"] }),
    Response.json([null, ["result"]]),
    Response.json(["query", "not an array"]),
    Response.json(null),
  ]) {
    fetch.mock.mockImplementation(async () => response);
    assert.deepEqual(await search(), []);
  }
});

test("cancelled requests cannot return results or start a new fetch", async (t) => {
  const controller = new AbortController();
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    controller.abort();
    return Response.json(["query", ["late result"]]);
  });
  const search = () => lookup("google.com", "query", controller.signal);
  assert.deepEqual(await search(), []);
  assert.deepEqual(await search(), []);
  assert.equal(fetch.mock.callCount(), 1);
});

test("provider requests use the intended endpoint and return plain search text", async (t) => {
  const query = "c++ & café";
  const replies = [
    [
      "duckduckgo.com",
      "https://ac.duckduckgo.com/ac/",
      { type: "list", q: query },
      [query, ["docker desktop"]],
      "docker desktop",
    ],
    [
      "bing.com",
      "https://api.bing.com/osjson.aspx",
      { query },
      [query, ["docker hub"], [], []],
      "docker hub",
    ],
    [
      "wikipedia.org",
      "https://en.wikipedia.org/w/api.php",
      {
        action: "opensearch",
        format: "json",
        origin: "*",
        limit: "8",
        search: query,
      },
      [query, ["Docker (software)"], [""], ["https://ignored.invalid"]],
      "Docker (software)",
    ],
    [
      "npmjs.com",
      "https://registry.npmjs.org/-/v1/search",
      { size: "8", text: query },
      { objects: [null, { package: { name: "@scope/pkg" } }] },
      "@scope/pkg",
    ],
    [
      "github.com",
      "https://api.github.com/search/repositories",
      { sort: "stars", per_page: "8", q: query + " in:name" },
      {
        items: [
          {},
          { full_name: "owner/project", html_url: "https://ignored.invalid" },
        ],
      },
      "owner/project",
    ],
    [
      "stackoverflow.com",
      "https://api.stackexchange.com/2.3/tags",
      { site: "stackoverflow", pagesize: "8", inname: query },
      { items: [{ name: "<b>unsafe</b>" }, { name: "c++" }] },
      "c++",
    ],
  ];
  const fetch = t.mock.method(globalThis, "fetch");
  for (const [host, endpoint, params, data, expected] of replies) {
    fetch.mock.mockImplementation(async () => Response.json(data));
    assert.deepEqual(await lookup(host, query, t.signal), [expected], host);
    const [url, init] = fetch.mock.calls.at(-1).arguments;
    const { origin, pathname, searchParams } = new URL(url);
    assert.equal(origin + pathname, endpoint);
    assert.deepEqual(Object.fromEntries(searchParams), params);
    assert.equal(init.credentials, "omit");
    assert.equal(init.redirect, "error");
    assert.equal(init.referrerPolicy, "no-referrer");
    assert.equal(init.cache, "no-store");
    const grant = providers.get(host).origin;
    if (grant) assert.equal(grant, origin + "/*");
  }
});

test("quota pauses are confined to their site and require a new query to retry", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 100000 });
  const limits = new SuggestionLimits();
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ items: [{ name: "docker" }], backoff: 5 }),
  );
  const search = (host) => lookup(host, "dock", t.signal, limits);
  assert.deepEqual(await search("stackoverflow.com"), ["docker"]);
  assert.deepEqual(await search("stackoverflow.com"), []);
  fetch.mock.mockImplementation(async () =>
    Response.json(
      { items: [{ full_name: "a/docker" }] },
      { headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "110" } },
    ),
  );
  assert.deepEqual(await search("github.com"), ["a/docker"]);
  assert.deepEqual(await search("github.com"), []);
  fetch.mock.mockImplementation(
    async () =>
      new Response(null, { status: 429, headers: { "Retry-After": "12" } }),
  );
  await search("bing.com");
  await search("bing.com");
  assert.equal(fetch.mock.callCount(), 3);
  t.mock.timers.tick(5000);
  assert.ok(limits.allow("stackoverflow.com"));
  assert.ok(!limits.allow("github.com"));
  t.mock.timers.tick(5000);
  assert.ok(limits.allow("github.com"));
  assert.ok(!limits.allow("bing.com"));
  t.mock.timers.tick(2000);
  assert.ok(limits.allow("bing.com"));
  assert.equal(fetch.mock.callCount(), 3);
});

test("GitHub permits at most ten requests per rolling minute per background instance", (t) => {
  t.mock.timers.enable({ apis: ["Date"] });
  const limits = new SuggestionLimits();
  for (let i = 0; i < 10; i++) {
    assert.ok(limits.allow("github.com"));
    t.mock.timers.tick(1000);
  }
  assert.ok(!limits.allow("github.com"));
  assert.ok(limits.allow("npmjs.com"));
  t.mock.timers.tick(50000);
  assert.ok(limits.allow("github.com"));
  assert.ok(!limits.allow("github.com"));
});
