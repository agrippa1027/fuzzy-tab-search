// Run with pnpm run smoke:firefox. This creates a fresh, headless Firefox profile.
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { connect } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { cmd } from "web-ext";

async function listen(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return server.address().port;
}

// Firefox ships its own WebDriver endpoint. We issue one command at a time,
// so each length-prefixed UTF-8 reply belongs to the preceding command.
async function marionette(socket) {
  socket.setTimeout(10000, () => socket.destroy(Error("WebDriver timeout")));
  const chunks = socket[Symbol.asyncIterator]();
  async function receive() {
    let packet = Buffer.alloc(0);
    while (true) {
      const { value, done } = await chunks.next();
      if (done) throw Error("Firefox disconnected");
      packet = Buffer.concat([packet, value]);
      const colon = packet.indexOf(":");
      if (colon < 0) continue;
      const size = Number(packet.subarray(0, colon));
      if (packet.length === colon + 1 + size) {
        return JSON.parse(packet.subarray(colon + 1));
      }
    }
  }
  await receive(); // protocol greeting
  let id = 0;
  return async (method, params = {}) => {
    const body = JSON.stringify([0, ++id, method, params]);
    socket.write(Buffer.byteLength(body) + ":" + body);
    const [, , error, response] = await receive();
    if (error) throw Error(method + ": " + error.message);
    // A script interrupted by a navigation can return { value: null }.
    // Let waitFor retry instead of treating the response wrapper as success.
    return response?.value === undefined ? response : response.value;
  };
}

async function waitFor(description, test) {
  const end = Date.now() + 5000;
  do {
    if (await test()) return;
    await delay(40);
  } while (Date.now() < end);
  throw Error("Timed out waiting for " + description);
}

