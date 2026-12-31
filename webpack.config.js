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
      const picker = read("picker/picker.html");
      emit("picker.html", picker);
      emit("frame.html", picker);
      emit("options.html", read("options/options.html"));
      emit("options.css", read("options/options.css"));
      for (const name of Object.values(manifest.icons)) emit(name, read(name));
    });
  };
}

export default ["firefox", "chrome"].map((target) => ({
  name: target,
  mode: "production",
  entry: {
    "content-script": "./src/picker/index.js",
    background: "./src/background/index.js",
    options: "./src/options/index.js",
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
