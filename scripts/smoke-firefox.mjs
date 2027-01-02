// Run with pnpm run smoke:firefox. One fresh profile ties these scenarios together.
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { waitFor, withFirefox } from "./smoke/firefox.mjs";
import { withFixtures } from "./smoke/fixtures.mjs";
import { Key, PickerDriver } from "./smoke/picker.mjs";

const suggestionsButton = 'footer [data-action="suggestions"]';
const selectedSuggestion =
  "#site-suggestions [role=option][aria-selected=true]";

async function checkFallback(ui, query, expectedTab) {
  await ui.toggle();
  const picker = await ui.newTab("restricted-page fallback");
  await ui.waitForPickerFocus();
  // Firefox can report focus before the new tab accepts keyboard input.
  await ui.call("WebDriver:ExecuteAsyncScript", {
    script:
      "requestAnimationFrame(() => requestAnimationFrame(() => arguments[0](true)))",
    args: [],
  });
  await ui.type(query);
  await ui.dismissWith(query ? Key.enter : Key.escape);
  await waitFor(
    "temporary picker closing",
    async () => !(await ui.windows()).includes(picker),
  );
  await ui.switchTo(expectedTab, false);
  await ui.call("WebDriver:ReleaseActions");
  await ui.waitForFocus("correct tab after fallback");
}

async function checkTabSwitching(ui) {
  const { target, decoy } = await ui.openWorkspace();
  await ui.read("document.querySelector('input').focus()");
  await ui.toggle();
  await ui.find(".row");
  // Without a completion, Tab keeps both the filter and input focus.
  await ui.keys(Key.tab);
  await ui.find('[data-scope=""][aria-pressed=true]');
  await ui.keys(Key.shift, Key.tab);
  await ui.find('[data-scope=""][aria-pressed=true]');
  await ui.keys(Key.left);
  await ui.find('[data-scope="@dupes"][aria-pressed=true]');
  await ui.keys(Key.right);
  await ui.find('[data-scope=""][aria-pressed=true]');
  await ui.keys(Key.escape);
  await ui.waitForPage("document.activeElement.id === 'seed'");

  await ui.toggle();
  await ui.waitForPickerFocus();
  await ui.type("znzbr");
  await ui.keys(Key.enter);
  await ui.switchTo(target, false);
  await ui.waitForFocus("switch to the fuzzy match");
  await ui.navigate("about:addons");
  await checkFallback(ui, "", target);
  await checkFallback(ui, "dcy", decoy);

  // Enter still switches to the matching open tab before accepting a site.
  await ui.toggle();
  await ui.waitForPickerFocus();
  await ui.type("you");
  await ui.find("#suggestion:not([hidden])");
  await ui.keys(Key.right);
  await ui.find('[data-scope="@here"][aria-pressed=true]');
  await ui.find("#suggestion[hidden]");
  // Move through the text before crossing the left edge to return to All tabs.
  for (let i = 0; i < 3; i++) await ui.keys(Key.left);
  await ui.find('[data-scope="@here"][aria-pressed=true]');
  await ui.keys(Key.left);
  await ui.find("#suggestion:not([hidden])");
  await ui.keys(Key.enter);
  await ui.switchTo(ui.first, false);
  await ui.waitForFocus("switch to the existing tab");
}

async function switchToOptions(ui) {
  await ui.newTab("extension settings");
  await ui.waitForPage(
    "document.querySelector('button#history') && document.hasFocus()",
  );
}

async function saveOptions(ui) {
  await ui.read("document.querySelector('#save').click()");
  await ui.waitForPage(
    "document.querySelector('#status').textContent.includes('Saved')",
  );
  await ui.closeAndReturn();
}

async function openOptionsFromHelp(ui) {
  await ui.toggle();
  await ui.find(".row");
  await ui.keys(Key.ctrl, "/");
  await ui.find(".help-open");
  await ui.keys(Key.enter);
  await switchToOptions(ui);
}

const siteExamples = [
  ["duckduckgo.com", "du", "docker desktop"],
  ["bing.com", "bi", "docker hub"],
  ["wikipedia.org", "wi", "Docker (software)"],
  ["npmjs.com", "np", "docker-compose"],
  ["github.com", "git", "example/docker"],
  ["stackoverflow.com", "st", "dockerfile"],
];

async function toggleSuggestions(ui, host, enabled) {
  const field = `document.querySelector('#online-suggestions input[value="${host}"]:enabled')`;
  const waitForSetting = (checked) =>
    ui.waitForPage(`${field}?.checked === ${checked}`);
  await waitForSetting(!enabled);
  await ui.read(`${field}.focus()`);
  await ui.keys(Key.space); // A trusted Space authorizes the optional host.
  await waitForSetting(enabled);
}

