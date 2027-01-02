import { shortcut } from "../../core/keyboard.js";

const repeatable = new Set(["next", "previous", "page-up", "page-down"]);

/**
 * Keep native editing, composition, mouse and focus rules at the DOM boundary.
 * Keyboard and button actions go through the same dispatcher.
 * @param {import("./index.js").TabSearchOverlay} overlay
 */
export function bindEvents(overlay) {
  const { view, host, suggestions } = overlay;
  const { input, dialog } = view;
  const { signal } = overlay.events;

  input.addEventListener("input", (event) => {
    if (
      view.target &&
      (!event.isTrusted || (event instanceof InputEvent && event.isComposing))
    )
      return suggestions.clear();
    const pasted =
      event instanceof InputEvent && event.inputType === "insertFromPaste";
    overlay.search(undefined, pasted);
  });
  input.addEventListener("compositionstart", () => {
    if (view.target) suggestions.clear();
  });
  input.addEventListener("compositionend", (event) => {
    if (event.isTrusted && view.target) overlay.search();
  });

  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    overlay.act("dismiss");
  });
  dialog.addEventListener("mousedown", (event) => {
    if (event.target !== input) event.preventDefault();
    // Keep the pressed option stable until click, even if a reply is in flight.
    if (
      event.isTrusted &&
      event.button === 0 &&
      view.target &&
      event.target instanceof Element &&
      event.target.closest("#site-suggestions .row")
    )
      suggestions.lock();
  });
  dialog.addEventListener("click", (event) => {
    event.stopPropagation();
    if (!event.isTrusted || !(event.target instanceof Element)) return;
    if (event.target === dialog) {
      const { left, right, top, bottom } = dialog.getBoundingClientRect();
      if (
        event.clientX < left ||
        event.clientX > right ||
        event.clientY < top ||
        event.clientY > bottom
      )
        overlay.close();
      return;
    }
    const button = event.target.closest("button");
    if (button?.dataset.scope !== undefined)
      return overlay.search(button.dataset.scope);
    if (button?.dataset.action) return overlay.act(button.dataset.action);
    const row = event.target.closest(".row");
    if (row) overlay.activateRow(Number(row.getAttribute("data-index")));
  });

  window.addEventListener(
    "keydown",
    (event) => {
      if (!event.isTrusted || document.activeElement !== host) return;
      event.stopImmediatePropagation();
      const action = shortcut(event, input, !!view.target, view.controls);
      // Keep focus in the search field even when there is nothing to fill.
      if (
        event.key === "Tab" &&
        !event.isComposing &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey
      )
        event.preventDefault();
      if (!action || (action === "complete" && !overlay.completion)) return;
      event.preventDefault();
      if (!event.repeat || repeatable.has(action)) overlay.act(action);
    },
    { capture: true, signal },
  );
  for (const type of ["keyup", "keypress", "beforeinput", "input", "paste"]) {
    dialog.addEventListener(type, (event) => event.stopPropagation());
  }
}
