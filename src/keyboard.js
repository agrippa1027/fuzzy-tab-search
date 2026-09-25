/**
 * Checks if the event is a Ctrl+key combination.
 *
 * @param   {KeyboardEvent} event
 * @param   {string}        key
 * @returns {boolean}
 */
function isCtrlKey(event, key) {
  return event.ctrlKey && event.key.toLowerCase() === key;
}

/**
 * Installs keyboard shortcuts for the overlay.
 *
 * @param {{
 *   isOpen:       () => boolean, // Checks if the overlay is open
 *   closeOverlay: () => void,    // Closes the overlay
 * }} options
 */
export function bindGlobalShortcuts({ isOpen, closeOverlay }) {
  document.addEventListener(
    "keydown",
    (event) => {
      if (!isOpen()) {
        return;
      }

      event.stopPropagation();

      if (event.key === "Escape") {
        event.preventDefault();
        closeOverlay();
      }
    },
    true,
  );
}

/**
 * Installs keyboard shortcuts for the search overlay.
 *
 * @param {() => boolean} isOpen         Checks if the overlay is open
 * @param {() => void}    selectCurrent  Selects the current tab
 * @param {() => void}    selectPrevious Selects the previous tab
 * @param {() => void}    selectNext     Selects the next tab
 * @param {() => void}    closeCurrent   Closes the current tab
 */
export function bindSearchShortcuts(
  isOpen,
  selectCurrent,
  selectPrevious,
  selectNext,
  closeCurrent,
) {
  document.addEventListener(
    "keydown",
    (event) => {
      if (!isOpen()) {
        return;
      }

      if (event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        selectCurrent();
        return;
      }

      if (isCtrlKey(event, "x")) {
        event.preventDefault();
        event.stopPropagation();
        closeCurrent();
        return;
      }

      if (isCtrlKey(event, "p")) {
        event.preventDefault();
        event.stopPropagation();
        selectPrevious();
        return;
      }

      if (isCtrlKey(event, "n")) {
        event.preventDefault();
        event.stopPropagation();
        selectNext();
      }
    },
    true,
  );
}