async function smoke(call, origin) {
  const read = (expression) =>
    call("WebDriver:ExecuteScript", {
      script: "return " + expression,
      args: [],
    });
  const switchTo = (handle, focus = true) =>
    call("WebDriver:SwitchToWindow", { handle, focus });
  const navigate = (url) => call("WebDriver:Navigate", { url });
  const windows = () => call("WebDriver:GetWindowHandles");
  const escape = "\ue00c",
    tab = "\ue004",
    enter = "\ue007";
  const keys = (...values) =>
    call("WebDriver:PerformActions", {
      actions: [
        {
          type: "key",
          id: "keyboard",
          actions: [
            ...values.map((value) => ({ type: "keyDown", value })),
            ...values.reverse().map((value) => ({ type: "keyUp", value })),
          ],
        },
      ],
    });

  // Only browser-level key presses invoke an extension command. All other
  // keystrokes and observations are made inside the page.
  async function toggle() {
    await call("Marionette:SetContext", { value: "chrome" });
    await keys("\ue009", "\ue008", "\ue00d"); // Control + Shift + Space, including macOS
    await call("Marionette:SetContext", { value: "content" });
  }

  await call("WebDriver:NewSession", { capabilities: { alwaysMatch: {} } });
  const first = await call("WebDriver:GetWindowHandle");
  async function open(name, type) {
    const { handle } = await call("WebDriver:NewWindow", { type });
    await switchTo(handle);
    await navigate(origin + "/" + name);
    return handle;
  }
  // Source and target share a tab index in different windows. A more recent
  // decoy ensures that selecting the target requires a real match.
  const target = await open("zanzibar", "window");
  const decoy = await open("decoy", "tab");
  await switchTo(first);
  await read("document.querySelector('input').focus()");
  const focused = () => read("!document.hidden && document.hasFocus()");
  const mounted =
    "document.readyState === 'complete' && document.hasFocus() && " +
    "document.activeElement.matches('div[data-fuzzy-tab-search]')";
  await toggle();
  await waitFor("picker focus", () => read(mounted));
  await keys(escape);
  await waitFor("restored page focus", () =>
    read("document.activeElement.id === 'seed'"),
  );

  await toggle();
  await waitFor("picker reopening", () => read(mounted));
  for (const char of "znzbr") await keys(char);
  await keys(enter);
  // Observe the selected tab without activating it through WebDriver.
  await switchTo(target, false);
  await waitFor("switch to the fuzzy match", focused);
  await navigate("about:addons");
  const before = await windows();
  async function checkFallback(query, expectedTab) {
    await toggle();
    await waitFor(
      "restricted-page fallback",
      async () => (await windows()).length > before.length,
    );
    const picker = (await windows()).find((id) => !before.includes(id));
    await switchTo(picker, false);
    await waitFor("extension picker focus", () => read(mounted));
    // Firefox can report focus before the new tab accepts keyboard input.
    await call("WebDriver:ExecuteAsyncScript", {
      script:
        "requestAnimationFrame(() => requestAnimationFrame(() => arguments[0](true)))",
      args: [],
    });
    for (const char of query) await keys(char);
    // Closing the picker on keydown can discard its context before keyup.
    await keys(query ? enter : escape).catch((error) => {
      if (!error.message.includes("BrowsingContext")) throw error;
    });
    await waitFor(
      "temporary picker closing",
      async () => !(await windows()).includes(picker),
    );
    await switchTo(expectedTab, false);
    await call("WebDriver:ReleaseActions");
    await waitFor("correct tab after fallback", focused);
  }
  await checkFallback("", target);
  await checkFallback("dcy", decoy);

  // Enter still switches to the matching open tab before accepting a site.
  await toggle();
  await waitFor("picker with a matching YouTube tab", () => read(mounted));
  for (const char of "you") await keys(char);
  await keys(enter);
  await switchTo(first, false);
  await waitFor("switch to the existing tab", focused);

  async function waitForPicker(selector) {
    await waitFor("picker focus", () => read(mounted));
    const element = await call("WebDriver:GetActiveElement");
    const root = await call("WebDriver:GetShadowRoot", {
      id: Object.values(element)[0],
    });
    let match;
    await waitFor(selector, async () => {
      const rows = await call("WebDriver:FindElementsFromShadowRoot", {
        shadowRoot: Object.values(root)[0],
        using: "css selector",
        value: selector,
      });
      match = rows[0];
      return !!match;
    });
    return Object.values(match)[0];
  }
  async function newTab(description) {
    await waitFor(
      description,
      async () => (await windows()).length > before.length,
    );
    const handle = (await windows()).find((id) => !before.includes(id));
    await switchTo(handle, false);
    await call("WebDriver:ReleaseActions");
    return handle;
  }
  async function closeAndReturn() {
    await call("WebDriver:CloseWindow");
    await switchTo(first);
    await waitFor("focus after closing tab", focused);
  }

  async function openOptions() {
    await toggle();
    await waitForPicker(".row");
    await keys("\ue009", "/");
    await waitForPicker(".help-open");
    await keys(enter);
    await newTab("shortcut settings");
    await waitFor("shortcut editor", () =>
      read("!!document.querySelector('button#history') && document.hasFocus()"),
    );
  }
  async function saveOptions() {
    await read("document.querySelector('#save').click()");
    await waitFor("saved shortcuts", () =>
      read("document.querySelector('#status').textContent.includes('Saved')"),
    );
    await closeAndReturn();
  }
  // Check duplicate rejection and use the new binding on the page, the
  // standalone setup tab and the embedded history picker.
  await openOptions();
  await read("document.querySelector('button#history').click()");
  await keys("\ue009", "u");
  assert.ok(await read("document.querySelector('#save').disabled"));
  assert.ok(
    await read("document.querySelector('#clear').ariaInvalid === 'true'"),
  );
  await read("document.querySelector('button#history').click()");
  await keys("\ue009", "j");
  await saveOptions();

  // Visit a local video stand-in via a direct link, then close its tab.
  const video = origin + "/watch?v=42";
  await toggle();
  await waitFor("link picker", () => read(mounted));
  for (const char of video) await keys(char);
  await keys(enter);
  await newTab("direct link");
  await waitFor("video title", () =>
    read("document.title === 'Orchid Terrace - YouTube'"),
  );
  await closeAndReturn();

  await toggle();
  await waitFor("tabs-only picker", () => read(mounted));
  for (const char of "orchid") await keys(char);
  await waitForPicker('nav .history[title*="Ctrl J"]');
  await keys("\ue009", "j");
  const setup = await newTab("history setup");
  await waitForPicker(".setup:not([hidden])");
  await waitForPicker('nav .history[title*="Ctrl J"]');
  await keys(enter);
  await waitForPicker(
    '.row[aria-selected=true][aria-label*="Orchid Terrace"][aria-label*="History"]',
  );
  // Tab still moves to This window, where history never appears.
  await keys(tab);
  await waitForPicker('[data-scope="@here"][aria-pressed=true]');
  await waitForPicker(".empty:not([hidden])");
  await keys("\ue008", tab);
  await waitForPicker('.row[aria-selected=true][aria-label*="History"]');
  // Edit the filled address to verify that Right arrow completed the URL.
  await keys("\ue014");
  await keys("7");
  await keys(enter);
  await waitFor(
    "setup picker closing",
    async () => !(await windows()).includes(setup),
  );
  await newTab("completed history link");
  await waitFor(
    "edited URL",
    async () => (await call("WebDriver:GetCurrentURL")) === video + "7",
  );
  await closeAndReturn();

  async function openHistoryOverlay() {
    await toggle();
    await waitForPicker("iframe");
    assert.equal((await windows()).length, before.length);
    assert.equal(await call("WebDriver:GetCurrentURL"), origin + "/origin");
    await call("WebDriver:SwitchToFrame", { id: 0 });
    await waitForPicker(".history[aria-pressed=true]");
  }
  // Dismissing the embedded picker should restore the page's focused input.
  await read("document.querySelector('input').focus()");
  await openHistoryOverlay();
  await keys(escape).catch((error) => {
    if (!error.message.includes("BrowsingContext")) throw error;
  });
  await switchTo(first);
  await call("WebDriver:ReleaseActions");
  await waitFor("restored focus after history", () =>
    read(
      "document.activeElement.id === 'seed' && !document.querySelector('[data-fuzzy-tab-search]')",
    ),
  );
  // The older title should beat a recent URL substring. A browser's client
  // parameter should never turn the unrelated dashboard into a match.
  await open("developers/", "tab");
  await navigate(origin + "/github/firefox");
  await navigate(origin + "/dashboard?client=firefox-b-d");
  await closeAndReturn();
  await openHistoryOverlay();
  for (const char of "firefox hub") await keys(char);
  await waitForPicker(
    '.history-group .row[aria-selected=true][aria-setsize="2"][aria-label*="Developer Hub"]',
  );
  await keys("\ue009", "u");
  for (const char of "firefox dash") await keys(char);
  const empty = await waitForPicker(".empty:not([hidden]) strong");
  await waitFor(
    "no incidental history matches",
    async () =>
      (await call("WebDriver:GetElementText", { id: empty })) === "No matches",
  );
  await keys("\ue009", "u");
  for (const char of "orchid") await keys(char);
  await waitForPicker('.row[aria-selected=true][aria-label*="Orchid Terrace"]');
  await keys(enter).catch((error) => {
    if (!error.message.includes("BrowsingContext")) throw error;
  });
  await switchTo(first, false);
  await newTab("closed page");
  await waitFor(
    "original video",
    async () => (await call("WebDriver:GetCurrentURL")) === video,
  );
  await closeAndReturn();

  // Force the history section to span several pages of the virtual list.
  const playlistSize = 30;
  const videoCount = playlistSize + 1; // Also includes Orchid Terrace.
  await open("playlist/0", "tab");
  for (let i = 1; i < playlistSize; i++) {
    await navigate(origin + "/playlist/" + i);
    await waitFor("playlist title", () =>
      read("document.title.startsWith('Terracotta')"),
    );
  }
  await closeAndReturn();
  await openHistoryOverlay();
  const dialog = await waitForPicker("dialog");
  const bounds = () => call("WebDriver:GetElementRect", { id: dialog });
  const rect = async (selector) =>
    call("WebDriver:GetElementRect", { id: await waitForPicker(selector) });
  const initial = await bounds();
  for (const char of "youtube") await keys(char);
  const heading = await rect(".history-group:not([hidden]) #history-heading");
  const openTab = await rect(
    '[aria-label="Open tabs"] .row[aria-selected=true][aria-setsize="1"][aria-label*="YouTube test tab"]',
  );
  const closedPage = await rect(
    `.history-group .row[aria-posinset="1"][aria-setsize="${videoCount}"][aria-label*="History"]`,
  );
  assert.ok(openTab.y + openTab.height <= heading.y);
  assert.ok(heading.y + heading.height <= closedPage.y);
  await keys("\ue015"); // Down skips the divider and selects the first closed page.
  await waitForPicker(
    '.history-group .row[aria-selected=true][aria-posinset="1"]',
  );
  await waitForPicker('.keys [data-action="complete"]:not([hidden])');
  await keys("\ue013");
  await waitForPicker('[aria-label="Open tabs"] .row[aria-selected=true]');
  await waitForPicker('.keys [data-action="complete"][hidden]');
  // Scroll the combined list without changing the keyboard selection.
  const list = await rect(".list");
  await call("WebDriver:PerformActions", {
    actions: [
      {
        type: "wheel",
        id: "wheel",
        actions: [
          {
            type: "scroll",
            x: Math.floor(list.x + list.width / 2),
            y: Math.floor(list.y + list.height / 2),
            deltaX: 0,
            deltaY: 2000,
            duration: 100,
          },
        ],
      },
    ],
  });
  const lastRow = `.history-group .row[aria-posinset="${videoCount}"]`;
  await waitFor("last history result in view", async () => {
    const last = await rect(lastRow);
    return last.y + last.height <= list.y + list.height;
  });
  assert.equal((await rect("#history-heading")).y, list.y);
  await waitForPicker('[aria-label="Open tabs"] .row[aria-selected=true]');
  await keys("\ue013");
  await waitForPicker(lastRow + "[aria-selected=true]");
  await keys("\ue015");
  assert.equal(
    (await rect('[aria-label="Open tabs"] .row[aria-selected=true]')).y,
    list.y,
  );
  assert.deepEqual(await bounds(), initial);
  await keys("\ue009", "u");
  for (const char of "terracotta") await keys(char);
  await waitForPicker(`.history-group .row[aria-setsize="${playlistSize}"]`);
  assert.deepEqual(await bounds(), initial);
  await keys("\ue009", "u");
  for (const char of "@history youtube") await keys(char);
  await waitForPicker(`.history-group .row[aria-setsize="${videoCount}"]`);
  assert.deepEqual(await bounds(), initial);
  await keys("\ue013"); // Up wraps to the last result and scrolls the list.
  const last = await rect(lastRow + "[aria-selected=true]");
  assert.equal((await rect("#history-heading")).y, list.y);
  assert.ok(last.y + last.height <= list.y + list.height);
  assert.deepEqual(await bounds(), initial);
  await keys("\ue009", "u");
  for (const char of "you") await keys(char);
  await waitForPicker("#suggestion:not([hidden])");
  assert.deepEqual(await bounds(), initial);
  await keys(tab);
  await waitForPicker(".site-mode");
  await keys(escape);
  await waitForPicker("#suggestion:not([hidden])");
  await waitForPicker('nav .history[title*="Ctrl J"]');
  await keys("\ue009", "j");
  await waitForPicker(".history[aria-pressed=false]");
  await waitForPicker(".history-group[hidden]");
  await keys(escape).catch((error) => {
    if (!error.message.includes("BrowsingContext")) throw error;
  });
  await switchTo(first);
  await waitFor("embedded picker closing", () =>
    read("!document.querySelector('[data-fuzzy-tab-search]')"),
  );
  await call("WebDriver:ReleaseActions");

  await openOptions();
  assert.equal(
    await read("document.querySelector('button#history').textContent"),
    "Ctrl J",
  );
  await read("document.querySelector('#reset').click()");
  await saveOptions();

  await toggle();
  await waitForPicker('nav .history[title*="Ctrl ,"]');
  await waitFor("site picker focus", () => read(mounted));
  for (const char of "you") await keys(char);
  await keys(tab);
  await keys(enter); // Empty searches must keep the picker open.
  await keys(escape);
  await waitFor("return to the previous tab query", () => read(mounted));
  await keys(tab);
  for (const char of "test mix") await keys(char);
  await keys(enter);
  await waitFor(
    "new search tab",
    async () => (await windows()).length > before.length,
  );
  const result = (await windows()).find((id) => !before.includes(id));
  await switchTo(result, false);
  await waitFor(
    "YouTube search URL",
    async () =>
      (await call("WebDriver:GetCurrentURL")) ===
      "https://www.youtube.com/results?search_query=test+mix",
  );
}

