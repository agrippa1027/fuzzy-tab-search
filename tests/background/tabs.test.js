import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate as flush } from "node:timers/promises";
import { createExtension } from "../helpers/extension.js";

test("coalesces relevant tab events and detaches listeners on dismiss", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { api, open, updates, connect } = createExtension();
  const picker = connect();
  await flush();
  api.tabs.onUpdated.emit(11, { title: "Private" }, open[2]);
  api.tabs.onUpdated.emit(10, { status: "loading" }, open[1]);
  t.mock.timers.tick(50);
  await flush();
  assert.equal(updates.length, 1);

  open[1].title = "Edited";
  api.tabs.onUpdated.emit(10, { title: open[1].title }, open[1]);
  api.tabs.onMoved.emit();
  t.mock.timers.tick(50);
  await flush();
  assert.equal(updates.length, 2);
  assert.equal(updates[1].tabs[1].title, "Edited");
  api.tabs.onRemoved.emit();
  picker.disconnect();
  assert.equal(api.tabs.onUpdated.size(), 0);
  assert.equal(api.tabs.onMoved.size(), 0);
  t.mock.timers.tick(50);
  await flush();
  assert.equal(updates.length, 2);
});

test("slow tab queries cannot overlap or starve the picker on busy pages", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { api, open, updates, connect } = createExtension();
  const reads = [];
  api.tabs.query = () => new Promise((resolve) => reads.push(resolve));
  const picker = connect();
  for (let i = 0; i < 3; i++) {
    api.tabs.onMoved.emit();
    t.mock.timers.tick(50);
  }
  assert.equal(reads.length, 1);
  reads[0](open);
  await flush();
  assert.equal(updates.length, 1);
  t.mock.timers.tick(50);
  assert.equal(reads.length, 2);
  picker.disconnect();
  reads[1](open);
  await flush();
  assert.equal(updates.length, 1);
});

test("resubscribes after worker suspension without leaking extra listeners", async () => {
  const { api, open, updates, connect, connection } = createExtension();
  const picker = connect();
  await flush();
  open[0].title = "Changed";
  connection.suspend();
  await flush();
  assert.equal(updates.length, 2);
  assert.equal(updates[1].tabs[0].title, "Changed");
  assert.equal(api.tabs.onUpdated.size(), 1);
  picker.disconnect();
  assert.equal(api.tabs.onUpdated.size(), 0);
});