async function openGoogle(ui) {
  await ui.toggle();
  await ui.find(".row");
  await ui.type("goo");
  await ui.keys(Key.tab);
}

async function checkOptInAndShortcuts(ui, suggestionQueries) {
  // Search terms must stay local until the user explicitly enables suggestions.
  await openGoogle(ui);
  const settings = await ui.find(suggestionsButton + ":not([hidden])");
  assert.equal(
    await ui.call("WebDriver:GetElementText", { id: settings }),
    "Suggestions off",
  );
  await ui.type("private");
  await delay(300); // Wait beyond the debounce window.
  assert.deepEqual(suggestionQueries, []);
  await ui.call("WebDriver:ElementClick", { id: settings });
  await switchToOptions(ui);
  await ui.waitForPage(
    "document.getElementById('launcher').textContent === 'Ctrl Shift Space'",
  );
  await toggleSuggestions(ui, "google.com", true);
  await toggleSuggestions(ui, "youtube.com", true);
  for (const [host] of siteExamples) await toggleSuggestions(ui, host, true);

  // Check duplicate rejection and use the new binding on the page, the
  // standalone setup tab and the embedded history picker.
  await ui.read("document.querySelector('button#history').click()");
  await ui.keys(Key.ctrl, "u");
  assert.ok(await ui.read("document.querySelector('#save').disabled"));
  assert.ok(
    await ui.read("document.querySelector('#clear').ariaInvalid === 'true'"),
  );
  await ui.read("document.querySelector('button#history').click()");
  await ui.keys(Key.ctrl, "j");
  await saveOptions(ui);
}

async function checkHistorySetup(ui, video) {
  // Visit a local video stand-in via a direct link, then close its tab.
  await ui.toggle();
  await ui.waitForPickerFocus();
  await ui.type(video);
  await ui.keys(Key.enter);
  await ui.newTab("direct link");
  await ui.waitForPage("document.title === 'Orchid Terrace - YouTube'");
  await ui.closeAndReturn();

  await ui.toggle();
  await ui.waitForPickerFocus();
  await ui.type("orchid");
  await ui.find('nav .history[title*="Ctrl J"]');
  await ui.keys(Key.ctrl, "j");
  const setup = await ui.newTab("history setup");
  await ui.find(".setup:not([hidden])");
  await ui.find('nav .history[title*="Ctrl J"]');
  await ui.keys(Key.enter);
  await ui.find(
    '.row[aria-selected=true][aria-label*="Orchid Terrace"][aria-label*="History"]',
  );
  // Cycle through the filters, where history never appears.
  await ui.keys(Key.right);
  await ui.find('[data-scope="@here"][aria-pressed=true]');
  await ui.find(".empty:not([hidden])");
  for (const scope of ["@pinned", "@audio", "@dupes", ""]) {
    await ui.keys(Key.right);
    await ui.find(`[data-scope="${scope}"][aria-pressed=true]`);
  }
  await ui.find('.row[aria-selected=true][aria-label*="History"]');
  // Edit the filled address to verify that Tab completed the URL.
  await ui.keys(Key.tab);
  await ui.keys("7");
  await ui.keys(Key.enter);
  await waitFor(
    "setup picker closing",
    async () => !(await ui.windows()).includes(setup),
  );
  await ui.newTab("completed history link");
  await ui.waitForURL(video + "7");
  await ui.closeAndReturn();
}

async function openHistoryOverlay(ui) {
  await ui.toggle();
  await ui.find("iframe");
  assert.equal((await ui.windows()).length, ui.initialTabs.length);
  assert.equal(await ui.call("WebDriver:GetCurrentURL"), ui.origin + "/origin");
  await ui.call("WebDriver:SwitchToFrame", { id: 0 });
  await ui.find(".history[aria-pressed=true]");
}

async function checkHistoryResults(ui, video) {
  // Dismissing the embedded picker should restore the page's focused input.
  await ui.read("document.querySelector('input').focus()");
  await openHistoryOverlay(ui);
  await ui.dismissWith(Key.escape);
  await ui.switchTo(ui.first);
  await ui.call("WebDriver:ReleaseActions");
  await ui.waitForPage(
    "document.activeElement.id === 'seed' && !document.querySelector('[data-fuzzy-tab-search]')",
  );
  // The older title should beat a recent URL substring. A browser's client
  // parameter should never turn the unrelated dashboard into a match.
  await ui.open("developers/");
  await ui.navigate(ui.origin + "/github/firefox");
  await ui.navigate(ui.origin + "/dashboard?client=firefox-b-d");
  await ui.closeAndReturn();
  await openHistoryOverlay(ui);
  await ui.type("firefox hub");
  await ui.find(
    '.history-group .row[aria-selected=true][aria-setsize="2"][aria-label*="Developer Hub"]',
  );
  await ui.keys(Key.ctrl, "u");
  await ui.type("firefox dash");
  const empty = await ui.find(".empty:not([hidden]) strong");
  await waitFor(
    "no incidental history matches",
    async () =>
      (await ui.call("WebDriver:GetElementText", { id: empty })) ===
      "No matches",
  );
  await ui.keys(Key.ctrl, "u");
  await ui.type("orchid");
  await ui.find('.row[aria-selected=true][aria-label*="Orchid Terrace"]');
  await ui.dismissWith(Key.enter);
  await ui.switchTo(ui.first, false);
  await ui.newTab("closed page");
  await ui.waitForURL(video);
  await ui.closeAndReturn();
}

