import { waitFor } from "./firefox.mjs";

export const Key = {
  ctrl: "\ue009",
  shift: "\ue008",
  space: "\ue00d",
  escape: "\ue00c",
  enter: "\ue007",
  tab: "\ue004",
  up: "\ue013",
  down: "\ue015",
  left: "\ue012",
  right: "\ue014",
};

export class PickerDriver {
  constructor(call, origin) {
    this.call = call;
    this.origin = origin;
  }

  async openWorkspace() {
    this.first = await this.call("WebDriver:GetWindowHandle");
    // Source and target share a tab index in different windows. The more
    // recent decoy forces a real match before a tab switch can succeed.
    const target = await this.open("zanzibar", "window");
    const decoy = await this.open("decoy");
    await this.switchTo(this.first);
    this.initialTabs = await this.windows();
    return { target, decoy };
  }

  read(expression) {
    return this.call("WebDriver:ExecuteScript", {
      script: "return " + expression,
      args: [],
    });
  }

  waitForPage(expression) {
    return waitFor(expression, () => this.read(expression));
  }

  switchTo(handle, focus = true) {
    return this.call("WebDriver:SwitchToWindow", { handle, focus });
  }

  navigate(url) {
    return this.call("WebDriver:Navigate", { url });
  }

  windows() {
    return this.call("WebDriver:GetWindowHandles");
  }

  async open(name, type = "tab") {
    const { handle } = await this.call("WebDriver:NewWindow", { type });
    await this.switchTo(handle);
    await this.navigate(this.origin + "/" + name);
    return handle;
  }

  async newTab(description) {
    const handle = await waitFor(description, async () =>
      (await this.windows()).find((id) => !this.initialTabs.includes(id)),
    );
    // Observe the selected tab without activating it through WebDriver.
    await this.switchTo(handle, false);
    await this.call("WebDriver:ReleaseActions");
    return handle;
  }

  async closeAndReturn() {
    await this.call("WebDriver:CloseWindow");
    await this.switchTo(this.first);
    await this.waitForFocus("focus after closing tab");
  }

  waitForFocus(description) {
    return waitFor(description, () =>
      this.read("!document.hidden && document.hasFocus()"),
    );
  }

  waitForURL(url) {
    return waitFor(
      url,
      async () => (await this.call("WebDriver:GetCurrentURL")) === url,
    );
  }

  perform(type, actions) {
    return this.call("WebDriver:PerformActions", {
      actions: [{ type, id: type, actions }],
    });
  }

  keys(...values) {
    return this.perform("key", [
      ...values.map((value) => ({ type: "keyDown", value })),
      ...values.reverse().map((value) => ({ type: "keyUp", value })),
    ]);
  }

  async type(text) {
    for (const char of text) await this.keys(char);
  }

  async dismissWith(key) {
    // Closing a temporary tab or frame on keydown can discard its context
    // before Firefox processes keyup.
    try {
      await this.keys(key);
    } catch (error) {
      if (!error.message.includes("BrowsingContext")) throw error;
    }
  }

  scroll(rect, deltaY) {
    return this.perform("wheel", [
      {
        type: "scroll",
        x: Math.floor(rect.x + rect.width / 2),
        y: Math.floor(rect.y + rect.height / 2),
        deltaX: 0,
        deltaY,
        duration: 100,
      },
    ]);
  }

  // Only the extension command uses browser-level keys. Other input and
  // observations stay in the page.
  async toggle() {
    await this.call("Marionette:SetContext", { value: "chrome" });
    await this.keys(Key.ctrl, Key.shift, Key.space);
    await this.call("Marionette:SetContext", { value: "content" });
  }

  waitForPickerFocus() {
    return waitFor("picker focus", () =>
      this.read(
        "document.readyState === 'complete' && document.hasFocus() && " +
          "document.activeElement.matches('div[data-fuzzy-tab-search]')",
      ),
    );
  }

  async find(selector) {
    await this.waitForPickerFocus();
    const element = await this.call("WebDriver:GetActiveElement");
    const root = await this.call("WebDriver:GetShadowRoot", {
      id: Object.values(element)[0],
    });
    const match = await waitFor(selector, async () => {
      const rows = await this.call("WebDriver:FindElementsFromShadowRoot", {
        shadowRoot: Object.values(root)[0],
        using: "css selector",
        value: selector,
      });
      return rows[0];
    });
    return Object.values(match)[0];
  }

  async rect(selector) {
    return this.call("WebDriver:GetElementRect", {
      id: await this.find(selector),
    });
  }
}
