# Fuzzy Tab Search

## Summary

Search tabs and history locally, open links, or press Tab to search a site. Turn on online suggestions per site.

## Description

Press Ctrl + Shift + Space to find a tab in any window. Type a few letters from its title or URL, then press Enter to switch. Press Enter without typing to jump back to your previous tab.

Tab searches, optional history searches and site name matching happen on your device. Online suggestions are off by default. Search and suggestion requests go directly to the search engine, site or suggestion provider you choose. They never pass through a service we run. We never receive your queries, tabs or history.

Find and manage tabs

- Type letters in order, put an exact phrase in quotes or combine filters. Try “@here @pinned docs” to find pinned documentation tabs in this window.
- Use Up and Down or Ctrl N and Ctrl P to move through results. Press Left at the start of the query or Right at the end to cycle through filters.
- Type @dupes to find copies of the same URL. Close individual tabs with Ctrl X, pin with Ctrl S, mute with Ctrl M or copy a URL with Ctrl Y.
- Paste a link and press Enter to open it or switch to an exact match.
- Press Ctrl + comma to turn history on or off. Type “@history youtube” to find closed pages. Press Enter to reopen one or Tab at the end of your query to edit its URL first.

Search a site

Type “you”, press Tab to choose YouTube, then type a search and press Enter. Your browser opens the selected site with your query. For searches marked “via Google”, Google receives the domain and query only when you submit.

For online suggestions, choose individual sites in Settings → Search suggestions. Once you select an enabled site and type at least two characters, its provider can receive partial queries, including text you never submit. Suggestion requests use HTTPS and omit cookies, page referrers, tab data and history results. Online suggestions are always off in private windows.

Google supplies predictions for Google and YouTube. DuckDuckGo and Bing supply their own. You can also get article titles from Wikipedia, package names from npm, public repositories from GitHub and Stack Overflow tags from Stack Exchange. Use Up and Down to pick a suggestion, then Tab to edit it or Enter to search.

Press ? in an empty search and choose Settings & shortcuts to customize the picker. On a Mac, use Control (⌃). The picker opens over the current page or in a temporary tab for history setup and pages that block the picker. No account is required.

## Release notes for 1.3.0

Choose online suggestions for eight sites in Settings → Search suggestions. They are off by default and unavailable in private windows. When you select an enabled site, partial queries of two or more characters go directly to its search engine or suggestion provider, even if you never submit. We never receive these requests. Tab and history searches stay local.

Use Left and Right at the edges of your query to change filters. Press Tab to complete a site name, suggestion or history URL.

## Store details

- Category on Firefox Add-ons — Tabs
- Category on the Chrome Web Store — Workflow & Planning
- Language — English
- License — ISC, as declared in package.json
- Homepage — https://github.com/agrippa1027/fuzzy-tab-search
- Support — https://github.com/agrippa1027/fuzzy-tab-search/issues
- Privacy policy — https://github.com/agrippa1027/fuzzy-tab-search/blob/main/PRIVACY.md

## Chrome single purpose

Find and open tabs, visited pages, links and site searches from one keyboard picker with optional per-site search suggestions.

## Permissions

- **tabs** lets the picker search the titles and URLs of open tabs across windows and identify duplicates. The picker also uses tab state and recency to filter and sort results.
- **activeTab** provides temporary access to the active page when the user invokes the keyboard shortcut or toolbar button.
- **scripting** loads the bundled picker in that page on demand.
- **storage** remembers your custom picker shortcuts and your site choices for online suggestions in this browser profile.
- **history** is optional. It lets the picker suggest previously visited web pages by title and URL in regular windows. Users can turn this off at any time.
- **Optional host permissions** let the extension fetch suggestions directly from suggestqueries.google.com (Google and YouTube), ac.duckduckgo.com (DuckDuckGo) and api.bing.com (Bing) only after per-site opt-in. Turning off the last site using a permission removes it. Wikipedia, npm, GitHub and Stack Exchange allow direct requests without host permissions and still require per-site opt-in. No requests go to developer-operated services.

## Data handling

The picker processes tabs and optional history results on the device. It does not capture page contents or maintain a browsing log. It opens the chosen address when the user selects a link or history result. Site queries stay local until submitted unless the user opts into suggestions for the selected site. The extension sends partial queries directly to that site’s suggestion service over HTTPS without cookies, referrer, tab data or history results. Suggestions are held in memory while the picker is open. When the user chooses Copy URL, the extension writes the selected URL to the clipboard. It does not read the clipboard. There is no developer-operated data collection, sale of data, advertising, credit evaluation or remotely hosted code.

## Reviewer notes

No sign-in or test account is needed. Open two websites in separate windows, press Ctrl + Shift + Space, type part of the other page’s title and press Enter. Check that its window receives focus. Open two copies of a URL and enter @dupes to see both. The dedicated picker on restricted pages is intentional. The screenshots use sample tab data.

In a regular window, type “du”, press Tab and type “docker”. No suggestion request runs by default. Click Suggestions off, enable DuckDuckGo and grant its optional host permission. Reopen the picker and repeat. The background sends partial queries directly to ac.duckduckgo.com over HTTPS starting at two characters. Uncheck DuckDuckGo to stop requests. No data goes to the developer. The extension does not change the browser’s default search engine or intercept address bar searches.

For Mozilla, the separate source archive includes a README with the exact build instructions. Webpack bundles local scripts, HTML and CSS. Compare dist/firefox/ with the unpacked Firefox upload.
