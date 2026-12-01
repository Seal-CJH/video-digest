const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { webcrypto } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "../content.js"), "utf8");
const videoId = "abcdefghijk";

function player(receive, { failToast = false, captions = [], pageUrl, frame = false, blockedFrame = false, wasm = false, paused = false, wasmButtonLabel } = {}) {
  const elements = new Map();
  const errors = [];
  const documentListeners = {};
  const windowListeners = {};
  let onMessage;
  function element() {
    return {
      style: {}, listeners: {}, innerHTML: "", textContent: "",
      contentWindow: { postMessage(data, origin) { this.session = data.session; this.origin = origin; } },
      addEventListener(type, callback) { this.listeners[type] = callback; },
      appendChild(child) { child.isConnected = true; elements.set(child.id, child); },
      querySelector(selector) {
        if (selector === "span") return this.label ||= element();
        return element();
      },
      setAttribute(name, value) { this[name] = value; },
      remove() { this.isConnected = false; elements.delete(this.id); },
      focus() { this.focused = (this.focused || 0) + 1; },
      showPopover() { this.shown = true; },
      hidePopover() { this.shown = false; },
      getBoundingClientRect() { return { right: 500, bottom: 100, width: 50, height: 20 }; },
    };
  }
  const container = element();
  container.matches = () => false;
  container.querySelectorAll = () => captions.map(({ text, visible }) => ({
    textContent: text,
    checkVisibility: () => visible,
  }));
  const video = {
    localName: wasm ? "bwp-video" : "video",
    currentTime: wasm ? undefined : 18.4,
    duration: 120,
    readyState: 4,
    videoWidth: frame ? 1920 : 0, videoHeight: frame ? 1080 : 0,
    closest(selector) { return /#movie_player|#bilibili-player/.test(selector) ? container : null; },
  };
  const playbackEvents = [];
  if (!wasm) Object.assign(video, {
    paused,
    pause() { this.paused = true; playbackEvents.push("pause"); },
    async play() { this.paused = false; playbackEvents.push("play"); },
  });
  const wasmButton = {
    getAttribute(name) { return name === "aria-label" ? wasmButtonLabel : null; },
    click() { playbackEvents.push("toggle"); },
  };
  container.querySelector = selector => selector === ".bpx-player-ctrl-play" ? wasmButton : video;
  const drawnAt = [];
  const context = vm.createContext({
    crypto: webcrypto,
    YTD_SETTINGS: require("../settings.js"),
    chrome: { runtime: {
      id: "test-extension", getURL: (file) => "chrome-extension://test-extension/" + file,
      sendMessage: receive, onMessage: { addListener(listener) { onMessage = listener; } },
    } },
    window: {
      location: new URL(pageUrl || "https://www.youtube.com/watch?v=" + videoId),
      addEventListener(type, listener) { windowListeners[type] = listener; }, removeEventListener() {},
      getComputedStyle: () => ({ position: "relative" }),
    },
    document: {
      readyState: "loading", removeEventListener() {},
      addEventListener(type, callback) { documentListeners[type] = callback; },
      head: element(),
      body: { appendChild(child) {
        if (failToast) throw new Error("Test page could not display the toast");
        child.isConnected = true;
        child.parentElement = this;
        elements.set(child.id, child);
        child.listeners.load?.();
      } },
      createElement(tag) {
        if (tag !== "canvas") return element();
        return {
          getContext: () => ({ drawImage(source, x, y, width, height) {
            assert.equal(source, video);
            assert.deepEqual([width, height], [1280, 720]);
            drawnAt.push(source.currentTime);
          } }),
          toDataURL(type) {
            assert.equal(type, "image/jpeg");
            if (blockedFrame) throw new Error("Tainted canvas");
            return "data:image/jpeg;base64,dGVzdA==";
          },
        };
      },
      getElementById: (id) => elements.get(id),
      querySelectorAll() { return []; },
      querySelector(selector) {
        if (selector.includes(".bpx-player-ctrl-time-current")) return { textContent: "00:18" };
        if (selector.includes("#bilibili-player") || selector === ".bpx-player-video-area") return container;
        if (selector.includes("#movie_player")) return container;
        if (selector.includes("video.html5-main-video")) return video;
        if (selector.includes("h1.")) return { textContent: "Test lesson" };
        return null;
      },
    },
    console: { warn: (...args) => errors.push(args), error: (...args) => errors.push(args) },
    MutationObserver: class { observe() {} },
    setTimeout() {}, clearTimeout() {},
  });
  vm.runInContext(source, context);
  documentListeners.DOMContentLoaded();
  const button = elements.get("ytd-note-button");
  return {
    button, elements, errors, video, drawnAt, playbackEvents,
    navigate(url) { context.window.location.href = url; windowListeners.popstate?.(); },
    message(message) { return new Promise(resolve => onMessage(message, { id: "test-extension" }, resolve)); },
    command(cmd, session = elements.get("ytd-note-card")?.contentWindow.session) {
      return new Promise(resolve => onMessage(
        { action: "playerCardCommand", session, cmd }, { id: "test-extension" }, resolve,
      ));
    },
    pressN: (isTrusted = true) => windowListeners.keydown({ isTrusted, key: "n", preventDefault() {}, stopPropagation() {} }),
    click: (isTrusted = true, target = button) => documentListeners.click({
      isTrusted, target: { closest: () => target }, preventDefault() {}, stopImmediatePropagation() {},
    }),
  };
}

test("player controls require trusted input on the tracked button or note shortcut", async () => {
  const ui = player(() => assert.fail("Unexpected capture request"));
  await ui.click(false);
  ui.pressN(false);
  await ui.click(true, { id: "ytd-note-button" });
  assert.equal(ui.playbackEvents.length, 0);
  assert.equal(ui.drawnAt.length, 0);
});

test("a saved player note stays saved if the page cannot display its confirmation", async () => {
  const notes = [];
  const ui = player(async (message) => {
    assert.equal(message.action, "saveNote");
    assert.equal(message.videoId, videoId);
    assert.equal(message.timestamp, 15);
    assert.equal(Object.hasOwn(message, "visibleCaption"), false);
    assert.equal(Object.hasOwn(message, "visibleCaptionTimestamp"), false);
    const note = { ...message, text: "Follow through.", timestamp: "0:15" };
    notes.push(note);
    return { success: true, note };
  }, { failToast: true });
  await ui.click();
  assert.equal(notes.length, 1);
  assert.equal(ui.button.querySelector("span").textContent, "SAVED");
});

test("player saves only the on-screen caption at its actual playback timestamp", async () => {
  let sent;
  const ui = player(async (message) => {
    sent = message;
    return { success: true, note: { ...message, text: "Prepare early.", timestamp: "0:18" } };
  }, { captions: [
    { text: "Earlier subtitle", visible: false },
    { text: "Prepare", visible: true },
    { text: " early.", visible: true },
  ] });
  await ui.click();
  assert.equal(sent.visibleCaption, "Prepare early.");
  assert.equal(sent.visibleCaptionTimestamp, 18);
  assert.equal(sent.timestamp, 15);
});

test("a rejected player save displays the actionable reason from the worker", async () => {
  const reason = "Supadata API key not configured. Open Video Digest Settings.";
  const ui = player(async () => ({ success: false, error: "NO_SUPADATA_KEY", message: reason }));
  await ui.click();
  assert.equal((await ui.command("read")).error, reason);
});

test("an invalidated player button tells the user how to reconnect the tab", async () => {
  const ui = player(async () => { throw new Error("Extension context invalidated."); });
  await ui.click();
  assert.match((await ui.command("read")).error, /refresh this youtube tab/i);
});

test("the player opens its editor while capture is pending, keeping one draft across repeated clicks", async () => {
  let resolveSave;
  const messages = [];
  const ui = player(message => {
    messages.push(message);
    return new Promise(resolve => { resolveSave = resolve; });
  });
  const saving = ui.click();
  const frame = ui.elements.get("ytd-note-card");
  assert.ok(frame.isConnected);
  assert.equal(frame.src, "chrome-extension://test-extension/note-card.html");
  assert.equal(frame.contentWindow.origin, "chrome-extension://test-extension");
  const reading = ui.command("read");
  await ui.click();
  assert.equal(messages.length, 1);
  assert.ok(frame.focused > 1);
  assert.equal((await ui.command("close", "another-session")).success, false);
  const note = { id: "note_test", text: "Move early.", annotation: "", topic: "" };
  resolveSave({ success: true, note });
  assert.equal((await reading).note, note);
  await saving;
  await ui.command("close");
  assert.equal(frame.isConnected, false);
});

test("retrying a failed player capture keeps the same id and original playback time", async () => {
  const messages = [];
  const ui = player(async message => {
    messages.push(message);
    return messages.length === 1
      ? { success: false, error: "Temporary failure" }
      : { success: true, note: { id: "note_after_retry", text: "Move early." } };
  });
  await ui.click();
  ui.video.currentTime = 42;
  assert.ok((await ui.command("retry")).success);
  assert.ok((await ui.command("retry")).success);
  assert.equal(messages.length, 2);
  assert.equal(messages[1].timestamp, 15);
  assert.equal(messages[0].captureId, messages[1].captureId);
  assert.notEqual(messages[0].captureId, ui.elements.get("ytd-note-card").contentWindow.session);
});

test("Bilibili notes bind the displayed part, caption and optional frame at the instant of capture", async () => {
  let saved;
  const ui = player(async (message) => {
    saved = message;
    return { success: true, note: { id: "note_1", timestamp: "0:18" } };
  }, {
    pageUrl: "https://www.bilibili.com/video/BV1GJ411x7h7/?p=2",
    captions: [{ text: "教学片段", visible: true }], frame: true,
  });
  await ui.click();
  ui.video.currentTime = 32;
  const result = await ui.command("read");
  assert.equal(saved.videoId, "bili:BV1GJ411x7h7:p2");
  assert.equal(saved.playbackSeconds, 18.4);
  assert.equal(saved.timestamp, 18);
  assert.equal(saved.visibleCaption, "教学片段");
  assert.equal(Object.hasOwn(saved, "screenshot"), false);
  assert.deepEqual(ui.drawnAt, [18.4]);
  assert.equal(result.screenshot, "data:image/jpeg;base64,dGVzdA==");
  assert.equal(result.screenshotSeconds, 18);
  assert.equal((await ui.message({ action: "seekTo", videoId: saved.videoId, seconds: 6 })).success, true);
  assert.equal(ui.video.currentTime, 6);
  assert.equal(await ui.message({ action: "seekTo", videoId: "bili:BV1GJ411x7h7:p1", seconds: 2 }), null);
  assert.equal(ui.video.currentTime, 6);
});

test("a blocked or unsupported frame leaves the Bilibili timestamp note usable", async () => {
  for (const wasm of [true, false]) {
    let saved;
    const ui = player(async message => {
      saved = message;
      return { success: true, note: { id: "note_2", timestamp: "0:18" } };
    }, { pageUrl: "https://www.bilibili.com/video/BV1GJ411x7h7/", frame: true, blockedFrame: true, wasm });
    await ui.click();
    const result = await ui.command("read");
    assert.ok(result.success);
    assert.equal(result.screenshot, null);
    assert.match(result.screenshotError, wasm ? /decoder/i : /blocked/i);
    assert.equal(saved.timestamp, 18);
    assert.equal(saved.videoId, "bili:BV1GJ411x7h7:p1");
  }
});

test("moving between Bilibili parts hides the first draft and restores its exact iframe on return", async () => {
  const page = "https://www.bilibili.com/video/BV1GJ411x7h7/";
  const captures = [];
  const ui = player(async message => {
    captures.push(message);
    return { success: true, note: { videoId: message.videoId } };
  }, { pageUrl: page });
  await ui.click();
  const first = ui.elements.get("ytd-note-card");
  ui.navigate(page + "?p=2");
  assert.equal(first.shown, false);
  ui.video.currentTime = 6;
  await ui.click();
  const second = ui.elements.get("ytd-note-card");
  assert.notEqual(second, first);
  assert.equal(second.shown, true);
  assert.deepEqual(captures.map(item => item.videoId), ["bili:BV1GJ411x7h7:p1", "bili:BV1GJ411x7h7:p2"]);
  assert.equal((await ui.command("read", second.contentWindow.session)).note.videoId, captures[1].videoId);
  ui.navigate(page);
  assert.equal(first.shown, true);
  assert.equal(second.shown, false);
  await ui.click();
  assert.equal(captures.length, 2);
  assert.equal((await ui.command("read", first.contentWindow.session)).note.videoId, captures[0].videoId);
});

test("Note and N pause before storage, retain the captured frame, and keep playback paused on close", async () => {
  for (const pageUrl of [undefined, "https://www.bilibili.com/video/BV1GJ411x7h7/?p=3"]) {
    for (const entry of ["click", "pressN"]) {
      let finish;
      const ui = player(message => {
        assert.deepEqual(ui.playbackEvents, ["pause"]);
        assert.equal(message.playbackSeconds, 18.4);
        assert.deepEqual(ui.drawnAt, [18.4]);
        return new Promise(resolve => { finish = resolve; });
      }, { frame: true, pageUrl });
      const opening = ui[entry]();
      assert.ok(ui.video.paused);
      assert.equal(ui.video.currentTime, 18.4);
      finish({ success: true, note: { id: "paused" } });
      await opening;
      await ui.command("close");
      assert.ok(ui.video.paused);
      assert.deepEqual(ui.playbackEvents, ["pause"]);
    }
  }
});

test("pausing for an excerpt respects the current part and never toggles a paused player", async () => {
  const pageUrl = "https://www.bilibili.com/video/BV1GJ411x7h7/?p=2";
  const current = { action: "pauseForNote", videoId: "bili:BV1GJ411x7h7:p2" };
  const ui = player(async () => ({ success: true, note: {} }), { pageUrl });
  await ui.message({ ...current, videoId: "bili:BV1GJ411x7h7:p1" });
  await ui.message({ action: "pauseForNote" });
  assert.deepEqual(ui.playbackEvents, []);
  await ui.message(current);
  await ui.click();
  assert.deepEqual(ui.playbackEvents, ["pause"]);
  assert.equal(ui.video.currentTime, 18.4);
  for (const [label, events] of [["暂停 (空格)", ["toggle"]], ["播放", []], ["暂停/播放", []], [null, []]]) {
    const wasmPlayer = player(async () => ({ success: true, note: {} }), { pageUrl, wasm: true, wasmButtonLabel: label });
    await wasmPlayer.click();
    assert.deepEqual(wasmPlayer.playbackEvents, events);
    assert.ok((await wasmPlayer.command("read")).success);
  }
});
