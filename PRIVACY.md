# Fuzzy Tab Search privacy policy

Fuzzy Tab Search matches tabs, searches history and suggests site names on your device. Online search suggestions are off by default. Your browser sends searches and any enabled suggestion requests directly to the selected search engine, website or its suggestion provider. No requests go to servers run by the developer. We never receive your queries, tab data or browsing history.

## What the extension uses

When you open the picker, the extension asks your browser for open tabs. It uses their titles, URLs, tab and window identifiers, positions, last access times and status (active, pinned, playing audio, muted or unloaded) to display, sort and filter results. It uses the text you type in the picker to match tabs. It separates private and regular tabs.

The extension uses temporary access to the active page to display the picker. It does not search the contents of web pages. On pages where the browser blocks the picker, it opens a temporary extension tab instead.

History suggestions are off by default. When you turn them on from a website, a temporary extension tab asks for permission. After setup, the picker opens over the current page in an isolated extension frame. In All tabs, it searches history after you enter at least two characters, even when open tabs match. Direct links, tab filters and site searches skip these suggestions. You can also type `@history` followed by at least two characters to search closed pages only.

The picker uses page titles, URLs and last visit times to suggest pages. It also checks up to 250 recent pages for fuzzy matches. The extension processes visits in its background process or temporary extension tab. Only the extension picker receives history results. The extension never searches history in private windows and never edits or deletes your visits. Click **History on** or use the history shortcut (default **Ctrl + ,**) to revoke access.

Site suggestions use a built-in list and the domain you type, independently of history.

### Optional online search suggestions

In **Settings → Search suggestions**, you can enable each site separately. After you select an enabled site and enter at least two characters, the picker can send partial queries as you type, including text you paste, change, delete or never submit. Only the suggestion service for the chosen site receives the request. Its privacy policy applies.

| Selected site     | Service receiving the query              | Suggestions                          |
| ----------------- | ---------------------------------------- | ------------------------------------ |
| Google or YouTube | Google (`suggestqueries.google.com`)     | Search queries for the selected site |
| DuckDuckGo        | DuckDuckGo (`ac.duckduckgo.com`)         | Search queries                       |
| Bing              | Microsoft (`api.bing.com`)               | Search queries                       |
| Wikipedia         | Wikimedia (`en.wikipedia.org`)           | English article titles               |
| npm               | npm (`registry.npmjs.org`)               | Package names                        |
| GitHub            | GitHub (`api.github.com`)                | Public repository names              |
| Stack Overflow    | Stack Exchange (`api.stackexchange.com`) | Tags                                 |

Requests go directly to the service over HTTPS without cookies or a page referrer. The service receives your IP address, the query and the request parameters. The extension does not include tab data or history results. It skips online suggestions in private windows, tab and history searches, unsupported sites and searches marked **via Google**.

Uncheck a site to stop its suggestion requests. DuckDuckGo and Bing each use an optional browser permission for their suggestion host. Google and YouTube share one permission, removed when both are off. The other services accept anonymous requests without additional site access.

The picker keeps up to 32 sets of suggestions in memory until it closes or suggestions are disabled. To respect provider limits, the background may retain request times and retry deadlines in memory after the picker closes. These limits contain no search text or suggestions.

## What happens to that information

The extension uses local browser storage to remember the picker shortcuts you change and which sites you enabled for online suggestions. These preferences stay in this browser profile. Saving **Reset all** removes shortcut overrides. The browser manages the shortcut that opens the picker.

The extension keeps its working list, suggestions and search text in memory while the picker is open. When you enable history from a web page, the extension holds your current query in memory for up to 15 seconds to pass it to the temporary picker. It does not save its own history, send data to the developer, sell data, or use analytics or advertising.

Pasting a link in **All tabs** or filling a history URL stays local. When you open a link or a history result, the browser visits that address and the destination receives the normal page request.

Typing a site name and accepting it with **Tab** stay local. When you submit a site search or click a suggested query, your browser opens the selected site's results page with that query. When the picker says **via Google**, the browser sends the chosen domain and query to Google for a site-restricted search. The destination's privacy policy applies, and your browser may record the results URL in its history.

When you choose a tab action, your browser switches, pins, mutes or closes that tab as requested. When you choose **Copy URL**, the extension writes the selected address to your system clipboard. It never reads the clipboard. Your browser and operating system control any history or synchronization of browser actions and clipboard contents.

## Limited use

Fuzzy Tab Search uses tab information, optional history data and search text only to help you find and manage tabs, reopen pages and launch searches you choose. Its use and handling of this data follow the Chrome Web Store User Data Policy, including the [Limited Use requirements](https://developer.chrome.com/docs/webstore/program-policies/limited-use). The extension does not use data for advertising, profiling, credit decisions or lending.

## Questions

Contact the maintainer through [the project’s issue tracker](https://github.com/agrippa1027/fuzzy-tab-search/issues). Issues are public. Please leave out private URLs, tab titles and other personal information.
