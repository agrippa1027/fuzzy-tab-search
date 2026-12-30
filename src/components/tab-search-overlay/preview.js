import { icon } from "../icons.js";
import { highlight } from "../tab-search-item/index.js";

/** @param {HTMLElement} button @param {boolean} pressed @param {string} title */
function setToggle(button, pressed, title) {
  if (button.ariaPressed === String(pressed)) return false;
  button.ariaPressed = String(pressed);
  button.ariaLabel = title;
  button.title = title;
  return true;
}

// Keyboard navigation updates this strip without rebuilding the list or icons.
export class Preview {
  /** @param {import("./index.js").TabSearchOverlay} overlay */
  constructor(overlay) {
    this.input = overlay.input;
    this.strip = overlay.el(".preview");
    this.url = overlay.el(".url");
    this.location = overlay.el(".location");
    this.pin = overlay.el("[data-action=pin]");
    this.mute = overlay.el("[data-action=mute]");
    this.activate = overlay.el(".keys [data-action=activate] span");
    this.complete = overlay.el(".keys [data-action=complete]");
    this.tabActions = [
      this.pin,
      this.mute,
      overlay.el(".keys [data-action=close]"),
      overlay.el(".preview [data-action=close]"),
    ];
  }

  /** @param {import("../../navigation.js").Picker} picker
   * @param {import("../../keyboard.js").Shortcuts} keys */
  update({ selected, position, currentWindowId }, keys) {
    const link = !!selected && "kind" in selected;
    this.strip.classList.toggle("empty-selection", !selected);
    if (this.pin.hidden !== link) {
      this.activate.textContent = link ? "open" : "switch";
      for (const button of this.tabActions) button.hidden = link;
    }
    this.complete.hidden = !link || selected.kind !== "history";
    if (!selected) {
      this.input.removeAttribute("aria-activedescendant");
      this.url.replaceChildren();
      this.url.removeAttribute("title");
      return;
    }
    this.input.setAttribute("aria-activedescendant", "result-" + position);
    const address = link ? selected.url : selected.tab.url || "";
    highlight(this.url, address, selected.urlMatches);
    this.url.title = address;
    if (link) {
      this.location.textContent = "Open in new tab";
      return;
    }

    const { tab } = selected;
    const where = tab.windowId === currentWindowId ? "" : "Other window · ";
    this.location.textContent = where + "Tab " + (tab.index + 1);
    const muted = !!tab.mutedInfo?.muted;
    setToggle(
      this.pin,
      tab.pinned,
      (tab.pinned ? "Unpin" : "Pin") + ` tab (${keys.pin})`,
    );
    if (
      setToggle(
        this.mute,
        muted,
        (muted ? "Unmute" : "Mute") + ` tab (${keys.mute})`,
      )
    ) {
      this.mute.replaceChildren(icon(muted ? "muted" : "speaker"));
    }
  }
}