const pages = createServer((request, response) => {
  response.setHeader("Content-Type", "text/html");
  response.setHeader("Content-Security-Policy", "default-src 'none'");
  const title = request.url.startsWith("/playlist/")
    ? "Terracotta playlist " + request.url.split("/").at(-1) + " - YouTube"
    : request.url === "/watch?v=42"
      ? "Orchid Terrace - YouTube"
      : request.url === "/developers/"
        ? "Developer Hub :: Add-ons for Firefox"
        : request.url === "/zanzibar"
          ? "Zanzibar"
          : request.url === "/origin"
            ? "YouTube test tab"
            : "Test page";
  response.end(
    `<!doctype html><title>${title}</title><input id="seed" autofocus>`,
  );
});
// Reject HTTPS connections locally. Verify the destination without contacting
// a search provider or depending on an internet connection.
pages.on("connect", (_, socket) => socket.destroy());
let runner, socket;
try {
  const origin = "http://127.0.0.1:" + (await listen(pages));
  const probe = createServer();
  const port = await listen(probe);
  probe.close();
  // Limit browser UI automation to this temporary, loopback-only test instance.
  process.env.MOZ_REMOTE_ALLOW_SYSTEM_ACCESS = "1";
  runner = await cmd.run({
    sourceDir: "dist/firefox",
    args: ["-headless", "--marionette", "--remote-allow-system-access"],
    pref: {
      "marionette.port": port,
      // Grant the requested optional permission in this disposable profile.
      "extensions.webextOptionalPermissionPrompts": false,
      "network.proxy.type": 1,
      "network.proxy.ssl": "127.0.0.1",
      "network.proxy.ssl_port": pages.address().port,
    },
    startUrl: origin + "/origin",
    noReload: true,
  });
  socket = connect(port, "127.0.0.1");
  await smoke(await marionette(socket), origin);
  console.log("Firefox smoke test passed");
} finally {
  socket?.destroy();
  await runner?.exit();
  pages.close();
}
