import { actions, defaults, keyName, readShortcuts } from "../core/keyboard.js";
import { bindLauncher } from "./launcher.js";

const labels = {
  previous: "Move up",
  next: "Move down",
  "page-up": "Move up a page",
  "page-down": "Move down a page",
  forward: "Accept site or next filter",
  back: "Previous filter or leave site",
  activate: "Switch tab, open link or search",
  complete: "Fill history URL or suggestion",
  history: "Toggle history",
  pin: "Pin or unpin tab",
  mute: "Mute or unmute tab",
  copy: "Copy URL",
  close: "Close tab",
  clear: "Clear search",
  help: "Show or hide help",
};

/** @param {string} id */
function button(id) {
  return /** @type {HTMLButtonElement} */ (document.getElementById(id));
}

/** @param {typeof chrome} api */
export function initShortcuts(api) {
  const save = button("save");
  const reset = button("reset");
  const status = /** @type {HTMLElement} */ (document.getElementById("status"));
  const draft = { ...defaults };
  let saved = defaults;
  let saving = false;
  let launcherKey = "";

  /** @param {string} text @param {boolean} [error] */
  function notice(text, error = false) {
    status.textContent = text;
    status.classList.toggle("error", error);
  }

  let ready = false;
  bindLauncher(
    api,
    (key) => {
      launcherKey = key;
      if (ready) render();
    },
    (error) => notice(error, true),
  );

  function render() {
    const used = new Set([launcherKey]);
    const conflicts = new Set();
    for (const key of Object.values(draft)) {
      if (used.has(key)) conflicts.add(key);
      used.add(key);
    }
    for (const action of actions) {
      const key = draft[action];
      const field = button(action);
      field.textContent = key;
      field.ariaLabel = labels[action] + ", " + key;
      field.ariaPressed = "false";
      field.ariaInvalid = String(conflicts.has(key));
      button("reset-" + action).disabled = saving || key === defaults[action];
    }
    reset.disabled =
      saving || actions.every((action) => draft[action] === defaults[action]);
    save.disabled =
      saving ||
      conflicts.size > 0 ||
      actions.every((action) => draft[action] === saved[action]);
    if (conflicts.has(launcherKey))
      notice("That shortcut already opens the picker.", true);
    else if (conflicts.size)
      notice("Choose different keys for the highlighted actions.", true);
    else notice(save.disabled ? "" : "Unsaved changes");
  }

  /** @param {import("../core/keyboard.js").Action} action */
  function addRow(action) {
    const row = document.createElement("div");
    row.className = "row";
    const field = document.createElement("button");
    field.id = action;
    field.className = "binding";
    field.onclick = () => {
      if (saving) return;
      if (field.ariaPressed === "true") return render();
      field.focus();
      field.ariaPressed = "true";
      field.textContent = "Press keys…";
      notice(labels[action] + " · Esc to cancel");
    };
    field.onblur = () => {
      if (field.ariaPressed === "true") render();
    };
    field.onkeydown = (event) => {
      if (field.ariaPressed !== "true" || event.isComposing) return;
      event.preventDefault();
      if (
        event.repeat ||
        ["Control", "Shift", "Alt", "Meta"].includes(event.key)
      )
        return;
      if (event.key === "Escape") return render();
      const key = keyName(event);
      if (!key)
        return notice("Try another key or add Ctrl, Alt or Meta.", true);
      draft[action] = key;
      render();
    };
    const restore = document.createElement("button");
    restore.id = "reset-" + action;
    restore.textContent = "Reset";
    restore.ariaLabel = "Reset " + labels[action] + " to " + defaults[action];
    restore.onclick = () => {
      draft[action] = defaults[action];
      field.focus();
      render();
    };
    row.append(labels[action], field, restore);
    document.getElementById("actions")?.append(row);
  }

  reset.onclick = () => {
    Object.assign(draft, defaults);
    render();
  };

  save.onclick = async () => {
    saving = true;
    render();
    try {
      const changes = actions.filter(
        (action) => draft[action] !== defaults[action],
      );
      if (changes.length)
        await api.storage.local.set({
          shortcuts: Object.fromEntries(
            changes.map((action) => [action, draft[action]]),
          ),
        });
      else await api.storage.local.remove("shortcuts");
      saved = { ...draft };
    } catch {
      saving = false;
      render();
      return notice("Could not save shortcuts. Try again.", true);
    }
    saving = false;
    render();
    notice("Saved on this device");
  };

  void api.storage.local.get("shortcuts").then(
    ({ shortcuts }) => {
      saved = readShortcuts(shortcuts);
      Object.assign(draft, saved);
      actions.forEach(addRow);
      ready = true;
      render();
    },
    () => notice("Could not load shortcuts. Reopen settings to retry.", true),
  );
}
