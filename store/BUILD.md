# Rebuilding Fuzzy Tab Search for Firefox review

The source archive contains the unbundled extension and its build configuration. Run these commands from the directory containing package.json.

Use a Linux or macOS shell, Node.js 26.12.0 and pnpm 12.8.1. GitHub Actions builds the release archives on Ubuntu 24.04 x64. You can install Node.js from https://nodejs.org/dist/v26.12.0/ and pnpm from https://pnpm.io/installation using the version above. A network connection is needed to install the locked dependencies from the public package registry.

```sh
node --version
pnpm --version
pnpm install --frozen-lockfile
pnpm run build
```

Compare the contents of dist/firefox/ with the unpacked Firefox upload. The files inside that directory are the entire extension. Ignore dist/chrome/, which is a separate build for Chromium. The archive timestamps are irrelevant.

Webpack bundles src/background/index.js, src/picker/index.js and src/options/index.js, inlines the picker template and CSS, and minifies the JavaScript. It copies the local icons and options HTML and CSS, emits src/picker/picker.html as both picker.html and frame.html, and builds the Firefox manifest from src/manifest.json. No credentials, secrets, environment variables or remote build services are needed. To repeat the package build as well, use pnpm run release with the zip and unzip command-line tools installed.

For a manual check, load dist/firefox/manifest.json via about:debugging. Open two normal web pages, press Control + Shift + Space, type part of the other tab's title and press Enter. On about:addons the same shortcut opens the dedicated extension page. No user account is required.
