export const defaults = {
  previous: "Ctrl P",
  next: "Ctrl N",
  "page-up": "PageUp",
  "page-down": "PageDown",
  forward: "→",
  back: "←",
  activate: "Enter",
  complete: "Tab",
  history: "Ctrl ,",
  pin: "Ctrl S",
  mute: "Ctrl M",
  copy: "Ctrl Y",
  close: "Ctrl X",
  clear: "Ctrl U",
  help: "Ctrl /",
};

/** @typedef {keyof typeof defaults} Action */
/** @typedef {typeof defaults} Shortcuts */

export const actions = /** @type {Action[]} */ (Object.keys(defaults));

// Bare typing keys belong to the query. Always leave Esc, ↑, ↓ and ? available.
const validKey =
  /^(?:Ctrl )?(?:Alt )?(?:Meta )?(?:Shift )?(?:[^\sa-z]|Space|Enter|Tab|PageUp|PageDown|Home|End|Backspace|Delete|F(?:[1-9]|1[0-2]))$/u;
const bareKey =
  /^(?:[←→]|(?:Shift )?(?:Enter|Tab|PageUp|PageDown|F(?:[1-9]|1[0-2])))$/;

/** @param {string} key */
function allowed(key) {
  return /^(Ctrl|Alt|Meta) /.test(key) ? validKey.test(key) : bareKey.test(key);
}

/** @param {Partial<Shortcuts>} overrides @param {Shortcuts} base */
function mergeShortcuts(overrides, base) {
  const keys = { ...base };
  const used = new Set();
  for (const action of actions) {
    const key = overrides[action] ?? base[action];
    if (typeof key !== "string" || !allowed(key) || used.has(key)) return;
    keys[action] = key;
    used.add(key);
  }
  return keys;
}

/** @param {unknown} saved */
export function readShortcuts(saved) {
  if (!saved || typeof saved !== "object") return defaults;
  const overrides = /** @type {Partial<Shortcuts>} */ (saved);
  const keys = mergeShortcuts(overrides, defaults);
  if (keys) return keys;

  // Settings store only changes. A saved swap involving Tab or → can now
  // collide with the other action's new default. Keep that swap intact.
  if (overrides.forward === "Tab" || overrides.complete === "→")
    return defaults;
  return (
    mergeShortcuts(overrides, { ...defaults, forward: "Tab", complete: "→" }) ??
    defaults
  );
}

/** @param {Shortcuts} keys */
export function keyMap(keys) {
  return new Map(Object.entries(keys).map(([action, key]) => [key, action]));
}

const standard = keyMap(defaults);
const names = new Map([
  [" ", "Space"],
  ["ArrowUp", "↑"],
  ["ArrowDown", "↓"],
  ["ArrowLeft", "←"],
  ["ArrowRight", "→"],
]);

/** @param {KeyboardEvent} event */
export function keyName(event) {
  const { ctrlKey, altKey, metaKey, shiftKey } = event;
  if (
    event.isComposing ||
    (ctrlKey && altKey && event.getModifierState?.("AltGraph"))
  )
    return;
  if (!ctrlKey && !altKey && !metaKey && event.key.length === 1) return;
  let key = names.get(event.key) ?? event.key;
  // Option can produce a symbol or dead key instead of the letter on macOS.
  if (altKey && /^Key[A-Z]$/.test(event.code) && !/^[a-z]$/i.test(key))
    key = event.code.slice(3);
  if (key.length === 1) key = key.toUpperCase();
  const name =
    (ctrlKey ? "Ctrl " : "") +
    (altKey ? "Alt " : "") +
    (metaKey ? "Meta " : "") +
    (shiftKey ? "Shift " : "") +
    key;
  if (allowed(name)) return name;
}

/**
 * @param {KeyboardEvent} event
 * @param {HTMLInputElement} input
 * @param {boolean} [inSite]
 * @param {Map<string, string>} [controls]
 */
export function shortcut(event, input, inSite = false, controls = standard) {
  if (event.isComposing) return;
  if (!event.ctrlKey && !event.altKey && !event.metaKey) {
    switch (event.key) {
      case "Escape":
        return "dismiss";
      case "Backspace":
        return inSite && !input.value && !input.readOnly
          ? "leave-site"
          : undefined;
      case "?":
        return (!inSite && !input.value) || input.readOnly ? "help" : undefined;
      case "ArrowUp":
        return "previous";
      case "ArrowDown":
        return "next";
    }
  }
  const name = keyName(event);
  if (!name) return;
  const action = controls.get(name);
  // Keep the original Shift aliases only while their default actions are intact.
  if (!action && /^Shift (Enter|PageUp|PageDown)$/.test(name)) {
    const original = standard.get(event.key);
    if (controls.get(event.key) === original) return original;
  }

  if ((action === "forward" || action === "back") && (inSite || input.readOnly))
    return;
  if (action === "complete" && input.readOnly) return;
  // Let the input move the caret or collapse a selection before cycling filters.
  if (name === "←" || name === "→" || action === "complete") {
    const edge = name === "←" ? 0 : input.value.length;
    if (input.selectionStart !== edge || input.selectionEnd !== edge) return;
  }
  // A selection takes precedence over any binding on native Cut or Copy.
  if (
    /^(Ctrl|Meta) [XC]$/.test(name) &&
    input.selectionStart !== input.selectionEnd
  )
    return;
  return action;
}
