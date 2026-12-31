import { extension } from "../extension.js";
import { initShortcuts } from "./shortcuts.js";
import { initSuggestionSetting } from "./suggestions.js";

initSuggestionSetting(extension);
initShortcuts(extension);
