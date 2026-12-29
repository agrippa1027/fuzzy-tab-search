/** @param {KeyboardEvent} event @param {HTMLInputElement} input @param {boolean} [inSite] */
export function shortcut(event, input, inSite = false) {
  if (event.isComposing || event.altKey || event.metaKey) return;
  if (event.ctrlKey && !event.shiftKey) {
    switch (event.key.toLowerCase()) {
      case "n":
        return "next";
      case "p":
        return "previous";
      case "x":
        return input.selectionStart === input.selectionEnd
          ? "close"
          : undefined;
      case "m":
        return "mute";
      case "s":
        return "pin";
      case "y":
        return "copy";
      case "u":
        return "clear";
      case ",":
        return "history";
      case "/":
        return "help";
    }
    return;
  }
  if (event.ctrlKey) return;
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
