# Fuzzy Tab Search

## Summary

Find tabs and pages from your history, open links, or press Tab to search a site.

## Description

Press Ctrl + Shift + Space to search your open tabs across windows. Press Enter without typing to jump back to the tab you used last.

Remember only a few letters? Type them in order. Search titles and URLs together, put an exact phrase in quotes, or combine filters. For example, “@here @pinned docs” finds pinned documentation tabs in this window.

- Use Up and Down or Ctrl N and Ctrl P to move through results.
- Paste a web link and press Enter to open it. An exact match switches to the existing tab.
- Turn on optional history with Ctrl + comma. Scroll through closed pages below your open tabs, best matches first. Type “@history youtube” to search only closed pages.
- Choose a History result and press Enter to open it. Press Tab at the end of the query to edit its URL first.
- Type “you” or “goo” and press Tab to search YouTube or Google. Type your search and press Enter to open results in a new tab.
- Press Left Arrow at the start of the search or Right Arrow at the end to cycle through all tabs, the current window, pinned tabs, audio and duplicates.
- Type @dupes to find copies of the same URL. Choose which one to keep and close the others individually.
- Pin with Ctrl S, mute with Ctrl M, copy the selected URL with Ctrl Y or close the selected tab with Ctrl X.
- Choose suggestions per site in settings. Get query predictions for Google, YouTube, DuckDuckGo and Bing, article titles for Wikipedia, package names for npm, public repositories for GitHub and tags for Stack Overflow. Use Up and Down to choose a suggestion and press Tab to fill it for editing.
- Press ? in an empty search to see the shortcuts. Choose Settings & shortcuts to customize them.

The picker opens over your current page. A temporary extension tab handles history setup and pages that block the picker. On a Mac, the keyboard shortcut uses Control (⌃).

Tab search, history and site name suggestions run locally. Online suggestions are off by default. For sites you enable, the extension sends partial queries to the chosen suggestion provider as you type, including searches you never submit. Google supplies YouTube suggestions and Stack Exchange supplies Stack Overflow tags. This feature stays off in private windows. Submitting a site search opens the selected site with your query. For searches marked “via Google”, Google receives your query and the selected domain only when you submit. No account is required.

## Store details

- Category on Firefox Add-ons — Tabs
- Category on the Chrome Web Store — Workflow & Planning
- Language — English
- License — ISC, as declared in package.json
- Homepage — https://github.com/agrippa1027/fuzzy-tab-search
- Support — https://github.com/agrippa1027/fuzzy-tab-search/issues
- Privacy policy — https://github.com/agrippa1027/fuzzy-tab-search/blob/main/PRIVACY.md

## Chrome single purpose

Use a keyboard-driven picker to find and open tabs, visited pages, links and site searches.

## Permissions

- **tabs** lets the picker search the titles and URLs of open tabs across windows and identify duplicates. The picker also uses tab state and recency to filter and sort results.
- **activeTab** provides temporary access to the active page when the user invokes the keyboard shortcut or toolbar button.
- **scripting** loads the bundled picker in that page on demand.
- **storage** remembers your custom picker shortcuts and your site choices for online suggestions in this browser profile.
- **history** is optional. It lets the picker suggest previously visited web pages by title and URL in regular windows. Users can turn this off at any time.
- Optional site access lets the background request suggestions from `suggestqueries.google.com` (Google and YouTube), `ac.duckduckgo.com` (DuckDuckGo) and `api.bing.com` (Bing). Disabling the last site using each permission removes it. The public Wikipedia, npm, GitHub and Stack Exchange APIs accept anonymous requests without these permissions.

## Data handling

The picker processes tabs and optional history results on the device. It does not capture page contents or maintain a browsing log. It opens the chosen address when the user selects a link or history result. Site queries stay local until submitted unless the user opts into suggestions for the selected site. The extension sends partial queries directly to that site’s suggestion service over HTTPS without cookies, referrer, tab data or history results. Suggestions are held in memory while the picker is open. When the user chooses Copy URL, the extension writes the selected URL to the clipboard. It does not read the clipboard. There is no developer-operated data collection, sale of data, advertising, credit evaluation or remotely hosted code.

## Reviewer notes

No sign-in or test account is needed. Open two websites in separate windows, press Ctrl + Shift + Space, type part of the other page’s title and press Enter. Check that its window receives focus. Open two copies of a URL and enter @dupes to see both. The dedicated picker on restricted pages is intentional. The screenshots use sample tab data.

For Mozilla, the separate source archive includes a README with the exact build instructions. Webpack bundles local scripts, HTML and CSS. Compare dist/firefox/ with the unpacked Firefox upload.
