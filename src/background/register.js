import {
  FRAME_STATE,
  HISTORY_PORT,
  PICKER_PORT,
  RUN,
} from "../messaging/types.js";
import { serveSuggestions } from "../suggestions/session.js";
import { SuggestionLimits } from "../suggestions/limits.js";
import { handleAction } from "./actions.js";
import { createLauncher } from "./launcher.js";
import { subscribeTabs } from "./tab-subscription.js";

// Register synchronously so Chrome can wake a suspended worker for any entry point.
/** @param {typeof chrome} api */
export function registerBackground(api) {
  const { runtime } = api;
  const launcher = createLauncher(api);
  const limits = new SuggestionLimits();

  api.action.onClicked.addListener(launcher.trigger);
  api.commands.onCommand.addListener((command, tab) => {
    if (command === "open-fuzzy-tab-search") launcher.trigger(tab);
  });

  runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== runtime.id || !sender.tab) return;
    if (message?.type === FRAME_STATE && message.open === false) {
      launcher.frames.dismiss(sender);
      return;
    }
    if (message?.type !== RUN) return;
    handleAction(message, sender.tab, api, launcher).then(
      () => respond({ ok: true }),
      (error) => respond({ ok: false, error: error.message }),
    );
    return true;
  });

  runtime.onConnect.addListener((port) => {
    if (port.name === HISTORY_PORT) return launcher.frames.connect(port);
    if (port.name !== PICKER_PORT) return;
    const source = port.sender?.tab;
    if (source?.id == null || port.sender?.id !== runtime.id)
      return port.disconnect();

    // Share one read. Suggestions watch for revocation from the outset,
    // independent of how long the initial tab snapshot takes.
    const settings = api.storage.local
      .get(["shortcuts", "onlineSuggestions"])
      .catch(() => undefined);
    subscribeTabs(port, api.tabs, launcher, settings);
    if (source.incognito === false)
      serveSuggestions(port, api, settings, limits);
  });
}