async function checkHistoryList(ui) {
  // Force the history section to span several pages of the virtual list.
  const playlistSize = 30;
  const videoCount = playlistSize + 1; // Also includes Orchid Terrace.
  await ui.open("playlist/0");
  for (let i = 1; i < playlistSize; i++) {
    await ui.navigate(ui.origin + "/playlist/" + i);
    await ui.waitForPage("document.title.startsWith('Terracotta')");
  }
  await ui.closeAndReturn();
  await openHistoryOverlay(ui);

  const dialog = await ui.find("dialog");
  const bounds = () => ui.call("WebDriver:GetElementRect", { id: dialog });
  const initial = await bounds();
  const selectedTab = '[aria-label="Open tabs"] .row[aria-selected=true]';
  await ui.type("youtube");
  const heading = await ui.rect(
    ".history-group:not([hidden]) #history-heading",
  );
  const openTab = await ui.rect(
    selectedTab + '[aria-setsize="1"][aria-label*="YouTube test tab"]',
  );
  const closedPage = await ui.rect(
    `.history-group .row[aria-posinset="1"][aria-setsize="${videoCount}"][aria-label*="History"]`,
  );
  assert.ok(openTab.y + openTab.height <= heading.y);
  assert.ok(heading.y + heading.height <= closedPage.y);
  await ui.keys(Key.down); // Down skips the divider and selects the first closed page.
  await ui.find('.history-group .row[aria-selected=true][aria-posinset="1"]');
  await ui.find("#suggestion[hidden]");
  await ui.find('.keys [data-action="complete"]:not([hidden])');
  await ui.keys(Key.up);
  await ui.find(selectedTab);
  await ui.find("#suggestion:not([hidden])");
  await ui.find('.keys [data-action="complete"][hidden]');
  // Scroll the combined list without changing the keyboard selection.
  const list = await ui.rect(".list");
  await ui.scroll(list, 2000);
  const lastRow = `.history-group .row[aria-posinset="${videoCount}"]`;
  await waitFor("last history result in view", async () => {
    const last = await ui.rect(lastRow);
    return last.y + last.height <= list.y + list.height;
  });
  assert.equal((await ui.rect("#history-heading")).y, list.y);
  await ui.find(selectedTab);
  await ui.keys(Key.up);
  await ui.find(lastRow + "[aria-selected=true]");
  await ui.keys(Key.down);
  assert.equal((await ui.rect(selectedTab)).y, list.y);
  assert.deepEqual(await bounds(), initial);
  for (const [query, count] of [
    ["terracotta", playlistSize],
    ["@history youtube", videoCount],
  ]) {
    await ui.keys(Key.ctrl, "u");
    await ui.type(query);
    await ui.find(`.history-group .row[aria-setsize="${count}"]`);
    assert.deepEqual(await bounds(), initial);
  }
  await ui.keys(Key.up); // Up wraps to the last result and scrolls the list.
  const last = await ui.rect(lastRow + "[aria-selected=true]");
  assert.equal((await ui.rect("#history-heading")).y, list.y);
  assert.ok(last.y + last.height <= list.y + list.height);
  assert.deepEqual(await bounds(), initial);
}

