# Fuzzy Tab Search — a keyboard tab switcher for Firefox and Chrome

Press **Ctrl + Shift + Space** to search open tabs across windows by title or URL. Type a few letters like `gh pull` to find a GitHub pull request, or type `@dupes` to see duplicate tabs. Press **Enter** to switch to the selected tab.

To jump back to your previous tab, open the picker and press **Enter** without typing. Pinned tabs appear first, but the previous tab is already selected. On macOS, use the Control (⌃) key.

[Build for Chrome or Firefox](#builds-and-checks) · [Find duplicate tabs](https://www.afsal.lk/blog/find-duplicate-tabs) · [Keys](#keys) · [Privacy](PRIVACY.md)

[![Firefox demo showing a fuzzy search for nvim, pinning and switching to a tab, then finding and closing a duplicate](docs/demo.gif)](https://raw.githubusercontent.com/agrippa1027/fuzzy-tab-search/main/docs/demo.mp4)

[Watch the 17-second Firefox demo (MP4)](https://raw.githubusercontent.com/agrippa1027/fuzzy-tab-search/main/docs/demo.mp4) · [View a still screenshot](store/01-tabs.png)

## Try it in Firefox

Use Node.js, pnpm 12.8.1 and a desktop installation of Firefox.

```sh
pnpm install --frozen-lockfile
pnpm run firefox
```

This builds the extension and runs Firefox with a temporary profile. Try `dl ag` to find the Daily Log sample, or `@dupes` to see the two copies of the Hubbamax palette. Open the picker on the Add-ons Manager to try the dedicated search tab used on restricted pages. It closes when you switch or dismiss.

For live development, run `pnpm run watch` in another terminal. The Firefox runner reloads the extension when the build changes. Refresh any page that still has an old picker open.

## Search

Type initials or short fragments in order. Each space-separated term must match the title or URL. For example, `gh pull` can match **GitHub** in the URL and **Pull** in the title. The picker favors consecutive letters and word starts, so `nvim` finds **Neovim** and `vsc` finds **Visual Studio Code**. Matching ignores case and common accents.

Use double quotes for a contiguous phrase like `"pull request"`. Ordinary words skip URL query parameters, so `firefox` won't match every search URL containing `?client=firefox`. To search parameters, quote the value or include the parameter name and equals sign, as in `client=firefox`.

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

Type `youtube` in **All tabs**. Matching open tabs appear first. Once you’ve entered at least two characters, the **History** section below them shows the best matches first. Ties go to the most recent visit. Use **↑ / ↓** or **PgUp / PgDn** to move between results and **Enter** to switch tabs or reopen a page. Press **→** at the end of the query to edit the selected history URL first. **Ctrl Y** copies the selected URL.

Type `@history youtube` to see the same history matches without the open tabs. The picker keeps its height as you type.

History searches include older visits by title and URL, plus fuzzy matching on the 250 most recent pages. The picker skips URLs that are already open. Private windows, direct links, tab filters and site search never look up history.

## Search a site

In **All tabs**, type `you`, press **Tab** when YouTube appears, type a query and press **Enter**. The results open in a new tab in the same window. Pressing Enter before Tab still switches to the selected open tab.

Suggestions start after two letters. The built-in list includes Google, YouTube, Reddit, DuckDuckGo, Bing, Brave Search, GitHub, Wikipedia, Stack Overflow, Amazon and npm.

For another site, type a full domain such as `example.org`. The **via Google** label means the picker will use Google's `site:` filter. Site suggestions come from the built-in list and typed domains. Only submitting a search sends the query to the named destination.

## Keys

Press **?** with an empty search and choose **Edit shortcuts** (Enter by default). You can also open the extension’s options from your browser. Select a shortcut, press the new keys, then choose **Save changes**. To swap two shortcuts, change both before saving. Use **Reset** for one action or **Reset all** for the whole picker.

Choose **Change in browser** to change the shortcut that opens the picker. Your browser manages that shortcut separately. Picker shortcuts are saved on this device and take effect the next time you open the picker.

### Default shortcuts

| Key                               | Action                                                                                                              |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| ↑ / ↓ or Ctrl P / Ctrl N          | Move through results                                                                                                |
| Page Up / Page Down               | Move a page                                                                                                         |
| Tab / Shift Tab                   | Tab accepts a suggested site when shown. Otherwise, cycle filters forward or backward                               |
| Enter                             | Switch to the selected tab, open a link or history result, or submit a site search                                 |
| → at the end of the query         | Fill in the selected history URL for editing                                                                       |
| Ctrl ,                            | Turn history suggestions on or off in regular windows                                                              |
| Ctrl S                            | Pin or unpin                                                                                                        |
| Ctrl M                            | Mute or unmute                                                                                                      |
| Ctrl Y                            | Copy the URL where clipboard access is available                                                                    |
| Ctrl X                            | Close the tab. Repeat within three seconds for a pinned or current tab. With text selected this cuts the selection. |
| Ctrl U                            | Clear the search and keep the selected filter                                                                       |
| ? with an empty search, or Ctrl / | Show shortcuts and search examples                                                                                  |
| Esc                               | Return from help or site search, or dismiss the picker. Backspace in an empty site search also goes back              |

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

- `pnpm run check` runs strict type checking, Node tests, both builds and Firefox extension lint.
- `pnpm run smoke:firefox` launches a disposable headless Firefox profile. It tests the browser shortcut, editing and resetting picker shortcuts, focus restoration, switching between windows, restricted pages, opening links, history autocomplete, filter cycling and YouTube search. It grants the optional permission in the test profile and blocks outbound HTTPS locally.
- `pnpm run release` runs the checks and writes Firefox, Chrome and reviewer source ZIPs to `release/<version>/`. Install the `zip` and `unzip` command-line tools first.

Read the [privacy policy](PRIVACY.md) for details about tab access and local data handling.

## How it works

The picker is inspired by Telescope for Neovim and uses the Hubbamax colors and Maple Mono typography from [daily-log.nvim](https://github.com/agrippa1027/daily-log.nvim).

The extension uses `tabs` to read and manage open tabs. The toolbar button or keyboard command grants `activeTab` access and `scripting` injects the picker on demand. There is no persistent site access, remote favicon loading, telemetry or extension-managed search history. Private and regular tab lists stay separate.

- `src/background.js` targets stable tab IDs and subscribes to tab changes while the picker is open.
- `src/messages.js` handles the connection and action responses. `src/index.js` mounts the same UI in the page or in a fallback extension tab.
- `src/search.js` indexes each tab snapshot once. `src/navigation.js` keeps the selected tab stable as other tabs move or close.
- `src/history.js` filters visits with the tab matcher, keeps the newest matching visit per URL and discards stale replies as the query changes.
- `src/history-frame.js` mounts an extension frame on regular pages. The background checks the invoking tab and a one-use token before sending matched visits to the frame.
- `src/sites.js` validates web links, matches site prefixes against the built-in list and builds search URLs.
- `src/components/` renders a native modal dialog in a single closed shadow root. The list keeps only nearby rows and the active option mounted.
- `src/manifest.json` is the Firefox source. Webpack generates a separate Chrome service worker manifest. Both builds have zero runtime package dependencies.
