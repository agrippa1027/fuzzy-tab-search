// The shortcut for opening the picker is owned by the browser.
/**
 * @param {typeof chrome} api
 * @param {(key: string) => void} onChange
 * @param {(error: string) => void} onError
 */
export function bindLauncher(api, onChange, onError) {
  const commands =
    /** @type {typeof chrome.commands & {openShortcutSettings?: () => Promise<void>}} */ (
      api.commands
    );

  async function showLauncher() {
    const launcher = document.getElementById("launcher");
    if (!launcher) return;
    try {
      const all = await commands.getAll();
      const key = all.find(
        (item) => item.name === "open-fuzzy-tab-search",
      )?.shortcut;
      // Firefox distinguishes MacCtrl (Control) from Ctrl (Command) on macOS.
      const mac =
        commands.openShortcutSettings &&
        (await api.runtime.getPlatformInfo()).os === "mac";
      const launcherKey = (key || "")
        .split("+")
        .map((part) => {
          if (part === "MacCtrl") return "Ctrl";
          if (part === "Command" || (mac && part === "Ctrl")) return "Meta";
          return part;
        })
        .join(" ");
      launcher.textContent = launcherKey || "Unassigned";
      onChange(launcherKey);
    } catch {
      launcher.textContent = "";
    }
  }

  document.getElementById("manage")?.addEventListener("click", async () => {
    try {
      if (commands.openShortcutSettings) await commands.openShortcutSettings();
      else await api.tabs.create({ url: "chrome://extensions/shortcuts" });
    } catch {
      onError("Could not open browser shortcut settings.");
    }
  });
  window.addEventListener("focus", showLauncher);
  void showLauncher();
}
