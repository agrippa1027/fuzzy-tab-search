import { suggestionOrigin } from "../suggestions/providers.js";

// A browser-level host grant alone isn't consent to send unfinished queries.
// This setting is applied immediately so request() runs in the user gesture.
/** @param {typeof chrome} api */
export function initSuggestionSetting({ permissions, storage }) {
  const toggle = /** @type {HTMLInputElement} */ (
    document.getElementById("online-suggestions")
  );
  const status = /** @type {HTMLElement} */ (
    document.getElementById("suggestions-status")
  );
  const permission = { origins: [suggestionOrigin] };

  async function refresh() {
    try {
      const { onlineSuggestions } =
        await storage.local.get("onlineSuggestions");
      toggle.checked =
        onlineSuggestions === true && (await permissions.contains(permission));
      toggle.disabled = false;
    } catch {
      toggle.disabled = true;
      status.textContent = "Could not check access. Reopen settings to retry.";
    }
  }

  async function enable() {
    if (!(await permissions.request(permission))) {
      status.textContent = "Site access was declined. Suggestions are off.";
      return;
    }
    try {
      await storage.local.set({ onlineSuggestions: true });
    } catch (error) {
      await permissions.remove(permission);
      throw error;
    }
  }

  toggle.onchange = async () => {
    toggle.disabled = true;
    status.textContent = "";
    try {
      if (toggle.checked) {
        await enable();
      } else {
        await storage.local.remove("onlineSuggestions");
        await permissions.remove(permission);
      }
    } catch {
      status.textContent = "Could not change access. Try again.";
    }
    await refresh();
  };

  permissions.onRemoved.addListener(({ origins }) => {
    if (origins?.includes(suggestionOrigin)) toggle.checked = false;
  });
  void refresh();
}
