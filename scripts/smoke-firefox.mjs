// Run with pnpm run smoke:firefox. This creates a fresh, headless Firefox profile.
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
    return response?.value ?? response;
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

  await toggle();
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
  const title =
    request.url === "/zanzibar"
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
