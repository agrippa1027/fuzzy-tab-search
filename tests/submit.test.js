import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { cmd } from "web-ext";
import { consoleStream } from "web-ext/util/logger";
import pkg from "../package.json" with { type: "json" };
import { submitChrome, submitFirefox } from "../scripts/submit.mjs";

const chrome = {
  CHROME_PUBLISHER_ID: "publisher",
  CHROME_EXTENSION_ID: "extension",
  CHROME_CLIENT_ID: "client",
  CHROME_CLIENT_SECRET: "secret",
  CHROME_REFRESH_TOKEN: "refresh",
};
const firefox = {
  WEB_EXT_API_KEY: "issuer",
  WEB_EXT_API_SECRET: "x".repeat(32),
};
const token = { access_token: "test-token" };

// Intercept every request, including web-ext's validation and source upload.
function respond(t, ...replies) {
  const calls = [];
  // Keep simulated submission messages out of the build log.
  t.mock.method(console, "log", () => {});
  t.mock.method(consoleStream, "write", () => {});
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url: String(url), ...options });
    assert.ok(replies.length, "Unexpected request to " + url);
    return Response.json(replies.shift());
  });
  return calls;
}

test("Chrome waits for a successful upload before requesting review", async (t) => {
  const calls = respond(
    t,
    token,
    {},
    { uploadState: "IN_PROGRESS" },
    { lastAsyncUploadState: "SUCCEEDED" },
    { state: "PENDING_REVIEW" },
  );
  const zip = Buffer.from("test package");
  await submitChrome(chrome, zip, () => {});
  const item = "/v2/publishers/publisher/items/extension";
  assert.deepEqual(
    calls.map(({ url }) => new URL(url).pathname),
    [
      "/token",
      item + ":fetchStatus",
      "/upload" + item + ":upload",
      item + ":fetchStatus",
      item + ":publish",
    ],
  );
  assert.equal(calls[2].body, zip);
  assert.equal(calls[4].method, "POST");
  assert.equal(calls[4].headers.Authorization, "Bearer test-token");
});

test("Chrome leaves a pending submission alone", async (t) => {
  const calls = respond(t, token, {
    submittedItemRevisionStatus: { state: "PENDING_REVIEW" },
  });
  await assert.rejects(submitChrome(chrome, Buffer.alloc(0)), /in progress/);
  assert.equal(calls.length, 2);
});

test("Chrome refuses to upload a version already live", async (t) => {
  const calls = respond(t, token, {
    publishedItemRevisionStatus: {
      distributionChannels: [{ crxVersion: pkg.version }],
    },
  });
  await assert.rejects(
    submitChrome(chrome, Buffer.alloc(0)),
    /already published/,
  );
  assert.equal(calls.length, 2);
});

test("a failed Chrome upload cannot publish a previous draft", async (t) => {
  const calls = respond(t, token, {}, { uploadState: "FAILED" });
  await assert.rejects(submitChrome(chrome, Buffer.alloc(0)), /FAILED/);
  assert.equal(calls.length, 3);
});

test("Firefox checks non-public versions across pages before uploading", async (t) => {
  const calls = respond(
    t,
    { results: [], next: "page 2" },
    {
      results: [{ version: pkg.version, file: { status: "unreviewed" } }],
    },
  );
  await assert.rejects(
    submitFirefox(firefox, "unused.zip", "package.json"),
    /awaiting review/,
  );
  assert.equal(calls.length, 2);
  assert.match(calls[1].url, /filter=all_without_unlisted&page=2/);
});

test("Firefox refuses to resubmit the same listed version", async (t) => {
  respond(t, {
    results: [{ version: pkg.version, file: { status: "public" } }],
  });
  await assert.rejects(
    submitFirefox(firefox, "unused.zip", "package.json"),
    /already submitted/,
  );
});

test("Firefox submits a listed ZIP and attaches source to the new version", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "fuzzy-tab-submit-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const calls = respond(
    t,
    { results: [] },
    { uuid: "upload-id" },
    { processed: true, valid: true, uuid: "upload-id" },
    { version: { id: 42, edit_url: "https://example.org/versions/42" } },
    {},
  );
  const { extensionPath } = await cmd.build(
    { sourceDir: "src", artifactsDir: dir },
    { showReadyMessage: false },
  );
  const source = join(dir, "source.zip");
  await writeFile(source, "test source");
  await submitFirefox(firefox, extensionPath, source);
  assert.equal(calls[1].body.get("channel"), "listed");
  assert.equal(calls[3].method, "PUT");
  assert.equal(JSON.parse(calls[3].body).version.upload, "upload-id");
  assert.equal(calls[4].method, "PATCH");
  assert.match(calls[4].url, /versions\/42\/$/);
  assert.equal(await calls[4].body.get("source").text(), "test source");
});
