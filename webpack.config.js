import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));

// Ship only extension assets. Firefox uses an event page, Chrome a worker.
function extensionAssets(target) {
  return (compiler) => {
    compiler.hooks.thisCompilation.tap("ExtensionAssets", (compilation) => {
      const read = (name) => {
        const file = path.join(root, "src", name);
        compilation.fileDependencies.add(file);
        return readFileSync(file);
      };
      const emit = (name, source) =>
        compilation.emitAsset(
          name,
          new compiler.webpack.sources.RawSource(source),
        );
      const manifest = JSON.parse(read("manifest.json"));
      if (target === "chrome") {
        manifest.background = { service_worker: "background.js" };
        delete manifest.browser_specific_settings;
      }
      emit("manifest.json", JSON.stringify(manifest, null, 2));
      emit("frame.html", read("picker.html"));
      for (const name of [
        "picker.html",
        "options.html",
        "options.css",
        ...Object.values(manifest.icons),
      ]) {
        emit(name, read(name));
      }
    });
  };
}

export default ["firefox", "chrome"].map((target) => ({
  name: target,
  mode: "production",
  entry: {
    "content-script": "./src/index.js",
    background: "./src/background.js",
    options: "./src/options.js",
  },
  devtool: false,
  module: {
    rules: [
      {
        test: /\.(css|html)$/i,
        resourceQuery: /raw/,
        type: "asset/source",
        use: path.join(root, "scripts/compact-assets.cjs"),
      },
    ],
  },
  plugins: [extensionAssets(target)],
  output: {
    filename: "[name].js",
    path: path.join(root, "dist", target),
    clean: true,
  },
}));
