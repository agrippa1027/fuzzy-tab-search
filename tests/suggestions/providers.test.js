import test from "node:test";
import assert from "node:assert/strict";
import {
  fetchSuggestions,
  suggestionOrigin,
  supportsSuggestions,
  validSuggestionQuery,
} from "../../src/suggestions/providers.js";

test("only the two exact providers can trigger a request", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", assert.fail);
  for (const host of [
    "google.com.example.org",
    "www.youtube.com",
    "bing.com",
    "example.org",
    "https://google.com/",
    undefined,
  ]) {
    assert.equal(supportsSuggestions(host), false);
    assert.deepEqual(await fetchSuggestions(host, "docker", t.signal), []);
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
    assert.deepEqual(await fetchSuggestions("google.com", query, t.signal), []);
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
    assert.deepEqual(await fetchSuggestions(host, query, t.signal), [
      "one",
      "two",
    ]);
    const [url, init] = fetch.mock.calls.at(-1).arguments;
    const { origin, pathname, searchParams } = new URL(url);
    assert.equal(origin, "https://suggestqueries.google.com");
    assert.equal(suggestionOrigin, origin + "/*");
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
  assert.deepEqual(await fetchSuggestions("google.com", "dokcer", t.signal), [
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
  const search = () => fetchSuggestions("google.com", "query", t.signal);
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
  const search = () =>
    fetchSuggestions("google.com", "query", controller.signal);
  assert.deepEqual(await search(), []);
  assert.deepEqual(await search(), []);
  assert.equal(fetch.mock.callCount(), 1);
});
