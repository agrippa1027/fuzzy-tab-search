# Fuzzy Tab Search

## Summary

Find tabs and pages from your history, open links, or press Tab to search a site.

## Description

Press Ctrl + Shift + Space to search your open tabs across windows. Press Enter without typing to jump back to the tab you used last.

Remember only a few letters? Type them in order. Search titles and URLs together, put an exact phrase in quotes, or combine filters. For example, “@here @pinned docs” finds pinned documentation tabs in this window.

- Use the arrow keys or Ctrl N and Ctrl P to move through results.
- Paste a web link and press Enter to open it. An exact match switches to the existing tab.
- Turn on optional history with Ctrl + comma. Scroll through matching closed pages below your open tabs, newest visit first. Type “@history youtube” to search only closed pages.
- Choose a History result and press Enter to open it. Press Right Arrow at the end of the query to edit its URL first.
- Type “you” or “goo” and press Tab to search YouTube or Google. Type your search and press Enter to open results in a new tab.
- With no site suggestion, press Tab to cycle through all tabs, the current window, pinned tabs, audio and duplicates.
- Type @dupes to find copies of the same URL. Choose which one to keep and close the others individually.
- Pin with Ctrl S, mute with Ctrl M, copy the selected URL with Ctrl Y or close the selected tab with Ctrl X.
- Press ? in an empty search to see the shortcuts. Choose Edit shortcuts to customize them.

The picker opens over your current page. A temporary extension tab handles history setup and pages that block the picker. On a Mac, the keyboard shortcut uses Control (⌃).

Tab search and site suggestions run locally. Site suggestions use a built-in list and domains you type. Submitting a site search opens the selected site with your query. For suggestions marked “via Google”, Google receives your query and the selected domain. No account is required.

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
- **scripting** loads the bundled picker in that page on demand. No persistent host permissions are requested.
- **storage** remembers your custom picker shortcuts in this browser profile.
- **history** is optional. It lets the picker suggest previously visited web pages by title and URL in regular windows. Users can turn this off at any time.

## Data handling

The picker processes tabs, search text and optional history results on the device. It does not capture page contents or maintain a browsing log. It opens the chosen address when the user selects a link or history result, and sends a site query only when submitted. When the user chooses Copy URL, the extension writes the selected URL to the clipboard. It does not read the clipboard. There is no developer-operated data collection, sale of data, advertising, credit evaluation or remotely hosted code.

## Reviewer notes

No sign-in or test account is needed. Open two websites in separate windows, press Ctrl + Shift + Space, type part of the other page’s title and press Enter. Check that its window receives focus. Open two copies of a URL and enter @dupes to see both. The dedicated picker on restricted pages is intentional. The screenshots use sample tab data.

For Mozilla, the separate source archive includes a README with the exact build instructions. Webpack bundles local scripts, HTML and CSS. Compare dist/firefox/ with the unpacked Firefox upload.
