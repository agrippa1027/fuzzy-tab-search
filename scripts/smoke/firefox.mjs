import { once } from "node:events";
import { connect, createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { cmd } from "web-ext";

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

export async function waitFor(description, test) {
  const end = Date.now() + 5000;
  do {
    const value = await test();
    if (value) return value;
    await delay(40);
  } while (Date.now() < end);
  throw Error("Timed out waiting for " + description);
}

async function availablePort() {
  const probe = createServer();
  probe.listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address();
  probe.close();
  await once(probe, "close");
  return port;
}

// Restrict browser UI automation to this disposable, loopback-only session.
export async function withFirefox({ sourceDir, startUrl, proxyPort }, run) {
  const port = await availablePort();
  const previous = process.env.MOZ_REMOTE_ALLOW_SYSTEM_ACCESS;
  process.env.MOZ_REMOTE_ALLOW_SYSTEM_ACCESS = "1";
  let runner, socket;
  try {
    runner = await cmd.run({
      sourceDir,
      args: ["-headless", "--marionette", "--remote-allow-system-access"],
      pref: {
        "marionette.port": port,
        "extensions.webextOptionalPermissionPrompts": false,
        "network.proxy.type": 1,
        "network.proxy.ssl": "127.0.0.1",
        "network.proxy.ssl_port": proxyPort,
      },
      startUrl,
      noReload: true,
    });
    socket = connect(port, "127.0.0.1");
    const call = await marionette(socket);
    await call("WebDriver:NewSession", { capabilities: { alwaysMatch: {} } });
    await run(call);
  } finally {
    if (previous === undefined)
      delete process.env.MOZ_REMOTE_ALLOW_SYSTEM_ACCESS;
    else process.env.MOZ_REMOTE_ALLOW_SYSTEM_ACCESS = previous;
    socket?.destroy();
    await runner?.exit();
  }
}
