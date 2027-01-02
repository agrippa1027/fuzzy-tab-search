import { enabledSites, providers } from "../suggestions/catalog.js";

/** @param {typeof chrome} api */
export function initSuggestionSetting({ permissions, storage }) {
  const group = /** @type {HTMLFieldSetElement} */ (
    document.getElementById("online-suggestions")
  );
  const status = /** @type {HTMLElement} */ (
    document.getElementById("suggestions-status")
  );
  /** @type {Map<string, HTMLInputElement>} */
  const inputs = new Map();

  async function refresh() {
    try {
      const { onlineSuggestions } =
        await storage.local.get("onlineSuggestions");
      const enabled = await enabledSites(onlineSuggestions, permissions);
      for (const [host, input] of inputs)
        input.checked = enabled.includes(host);
      group.disabled = false;
    } catch {
      group.disabled = true;
      status.textContent = "Could not check access. Reopen settings to retry.";
    }
  }

  /** @param {string} host @param {HTMLInputElement} input */
  async function change(host, input) {
    const origin = providers.get(host)?.origin;
    const selected = [...inputs.keys()].filter(
      (site) => inputs.get(site)?.checked,
    );
    // Google and YouTube share a grant, but have independent consent.
    const shared = selected.some(
      (site) => site !== host && providers.get(site)?.origin === origin,
    );
    const grant = origin && !shared ? { origins: [origin] } : undefined;
    status.textContent = "";
    group.disabled = true;
    let acquired = false;
    try {
      // Firefox needs the permission request in the original user gesture.
      if (input.checked && grant) {
        acquired = await permissions.request(grant);
        if (!acquired) {
          status.textContent =
            "Site access was declined. This suggestion source is off.";
          return;
        }
      }
      if (selected.length)
        await storage.local.set({ onlineSuggestions: selected });
      else await storage.local.remove("onlineSuggestions");
      if (!input.checked && grant) await permissions.remove(grant);
    } catch {
      if (acquired && grant) await permissions.remove(grant).catch(() => {});
      status.textContent = "Could not change suggestions. Try again.";
    } finally {
      await refresh();
      input.focus({ preventScroll: true });
    }
  }

  for (const [host, provider] of providers) {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.value = host;
    input.onchange = () => change(host, input);
    const name = document.createElement("strong");
    name.textContent = provider.name;
    const detail = document.createElement("span");
    detail.textContent = provider.detail;
    label.append(input, name, detail);
    group.append(label);
    inputs.set(host, input);
  }

  permissions.onRemoved.addListener(({ origins }) => {
    if (!group.disabled && origins?.length) void refresh();
  });
  // Don't save an older set of choices from a second open settings page.
  storage.onChanged.addListener((changes, area) => {
    if (!group.disabled && area === "local" && changes.onlineSuggestions)
      void refresh();
  });
  void refresh();
}
