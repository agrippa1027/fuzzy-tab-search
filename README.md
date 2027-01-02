# Fuzzy Tab Search — a keyboard tab switcher for Firefox and Chrome

Press **Ctrl + Shift + Space** to search open tabs across windows by title or URL. Type a few letters like `gh pull` to find a GitHub pull request, or type `@dupes` to see duplicate tabs. Press **Enter** to switch to the selected tab.

To jump back to your previous tab, open the picker and press **Enter** without typing. Pinned tabs appear first, but the previous tab is already selected. On macOS, use the Control (⌃) key.

[Build for Chrome or Firefox](#builds-and-checks) · [Find duplicate tabs](https://www.afsal.lk/blog/find-duplicate-tabs) · [Keys](#keys) · [Privacy](PRIVACY.md)

[![Firefox demo showing a fuzzy search for nvim, pinning and switching to a tab, then finding and closing a duplicate](docs/demo.gif)](https://raw.githubusercontent.com/agrippa1027/fuzzy-tab-search/main/docs/demo.mp4)

[Watch the 17-second Firefox demo (MP4)](https://raw.githubusercontent.com/agrippa1027/fuzzy-tab-search/main/docs/demo.mp4) · [View a still screenshot](store/01-tabs.png)

## Try it in Firefox

Use Node.js, pnpm 12.8.1 and Firefox 142 or later on desktop.

```sh
pnpm install --frozen-lockfile
pnpm run firefox
```

This builds the extension and runs Firefox with a temporary profile. Try `dl ag` to find the Daily Log sample, or `@dupes` to see the two copies of the Hubbamax palette. Open the picker on the Add-ons Manager to try the dedicated search tab used on restricted pages. It closes when you switch or dismiss.

For live development, run `pnpm run watch` in another terminal. The Firefox runner reloads the extension when the build changes. Refresh any page that still has an old picker open.

## Search

Type initials or short fragments in order. Each space-separated term must match the title or URL. For example, `gh pull` can match **GitHub** in the URL and **Pull** in the title. The picker favors consecutive letters and word starts, so `nvim` finds **Neovim** and `vsc` finds **Visual Studio Code**. Matching ignores case and common accents.

Use double quotes for a contiguous phrase like `"pull request"`. Ordinary words skip URL query parameters, so `firefox` won't match every search URL containing `?client=firefox`. To search parameters, quote the value or include the parameter name and equals sign, as in `client=firefox`.

With an empty search, press **←** or **→** to cycle through **All tabs**, **This window**, **Pinned**, **Audio** and **Duplicates**. Once you type, **←** switches filters only at the start of the text and **→** only at the end. Inside the text they move the cursor.

Combine the visible filters with any of these terms, such as `@here @pinned docs`.

| Filter      | Matches                                                 |
| ----------- | ------------------------------------------------------- |
| `@here`     | Tabs in this window                                     |
| `@pinned`   | Pinned tabs                                             |
| `@audio`    | Tabs playing audio                                      |
| `@muted`    | Muted tabs                                              |
| `@sleeping` | Unloaded tabs                                           |
| `@dupes`    | All copies of an identical, nonempty URL across windows |

## Reopen a page or paste a link

In **All tabs**, paste a web address and press **Enter**. The picker switches to an exact open tab or opens the link in a new tab in the same window. HTTP and HTTPS links work, including long URLs with query strings. A bare domain such as `example.org` uses HTTPS. If you type a dotted name that also matches a tab title, select **Open link** to visit the address.

To find pages you’ve closed, click **History off** or press **Ctrl + ,**. Confirm access in the temporary setup tab. The browser remembers your choice. After setup the picker opens over your current page, with history in an isolated extension frame. Pages that block the picker still use a temporary tab. Use the same control to turn history off.

Type `youtube` in **All tabs**. Matching open tabs appear first. Once you’ve entered at least two characters, the **History** section below them shows the best matches first. Ties go to the most recent visit. Use **↑ / ↓** or **PgUp / PgDn** to move between results and **Enter** to switch tabs or reopen a page. Move to a history result and press **Tab** at the end of the query to edit its URL first. **Ctrl Y** copies the selected URL.

Type `@history youtube` to see the same history matches without the open tabs. The picker keeps its height as you type.

History searches include older visits by title and URL, plus fuzzy matching on the 250 most recent pages. The picker skips URLs that are already open. Private windows, direct links, tab filters and site search never look up history.

## Search a site

In **All tabs**, type `you`, press **Tab** when YouTube appears, type a query and press **Enter**. The results open in a new tab in the same window. Pressing Enter before Tab still switches to the selected open tab.

Suggestions start after two letters. The built-in list includes Google, YouTube, Reddit, DuckDuckGo, Bing, Brave Search, GitHub, Wikipedia, Stack Overflow, Amazon and npm.

For another site, type a full domain such as `example.org`. The **via Google** label means the picker will use Google's `site:` filter. Site names come from the built-in list and typed domains. By default, the query stays on your device until you submit it.

### Online search suggestions

Online suggestions are off by default. Search and suggestion requests go directly to the selected search engine, site or its suggestion provider. They never pass through a service we run. Tab and history searches stay on your device.

Type a site prefix, press **Tab**, then click **Suggestions off**. In **Settings → Search suggestions**, check the sites you want. Changes save automatically. Reopen the picker and try `du` → **Tab** → `docker`.

| Prefix | Site           | Suggestions                              |
| ------ | -------------- | ---------------------------------------- |
| `goo`  | Google         | Search queries                           |
| `you`  | YouTube        | YouTube queries from Google              |
| `du`   | DuckDuckGo     | Search queries                           |
| `bi`   | Bing           | Search queries                           |
| `wi`   | Wikipedia      | English article titles                   |
| `np`   | npm            | Package names                            |
| `gi`   | GitHub         | Public repositories in `owner/repo` form |
| `st`   | Stack Overflow | Tags from Stack Exchange                 |

When suggestions are enabled for the selected site, its provider can receive what you type starting at two characters, even if you never press Enter. Google and YouTube share a browser permission but have separate switches. DuckDuckGo and Bing each request access to their own suggestion host. The other four need no extra site access.

Suggestions stay off in private windows, tab and history searches, and searches marked **via Google**. Brave Search, Amazon and Reddit still support ordinary search. If you previously turned on Google and YouTube suggestions, both stay on and the new sites start off.

Up to eight suggestions appear below your own query.

- **Enter** searches exactly what you typed unless you select a suggestion.
- **↓ / ↑** or **Ctrl N / Ctrl P** select a row. Press **Enter** or click a row to search.
- **Tab** at the end fills the selected suggestion for editing. With your own query selected, it fills the first suggestion.
- **Esc** returns to your previous tab search. Click **Suggestions on** to open settings and turn suggestions off.

You can always submit immediately. Searching still works if suggestions are slow or the provider limits requests. A selected suggestion becomes the search query for the chosen site.

## Keys

Press **?** with an empty search and choose **Settings & shortcuts** (Enter by default). You can also open the extension’s options from your browser. Select a shortcut, press the new keys, then choose **Save changes**. To swap two shortcuts, change both before saving. Use **Reset** for one action or **Reset all** for all shortcuts.

Choose **Change in browser** to change the shortcut that opens the picker. Your browser manages that shortcut separately. Picker shortcuts are saved on this device and take effect the next time you open the picker.

### Default shortcuts

| Key                               | Action                                                                                                              |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| ↑ / ↓ or Ctrl P / Ctrl N          | Move through results                                                                                                |
| Page Up / Page Down               | Move a page                                                                                                         |
| ← at the start / → at the end     | Cycle to the previous or next tab filter                                                                            |
| Enter                             | Switch to the selected tab, open a link or history result, or submit a site search                                  |
| Tab at the end of the query       | Accept the suggested site, fill in a history URL or complete a search suggestion                                    |
| Ctrl ,                            | Turn history suggestions on or off in regular windows                                                               |
| Ctrl S                            | Pin or unpin                                                                                                        |
| Ctrl M                            | Mute or unmute                                                                                                      |
| Ctrl Y                            | Copy the URL where clipboard access is available                                                                    |
| Ctrl X                            | Close the tab. Repeat within three seconds for a pinned or current tab. With text selected this cuts the selection. |
| Ctrl U                            | Clear the search and keep the selected filter                                                                       |
| ? with an empty search, or Ctrl / | Show shortcuts and search examples                                                                                  |
| Esc                               | Return from help or site search, or dismiss the picker. Backspace in an empty site search also goes back            |

On macOS, Ctrl means Control (⌃) and Meta means Command (⌘). You can always use ↑ and ↓ to move, Esc to go back, and ? with an empty search to open help. The toolbar button also opens the picker.

## Builds and checks

With Node.js and pnpm 12.8.1 installed, run these commands from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm run build
```

- In Firefox, open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on** and select `dist/firefox/manifest.json`. Firefox removes temporary add-ons on restart.
- In Chrome, enable **Developer mode** in `chrome://extensions`, choose **Load unpacked** and select `dist/chrome`.

### Development checks

- `pnpm run check` checks formatting, runs strict type checking and Node tests, builds both extensions and runs Firefox extension lint.
- `pnpm run format` applies Prettier to the source, scripts, tests and build configuration.
- `pnpm run smoke:firefox` launches a disposable headless Firefox profile. It tests shortcuts, focus restoration, switching windows, restricted pages, links, history, filters and all eight suggestion providers. It grants optional permissions in the test profile, serves sample suggestions locally and blocks outbound HTTPS.
- `pnpm run release` runs the checks and writes Firefox, Chrome and reviewer source ZIPs to `release/<version>/`. Install the `zip` and `unzip` command-line tools first.

The [GitHub Actions walkthrough](docs/releases.md) covers the checks on pull requests, downloading the ZIPs and submitting updates to either store. Pushes to `main` never submit an update.

Read the [privacy policy](PRIVACY.md) for details about tab access and local data handling.

## How it works

The picker is inspired by Telescope for Neovim and uses the Hubbamax colors and Maple Mono typography from [daily-log.nvim](https://github.com/agrippa1027/daily-log.nvim).

The extension uses `tabs` to read and manage open tabs. The toolbar button or keyboard command grants `activeTab` access and `scripting` injects the picker on demand. Only online suggestions request access to a specific host. There is no remote favicon loading, telemetry or extension-managed search history. Private and regular tab lists stay separate.

### Repository structure

| Directory                          | Responsibility                                                                                                                                      |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| [src/core](src/core)               | Query parsing, fuzzy matching, tab indexing, navigation, site URLs, shortcuts and history ranking. History reads use an injected API.               |
| [src/background](src/background)   | Register browser listeners, launch the picker, authorize history frames, stream tab snapshots and validate actions.                                 |
| [src/messaging](src/messaging)     | Define the messages shared across contexts, connect the picker and reconnect after worker suspension.                                               |
| [src/picker](src/picker)           | Mount the dialog in a page, an isolated frame or a standalone tab. The overlay separates events, rendering, virtualized lists and history controls. |
| [src/suggestions](src/suggestions) | Schedule and cache suggestions in the picker. Check consent and fetch predictions in the background.                                                |
| [src/options](src/options)         | Configure browser shortcuts, picker keys and access to online suggestions.                                                                          |
| [tests](tests)                     | Unit tests by feature and integration tests using isolated browser APIs.                                                                            |
| [scripts](scripts)                 | Development launcher, headless Firefox checks and release packaging.                                                                                |

The three browser entry points are `background/index.js`, `picker/index.js` and `options/index.js` under `src/`. The [build configuration](webpack.config.js) uses [the Firefox manifest](src/manifest.json) to generate a second manifest for Chrome's service worker. Both builds have zero runtime package dependencies.

The background registers listeners [synchronously](https://developer.chrome.com/docs/extensions/develop/migrate/to-service-workers#register-listeners-synchronously) so a suspended worker can wake up. It checks tab IDs and private-window boundaries before acting. The history frame must present a one-use token bound to the invoking tab.

The picker reuses matching suggestions immediately. It waits 40 ms for a search engine or 140 ms with a preview. Wikipedia, npm, Stack Overflow and GitHub wait 140, 200, 300 and 400 ms respectively. Requests start at least 200 ms apart. Only the latest edit is queued and each open picker keeps up to 32 replies in memory.

The background limits GitHub repository lookups to ten per rolling minute per background instance. Rate limits can still apply across devices sharing an IP address. The Google, YouTube, DuckDuckGo and Bing suggestion feeds are unofficial and can change independently of the extension.