async function checkYouTubeSuggestions(ui, suggestionQueries) {
  // Continue in the embedded picker and preserve its height until site mode.
  const initial = await ui.rect("dialog");
  await ui.keys(Key.ctrl, "u");
  await ui.type("you");
  await ui.find("#suggestion:not([hidden])");
  assert.deepEqual(await ui.rect("dialog"), initial);
  await ui.keys(Key.tab);
  await ui.find(".site-mode");
  await ui.keys(Key.left);
  await ui.find(".site-mode");
  // Editing a YouTube suggestion inside the history frame keeps the picker open.
  await ui.type("test mix");
  await ui.find(selectedSuggestion + ":first-child");
  const requests = suggestionQueries.length;
  await ui.keys(Key.ctrl, "/");
  await ui.find(".help-open");
  await ui.keys(Key.escape);
  await ui.find(selectedSuggestion + ":first-child");
  assert.equal(suggestionQueries.length, requests);
  // Existing matches stay available as the user types. Navigating a local
  // result should suppress the queued refinement and keep the selection.
  await ui.type(" l");
  await ui.keys(Key.ctrl, "n");
  await ui.find(selectedSuggestion + ":nth-child(2)");
  await delay(250);
  assert.ok(!suggestionQueries.includes("test mix l"));
  await ui.keys(Key.right);
  await ui.find(selectedSuggestion + ":nth-child(2)");
  await ui.keys(Key.tab);
  await ui.keys("!");
  assert.equal(
    await ui.call("WebDriver:GetElementProperty", {
      id: await ui.find("input.search"),
      name: "value",
    }),
    "test mix live!",
  );
  await ui.keys(Key.escape);
  await ui.find("#suggestion:not([hidden])");
  await ui.find('nav .history[title*="Ctrl J"]');
  await ui.keys(Key.ctrl, "j");
  await ui.find(".history[aria-pressed=false]");
  await ui.find(".history-group[hidden]");
  await ui.dismissWith(Key.escape);
  await ui.switchTo(ui.first);
  await ui.waitForPage("!document.querySelector('[data-fuzzy-tab-search]')");
  await ui.call("WebDriver:ReleaseActions");
}

async function checkShortcutReset(ui) {
  await openOptionsFromHelp(ui);
  assert.equal(
    await ui.read("document.querySelector('button#history').textContent"),
    "Ctrl J",
  );
  await ui.read("document.querySelector('#reset').click()");
  await saveOptions(ui);
}

async function checkGoogleSuggestions(ui) {
  // Submit a spelling correction in the regular picker without filling first.
  await openGoogle(ui);
  await ui.find(suggestionsButton + '[data-enabled="true"]');
  await ui.type("dokcer");
  await ui.find(selectedSuggestion + ":first-child");
  await ui.keys(Key.down);
  await ui.find(selectedSuggestion + ":nth-child(2)");
  await ui.keys(Key.enter);
  await ui.newTab("Google search");
  await ui.waitForURL("https://www.google.com/search?q=docker");
  await ui.closeAndReturn();
}

async function checkSiteSuggestions(ui) {
  for (const [, prefix, expected] of siteExamples) {
    await ui.toggle();
    await ui.find(".row");
    await ui.type(prefix);
    await ui.keys(Key.tab);
    await ui.find(suggestionsButton + '[data-enabled="true"]');
    await ui.type("dock");
    await ui.find(selectedSuggestion + ":first-child");
    await ui.keys(Key.tab);
    assert.equal(
      await ui.call("WebDriver:GetElementProperty", {
        id: await ui.find("input.search"),
        name: "value",
      }),
      expected,
    );
    await ui.keys(Key.escape);
    await ui.keys(Key.escape);
    await ui.waitForPage("!document.querySelector('[data-fuzzy-tab-search]')");
  }
}

async function checkOptOut(ui, suggestionQueries) {
  await openOptionsFromHelp(ui);
  // Removing Google must leave the shared grant in place for YouTube.
  await toggleSuggestions(ui, "google.com", false);
  await toggleSuggestions(ui, "youtube.com", false);
  await ui.closeAndReturn();
  const beforeDisabledSearch = suggestionQueries.length;
  await ui.toggle();
  await ui.find('nav .history[title*="Ctrl ,"]');
  await ui.type("you");
  await ui.keys(Key.tab);
  await ui.keys(Key.enter); // Empty searches must keep the picker open.
  await ui.keys(Key.escape);
  await ui.waitForPickerFocus();
  await ui.keys(Key.tab);
  await ui.type("test mix");
  await delay(250);
  assert.equal(suggestionQueries.length, beforeDisabledSearch);
  await ui.keys(Key.enter);
  await ui.newTab("new search tab");
  await ui.waitForURL("https://www.youtube.com/results?search_query=test+mix");
}

await withFixtures((fixtures) =>
  withFirefox(fixtures, async (call) => {
    const { origin, suggestionQueries } = fixtures;
    const ui = new PickerDriver(call, origin);
    const video = origin + "/watch?v=42";
    await checkTabSwitching(ui);
    await checkOptInAndShortcuts(ui, suggestionQueries);
    await checkHistorySetup(ui, video);
    await checkHistoryResults(ui, video);
    await checkHistoryList(ui);
    await checkYouTubeSuggestions(ui, suggestionQueries);
    await checkShortcutReset(ui);
    await checkGoogleSuggestions(ui);
    await checkSiteSuggestions(ui);
    await checkOptOut(ui, suggestionQueries);
  }),
);
console.log("Firefox smoke test passed");
