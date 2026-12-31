# Fuzzy Tab Search privacy policy

Fuzzy Tab Search helps you find and manage tabs, reopen visited pages, open links and search sites. Tab matching, history and site name suggestions run on your device. Online search suggestions are optional and off by default. The extension has no account system or server.

## What the extension uses

When you open the picker, the extension asks your browser for open tabs. It uses their titles, URLs, tab and window identifiers, positions, last access times and status (active, pinned, playing audio, muted or unloaded) to display, sort and filter results. It uses the text you type in the picker to match tabs. It separates private and regular tabs.

The extension uses temporary access to the active page to display the picker. It does not search the contents of web pages. On pages where the browser blocks the picker, it opens a temporary extension tab instead.

History suggestions are off by default. When you turn them on from a website, a temporary extension tab asks for permission. After setup, the picker opens over the current page in an isolated extension frame. In All tabs, it searches history after you enter at least two characters, even when open tabs match. Direct links, tab filters and site searches skip these suggestions. You can also type `@history` followed by at least two characters to search closed pages only.

The picker uses page titles, URLs and last visit times to suggest pages. It also checks up to 250 recent pages for fuzzy matches. The extension processes visits in its background process or temporary extension tab. Only the extension picker receives history results. The extension never searches history in private windows and never edits or deletes your visits. Click **History on** or use the history shortcut (default **Ctrl + ,**) to revoke access.

Site suggestions use a built-in list and the domain you type, independently of history.

### Optional Google and YouTube search suggestions

If you turn on **Google and YouTube search suggestions** in settings and allow access to `suggestqueries.google.com`, the picker sends partial queries to Google for both services. Requests can start while you are still typing, once you select Google or YouTube and enter at least two characters. Google can receive text you later change, delete or never submit, including pasted text. Google's [privacy policy](https://policies.google.com/privacy) applies.

Requests go directly to Google over HTTPS without cookies or a page referrer. Google receives your IP address, the query and the request parameters for the selected service. The extension does not include tab data or history results in these requests. It skips online suggestions in private windows, tab and history searches, other site searches and searches marked **via Google**.

The picker keeps up to 32 sets of suggestions in memory until you close it or disable suggestions. Uncheck the setting at any time to stop requests, clear these suggestions and remove the optional site permission.

## What happens to that information

The extension uses local browser storage to remember the picker shortcuts you change and whether you enabled online suggestions. These preferences stay in this browser profile. Saving **Reset all** removes shortcut overrides. The browser manages the shortcut that opens the picker.

The extension keeps its working list, suggestions and search text in memory while the picker is open. When you enable history from a web page, the extension holds your current query in memory for up to 15 seconds to pass it to the temporary picker. It does not save its own history, send data to the developer, sell data, or use analytics or advertising.

Pasting a link in **All tabs** or filling a history URL stays local. When you open a link or a history result, the browser visits that address and the destination receives the normal page request.

Typing a site name and accepting it with **Tab** stay local. When you submit a site search or click a suggested query, your browser opens the selected site's results page with that query. When the picker says **via Google**, the browser sends the chosen domain and query to Google for a site-restricted search. The destination's privacy policy applies, and your browser may record the results URL in its history.

When you choose a tab action, your browser switches, pins, mutes or closes that tab as requested. When you choose **Copy URL**, the extension writes the selected address to your system clipboard. It never reads the clipboard. Your browser and operating system control any history or synchronization of browser actions and clipboard contents.

## Limited use

Fuzzy Tab Search uses tab information, optional history data and search text only to help you find and manage tabs, reopen pages and launch searches you choose. Its use and handling of this data follow the Chrome Web Store User Data Policy, including the [Limited Use requirements](https://developer.chrome.com/docs/webstore/program-policies/limited-use). The extension does not use data for advertising, profiling, credit decisions or lending.

## Questions

Contact the maintainer through [the project’s issue tracker](https://github.com/agrippa1027/fuzzy-tab-search/issues). Issues are public. Please leave out private URLs, tab titles and other personal information.
