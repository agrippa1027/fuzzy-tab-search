import { tabRow } from "../tab-search-item/index.js";

const ROW_HEIGHT = 40;
const OVERSCAN = 3;

/** Keep only the viewport, a small overscan and the active ARIA option in the DOM. */
export class TabList {
  /** @type {Map<number, HTMLElement>} */
  visible = new Map();
  /** @type {import("../../navigation.js").PickerResult[] | undefined} */
  primary;

  /** @param {HTMLElement} viewport @param {import("../../navigation.js").Picker} picker */
  constructor(viewport, picker) {
    this.viewport = viewport;
    this.picker = picker;
    this.rows = /** @type {HTMLElement} */ (viewport.firstElementChild);
    this.historyGroup = /** @type {HTMLElement} */ (
      viewport.querySelector(".history-group")
    );
    this.historyRows = /** @type {HTMLElement} */ (
      this.historyGroup.lastElementChild
    );
    viewport.parentElement?.style.setProperty(
      "--row-height",
      ROW_HEIGHT + "px",
    );
    viewport.addEventListener("scroll", () => this.paint());
    this.observer = new ResizeObserver(() => this.select());
    this.observer.observe(viewport);
  }

  get pageSize() {
    const { clientHeight, scrollTop } = this.viewport;
    const headingVisible =
      this.picker.historyCount > 0 &&
      scrollTop + clientHeight > this.picker.primary.length * ROW_HEIGHT;
    const rows = Math.floor(clientHeight / ROW_HEIGHT);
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
      this.rows.style.height = primary.length * ROW_HEIGHT + "px";
    }
    if (historyCount || !this.historyGroup.hidden) {
      this.historyRows.replaceChildren();
      this.historyRows.style.height = historyCount * ROW_HEIGHT + "px";
      this.historyGroup.hidden = !historyCount;
      const grouped = historyCount && primary.length;
      this.rows.role = grouped ? "group" : null;
      this.rows.ariaLabel = grouped ? "Open tabs" : null;
    }
    if (sameTabs && this.picker.position < primary.length) this.paint();
    else this.select();
  }

  select() {
    const { viewport, picker } = this;
    const { clientHeight, scrollTop } = viewport;
    if (!clientHeight) return;
    // Reserve one row above the selected history option for its sticky heading.
    const history = picker.position >= picker.primary.length;
    const top = picker.position * ROW_HEIGHT;
    const bottom = top + (history ? 2 : 1) * ROW_HEIGHT;
    if (top < scrollTop) viewport.scrollTop = top;
    else if (bottom > scrollTop + clientHeight) {
      viewport.scrollTop = bottom - clientHeight;
    }
    this.paint();
  }

  paint() {
    const { picker, visible } = this;
    const { scrollTop, clientHeight } = this.viewport;
    const first = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
    const end = Math.min(
      picker.results.length,
      Math.ceil((scrollTop + clientHeight) / ROW_HEIGHT) + OVERSCAN,
    );
    for (const [i, row] of visible) {
      const selected = i === picker.position;
      if ((i < first || i >= end) && !selected) {
        row.remove();
        visible.delete(i);
      } else if (row.ariaSelected !== String(selected)) {
        row.ariaSelected = String(selected);
      }
    }
    for (let i = first; i < end; i++) {
      if (visible.has(i)) continue;
      const history = i >= picker.primary.length;
      const index = history ? i - picker.primary.length : i;
      const size = history ? picker.historyCount : picker.primary.length;
      const row = tabRow(picker.results[i], picker.currentWindowId);
      row.id = "result-" + i;
      row.style.top = index * ROW_HEIGHT + "px";
      row.dataset.index = String(i);
      row.setAttribute("aria-posinset", String(index + 1));
      row.setAttribute("aria-setsize", String(size));
      row.ariaSelected = String(i === picker.position);
      (history ? this.historyRows : this.rows).append(row);
      visible.set(i, row);
    }
  }
}
