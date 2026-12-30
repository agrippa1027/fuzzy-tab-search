const controls = new Map([
  ["n", "next"],
  ["p", "previous"],
  ["x", "close"],
  ["m", "mute"],
  ["s", "pin"],
  ["y", "copy"],
  ["u", "clear"],
  [",", "history"],
  ["/", "help"],
]);

/** @param {KeyboardEvent} event @param {HTMLInputElement} input @param {boolean} [inSite] */
export function shortcut(event, input, inSite = false) {
  if (event.isComposing || event.altKey || event.metaKey) return;
  if (event.ctrlKey) {
    if (event.shiftKey) return;
    const key = event.key.toLowerCase();
    // Preserve native Cut while the user has a selection.
    if (key === "x" && input.selectionStart !== input.selectionEnd) return;
    return controls.get(key);
  }
  switch (event.key) {
    case "Escape":
      return "dismiss";
    case "Tab":
      return event.shiftKey ? "back" : "forward";
    case "Backspace":
      return inSite && !input.value && !input.readOnly
        ? "leave-site"
        : undefined;
    case "?":
      return (!inSite && !input.value) || input.readOnly ? "help" : undefined;
    case "ArrowUp":
      return "previous";
    case "ArrowRight":
      if (
        !event.shiftKey &&
        !inSite &&
        !input.readOnly &&
        input.selectionStart === input.value.length &&
        input.selectionEnd === input.value.length
      )
        return "complete";
      return;
    case "ArrowDown":
      return "next";
    case "PageUp":
      return "page-up";
    case "PageDown":
      return "page-down";
    case "Enter":
      return "activate";
  }
}
