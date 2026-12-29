import { cmd } from "web-ext";

// A disposable profile with searchable local pages, two identical URLs
// and a Firefox page that exercises the standalone picker.
const playground = new URL("../docs/playground.html", import.meta.url).href;
await cmd.run({
  sourceDir: "dist/firefox",
  startUrl: [
    playground,
    playground + "#agenda",
    playground + "#palette",
    playground + "#palette",
    "about:addons",
  ],
  noInput: !process.stdin.isTTY,
});
