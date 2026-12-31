import { once } from "node:events";
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Run this shim in a disposable copy of the background script. Exercise the
// actual permission and fetch paths without sending input to a live provider.
function redirectSuggestions(origin) {
  const request = globalThis.fetch.bind(globalThis);
  globalThis.fetch = (url, options) => {
    const { origin: host, pathname, search } = new URL(url);
    if (
      host !== "https://suggestqueries.google.com" ||
      pathname !== "/complete/search"
    )
      throw Error("Unexpected background request");
    return request(origin + pathname + search, options);
  };
}

function copyExtension(sourceDir, origin) {
  cpSync("dist/firefox", sourceDir, { recursive: true });
  const background = join(sourceDir, "background.js");
  writeFileSync(
    background,
    `(${redirectSuggestions})(${JSON.stringify(origin)});\n` +
      readFileSync(background, "utf8"),
  );
}

const titles = new Map([
  ["/origin", "YouTube test tab"],
  ["/zanzibar", "Zanzibar"],
  ["/watch?v=42", "Orchid Terrace - YouTube"],
  ["/developers/", "Developer Hub :: Add-ons for Firefox"],
]);

function servePage(path, response) {
  const title = path.startsWith("/playlist/")
    ? "Terracotta playlist " + path.split("/").at(-1) + " - YouTube"
    : (titles.get(path) ?? "Test page");
  response.setHeader("Content-Type", "text/html");
  response.setHeader("Content-Security-Policy", "default-src 'none'");
  response.end(
    `<!doctype html><title>${title}</title><input id="seed" autofocus>`,
  );
}

function serveSuggestions(path, response, queries) {
  const params = new URL(path, "http://localhost").searchParams;
  const query = params.get("q");
  queries.push(query);
  let choices = [];
  if (params.get("ds") === "yt") choices = [query + " live"];
  else if (query === "dokcer") choices = ["docker"];
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Content-Type", "application/json");
  response.end(JSON.stringify([query, choices]));
}

export async function withFixtures(run) {
  const suggestionQueries = [];
  const pages = createServer(({ url }, response) => {
    if (url.startsWith("/complete/search?"))
      serveSuggestions(url, response, suggestionQueries);
    else servePage(url, response);
  });
  // Reject real HTTPS connections, including navigation to the search results.
  pages.on("connect", (_, socket) => socket.destroy());
  const sourceDir = mkdtempSync(join(tmpdir(), "fuzzy-tab-smoke-"));
  try {
    pages.listen(0, "127.0.0.1");
    await once(pages, "listening");
    const { port } = pages.address();
    const origin = "http://127.0.0.1:" + port;
    copyExtension(sourceDir, origin);
    await run({
      sourceDir,
      origin,
      startUrl: origin + "/origin",
      proxyPort: port,
      suggestionQueries,
    });
  } finally {
    pages.close();
    rmSync(sourceDir, { recursive: true, force: true });
  }
}
