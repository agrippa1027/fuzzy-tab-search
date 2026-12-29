import { tabRow } from "../tab-search-item/index.js";

/** Keep only the viewport, a small overscan and the active ARIA option in the DOM. */
export class TabList {
  /** @type {Map<number, HTMLElement>} */
  visible = new Map();

  /** @param {HTMLElement} viewport @param {import("../../navigation.js").Picker} picker */
  constructor(viewport, picker) {
    this.viewport = viewport;
    this.picker = picker;
    this.rows = /** @type {HTMLElement} */ (viewport.firstElementChild);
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
    return Math.max(2, Math.floor(this.viewport.clientHeight / this.height));
  }

  reset() {
    this.visible.clear();
    this.rows.replaceChildren();
    this.rows.style.height = this.picker.results.length * this.height + "px";
    this.select();
  }

  select() {
    const { viewport, picker, height } = this;
    if (!viewport.clientHeight) return;
    const top = picker.position * height;
    if (top < viewport.scrollTop) viewport.scrollTop = top;
    else if (top + height > viewport.scrollTop + viewport.clientHeight) {
      viewport.scrollTop = top + height - viewport.clientHeight;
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
      const row = tabRow(picker.results[i], picker.currentWindowId);
      row.id = "result-" + i;
      row.style.top = i * height + "px";
      row.dataset.index = String(i);
      row.setAttribute("aria-posinset", String(i + 1));
      row.setAttribute("aria-setsize", String(picker.results.length));
      row.setAttribute("aria-selected", String(i === picker.position));
      this.rows.append(row);
      visible.set(i, row);
    }
  }
}
