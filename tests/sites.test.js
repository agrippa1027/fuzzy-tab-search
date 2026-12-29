import test from "node:test";
import assert from "node:assert/strict";
import { searchUrl, suggestSite } from "../src/sites.js";

test("common prefixes work immediately and preserve punctuation in the new query", () => {
  for (const [prefix, name, address] of [
    ["yOu", "YouTube", "www.youtube.com/results?search_query="],
    ["youtube.com", "YouTube", "www.youtube.com/results?search_query="],
    ["Goo", "Google", "www.google.com/search?q="],
    ["google", "Google", "www.google.com/search?q="],
    ["redd", "Reddit", "www.reddit.com/search/?q="],
    ["duck", "DuckDuckGo", "duckduckgo.com/?q="],
    ["bin", "Bing", "www.bing.com/search?q="],
    ["brave", "Brave Search", "search.brave.com/search?q="],
    ["github", "GitHub", "github.com/search?q="],
    ["www.amazon.com", "Amazon", "www.amazon.com/s?k="],
    ["sta", "Stack Overflow", "stackoverflow.com/search?q="],
    ["Stack Overflow", "Stack Overflow", "stackoverflow.com/search?q="],
    ["npm", "npm", "www.npmjs.com/search?q="],
    ["wiki", "Wikipedia", "en.wikipedia.org/w/index.php?search="],
  ]) {
    const site = suggestSite(prefix);
    assert.equal(site.name, name);
    assert.equal(
      searchUrl(site.host, "  c++ & café#1  "),
      "https://" + address + "c%2B%2B+%26+caf%C3%A9%231",
    );
  }
});

test("other domains explicitly use Google site search", () => {
  const site = suggestSite("Docs.Example.org");
  assert.deepEqual(site, {
    host: "docs.example.org",
    name: "docs.example.org",
    viaGoogle: true,
  });
  assert.equal(
    searchUrl(site.host, "a & b"),
    "https://www.google.com/search?q=site%3Adocs.example.org+a+%26+b",
  );
  assert.equal(suggestSite("google.com.example.org").viaGoogle, true);
  assert.equal(suggestSite("www.google.com").viaGoogle, false);
});

test("tab terms, filters and non-web URLs leave Tab available for filter cycling", () => {
  for (const query of [
    "",
    "y",
    "@audio",
    "you me",
    '"goo"',
    "https://",
    "user@host.org",
    "foo.local",
    "127.0.0.1",
    "docs",
  ]) {
    assert.equal(suggestSite(query), undefined);
  }
});

test("reject empty searches and untrusted addresses", () => {
  for (const host of [
    "foo.org/path",
    "foo.org@bar.org",
    "javascript:alert(1)",
    undefined,
  ])
    assert.throws(() => searchUrl(host, "example"), /Invalid/);
  for (const query of ["", "   ", "x".repeat(513), undefined])
    assert.throws(() => searchUrl("foo.org", query), /Invalid/);
});
