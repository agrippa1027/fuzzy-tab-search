import { tabRow } from "../tab-search-item/index.js";

/** Keep only the viewport, a small overscan and the active ARIA option in the DOM. */
export class TabList {
  /** @type {Map<number, HTMLElement>} */
  visible = new Map();

  /** @param {HTMLElement} viewport @param {import("../../navigation.js").Picker} picker */
  constructor(viewport, picker) {
    this.viewport = viewport;
    this.picker = picker;
    this.primary = picker.primary;
    this.rows = /** @type {HTMLElement} */ (viewport.firstElementChild);
    this.historyGroup = /** @type {HTMLElement} */ (
      viewport.querySelector(".history-group")
    );
    this.historyRows = /** @type {HTMLElement} */ (
      this.historyGroup.lastElementChild
    );
    this.height = 40;
    viewport.parentElement?.style.setProperty(
      "--row-height",
      this.height + "px",
    );
    viewport.addEventListener("scroll", () => this.paint());
    this.observer = new ResizeObserver(() => this.select());
    this.observer.observe(viewport);
  }

  get pageSize() {
    const { clientHeight, scrollTop } = this.viewport;
    const headingVisible =
      this.picker.historyCount > 0 &&
      scrollTop + clientHeight > this.picker.primary.length * this.height;
    const rows = Math.floor(clientHeight / this.height);
    return Math.max(2, headingVisible ? rows - 1 : rows);
  }

  reset() {
    const { primary, historyCount } = this.picker;
    // A history reply can arrive while the user is scrolling or clicking a tab.
    const sameTabs = this.primary === primary;
    if (sameTabs) {
      for (const i of this.visible.keys()) {
        if (i >= primary.length) this.visible.delete(i);
      }
    } else {
      this.primary = primary;
      this.visible.clear();
      this.rows.replaceChildren();
      this.rows.style.height = primary.length * this.height + "px";
    }
    this.historyRows.replaceChildren();
    this.historyRows.style.height = historyCount * this.height + "px";
    this.historyGroup.hidden = !historyCount;
    if (historyCount && primary.length) {
      this.rows.setAttribute("role", "group");
      this.rows.setAttribute("aria-label", "Open tabs");
    } else {
      this.rows.removeAttribute("role");
      this.rows.removeAttribute("aria-label");
    }
    if (sameTabs && this.picker.position < primary.length) this.paint();
    else this.select();
  }

  select() {
    const { viewport, picker, height } = this;
    if (!viewport.clientHeight) return;
    // Reserve one row above the selected history option for its sticky heading.
    const history = picker.position >= picker.primary.length;
    const top = picker.position * height;
    const bottom = top + (history ? 2 : 1) * height;
    if (top < viewport.scrollTop) viewport.scrollTop = top;
    else if (bottom > viewport.scrollTop + viewport.clientHeight) {
      viewport.scrollTop = bottom - viewport.clientHeight;
    }
    this.paint();
  }

  paint() {
    const { viewport, picker, height, visible } = this;
    const first = Math.max(0, Math.floor(viewport.scrollTop / height) - 3);
    const end = Math.min(picker.results.length, first + this.pageSize + 7);
    for (const [i, row] of visible) {
      if ((i < first || i >= end) && i !== picker.position) {
        row.remove();
        visible.delete(i);
      } else {
        row.setAttribute("aria-selected", String(i === picker.position));
      }
    }
    for (let i = first; i < end; i++) {
      if (visible.has(i)) continue;
      const history = i >= picker.primary.length;
      const index = history ? i - picker.primary.length : i;
      const size = history ? picker.historyCount : picker.primary.length;
      const row = tabRow(picker.results[i], picker.currentWindowId);
      row.id = "result-" + i;
      row.style.top = index * height + "px";
      row.dataset.index = String(i);
      row.setAttribute("aria-posinset", String(index + 1));
      row.setAttribute("aria-setsize", String(size));
      row.setAttribute("aria-selected", String(i === picker.position));
      (history ? this.historyRows : this.rows).append(row);
      visible.set(i, row);
    }
  }
}
