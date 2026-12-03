const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

test("an update reconnects stale watch pages and leaves running or unrelated tabs alone", async () => {
  const pings = [];
  const injections = [];
  let update;
  const listener = { addListener() {} };
  const chrome = {
    runtime: {
      onInstalled: { addListener(handler) { update = handler; } },
      onStartup: listener, onMessage: listener,
    },
    storage: { local: { async setAccessLevel() {} } },
    sidePanel: { async setPanelBehavior() {}, async setOptions() {} },
    tabs: {
      onUpdated: listener,
      async query() {
        return [
          { id: 1, url: "https://www.youtube.com/watch?v=abcdefghijk" },
          { id: 2, url: "https://www.youtube.com/watch?v=bcdefghijkl" },
          { id: 3, url: "https://www.youtube.com/feed/subscriptions" },
        ];
      },
      async sendMessage(id, message) {
        assert.equal(message.action, "playerReady");
        pings.push(id);
        if (id === 1) throw new Error("Receiving end does not exist");
        return { ready: true };
      },
    },
    scripting: { async executeScript(request) { injections.push(structuredClone(request)); } },
  };
  const source = fs.readFileSync(path.join(__dirname, "..", "background.js"), "utf8");
  vm.runInNewContext(source, {
    chrome, URL, console, importScripts() {}, YTD_SETTINGS: require("../settings.js"),
  });
  await update({ reason: "update" });
  assert.deepEqual(pings.sort(), [1, 2]);
  assert.deepEqual(injections, [{ target: { tabId: 1 }, files: ["settings.js", "i18n.js", "content.js"] }]);
});
