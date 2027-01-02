import assert from "node:assert/strict";
import { registerBackground } from "../../src/background/register.js";
import { onToggle, connectPicker } from "../../src/messaging/picker.js";

export function event() {
  const listeners = new Set();
  return {
    addListener: (fn) => listeners.add(fn),
    removeListener: (fn) => listeners.delete(fn),
    emit: (...args) => [...listeners].map((fn) => fn(...args)),
    size: () => listeners.size,
  };
}

function message(event, payload, sender) {
  return new Promise((respond) => {
    const replies = event.emit(payload, sender, respond);
    if (!replies.includes(true)) respond(undefined);
  });
}

// Pair the worker and picker runtimes. Keep the latest connection accessible
// so a test can simulate suspension or send a message outside the picker API.
function runtimes(tab) {
  const runtime = {
    id: "finder",
    getURL: (name) => "moz-extension://finder/" + name,
    onMessage: event(),
    onConnect: event(),
  };
  const sender = { id: runtime.id, tab };
  const connection = {};
  const client = {
    id: runtime.id,
    onMessage: event(),
    sendMessage: (msg) => message(runtime.onMessage, msg, sender),
    connect({ name }) {
      const worker = {
        name,
        sender,
        onMessage: event(),
        onDisconnect: event(),
      };
      const picker = { onMessage: event(), onDisconnect: event() };
      worker.postMessage = (data) => picker.onMessage.emit(data);
      picker.postMessage = (data) => worker.onMessage.emit(data);
      worker.disconnect = () => picker.onDisconnect.emit();
      picker.disconnect = () => worker.onDisconnect.emit();
      connection.fromPicker = worker.onMessage;
      connection.suspend = () => {
        picker.disconnect();
        worker.disconnect();
      };
      runtime.onConnect.emit(worker);
      return picker;
    },
  };
  return { runtime, client, sender, connection };
}

function fakeTabs(open, calls, client) {
  let nextId = 12;
  return {
    onUpdated: event(),
    onRemoved: event(),
    onMoved: event(),
    async get(id) {
      const tab = open.find((tab) => tab.id === id);
      if (!tab) throw new Error("Missing tab");
      return tab;
    },
    async query({ active }) {
      return active ? [open[0]] : open;
    },
    async sendMessage(id, payload) {
      await this.get(id);
      if (!client.onMessage.size()) throw new Error("No receiver");
      return message(client.onMessage, payload, { id: client.id });
    },
    async create(options) {
      calls.push(["create", options]);
      const source = open.find((tab) => tab.windowId === options.windowId);
      const tab = { ...source, ...options, id: nextId++ };
      open.push(tab);
      return tab;
    },
    async remove(id) {
      calls.push(["remove", id]);
    },
    async update(id, changes) {
      calls.push(["update", id, changes]);
    },
  };
}

export function createExtension() {
  const first = {
    id: 7,
    index: 0,
    windowId: 1,
    active: true,
    incognito: false,
  };
  const open = [
    first,
    { ...first, id: 10, windowId: 2, favIconUrl: "https://example.org/icon" },
    { ...first, id: 11, windowId: 3, incognito: true },
  ];
  const calls = [];
  const { runtime, client, sender, connection } = runtimes(first);
  const api = {
    runtime,
    tabs: fakeTabs(open, calls, client),
    permissions: { contains: async () => false, onRemoved: event() },
    commands: { onCommand: event() },
    storage: { local: { get: async () => ({}) }, onChanged: event() },
    action: { onClicked: event() },
    scripting: {
      async executeScript() {
        throw new Error("Restricted page");
      },
    },
    windows: {
      async update(id, changes) {
        calls.push(["focus", id, changes]);
      },
    },
  };
  registerBackground(api);

  const updates = [];
  const connect = (onSuggestionsChanged) =>
    connectPicker(client, {
      onError: assert.fail,
      onSuggestionsChanged,
      onTabs: (snapshot) => updates.push(snapshot),
    });
  return {
    api,
    sender,
    calls,
    open,
    updates,
    connect,
    onToggle: (callback) => onToggle(client, callback),
    connection,
  };
}
