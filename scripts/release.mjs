import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const { name, version } = JSON.parse(readFileSync("package.json", "utf8"));
const target = resolve("release", version);
const staging = mkdtempSync(join(tmpdir(), "fuzzy-tab-release-"));
mkdirSync(target, { recursive: true });

// Use a fresh archive each time. Updating an old zip would retain deleted files.
function pack(kind, cwd, files) {
  const filename = name + "-" + version + "-" + kind + ".zip";
  const zip = join(staging, filename);
  execFileSync("zip", ["-q", "-X", zip, ...files.sort()], { cwd });
  execFileSync("unzip", ["-tq", zip]);
  copyFileSync(zip, join(target, filename));
  console.log(filename);
}

function filesIn(folder) {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.startsWith("."))
    .map((entry) => join(entry.parentPath, entry.name));
}

try {
  for (const browser of ["firefox", "chrome"]) {
    const cwd = join("dist", browser);
    const manifest = JSON.parse(
      readFileSync(join(cwd, "manifest.json"), "utf8"),
    );
    if (manifest.version !== version)
      throw Error("Package and manifest versions differ");
    pack(browser, cwd, [
      "manifest.json",
      "picker.html",
      "frame.html",
      "options.html",
      "options.css",
      "options.js",
      "content-script.js",
      "background.js",
      ...Object.values(manifest.icons),
    ]);
  }
  const files = [
    "package.json",
    "pnpm-lock.yaml",
    "webpack.config.js",
    "jsconfig.json",
    "PRIVACY.md",
    "docs/playground.html",
    "store/BUILD.md",
    ...filesIn("src"),
    ...filesIn("scripts"),
    ...filesIn("tests"),
  ];
  for (const file of files) {
    const output = join(staging, file);
    mkdirSync(dirname(output), { recursive: true });
    copyFileSync(file, output);
  }
  copyFileSync("store/BUILD.md", join(staging, "README.md"));
  pack("source", staging, ["README.md", ...files]);
} finally {
  rmSync(staging, { recursive: true, force: true });
}
