const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { webcrypto } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "../content.js"), "utf8");
const videoId = "abcdefghijk";

function player(receive, { failToast = false, captions = [], pageUrl, frame = false, blockedFrame = false, wasm = false, paused = false, wasmButtonLabel, dark = false, includeUi = false } = {}) {
  const elements = new Map();
  const errors = [];
  const documentListeners = {};
  const windowListeners = {};
  let onMessage;
  function element() {
    return {
      style: {}, listeners: {}, innerHTML: "", textContent: "",
      contentWindow: { postMessage(data, origin) { this.session = data.session; this.origin = origin; this.message = data; } },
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
    ...(includeUi ? { VISTILL_UI: require("../i18n.js") } : {}),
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
      documentElement: {
        hasAttribute(name) { return dark && name === "dark"; },
        getAttribute(name) { return dark && name === "data-theme" ? "dark" : null; },
      },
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
        if (dark && selector.includes("ytd-app[dark]")) return {};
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
  assert.equal(ui.button.querySelector("span").textContent, "Saved");
  assert.match(ui.button.style.cssText, /rgba\(24,\s*22,\s*19,\s*0\.78\)/);
  assert.match(ui.button.style.cssText, /backdrop-filter:\s*blur\(8px\)/);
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
  const reason = "Supadata API key not configured. Open Vistill Settings.";
  const ui = player(async () => ({ success: false, error: "NO_SUPADATA_KEY", message: reason }));
  await ui.click();
  assert.equal((await ui.command("read")).error, reason);
  assert.equal(ui.button.querySelector("span").textContent, "Try again");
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
  assert.equal(frame.title, "Edit Vistill note");
  assert.equal(frame.src, "chrome-extension://test-extension/note-card.html");
  assert.equal(frame.contentWindow.origin, "chrome-extension://test-extension");
  assert.equal(frame.contentWindow.message.pageDark, false);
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

test("dark players pass pageDark to note-card and style the card frame and toast in Espresso Dark", async () => {
  const ui = player(async (message) => ({
    success: true,
    note: { ...message, text: "Dark theme excerpt.", timestamp: "0:15", videoTitle: "Dark mode clip", timestampedUrl: "https://www.youtube.com/watch?v=abcdefghijk&t=15s" },
  }), { dark: true, includeUi: true });
  await ui.click();
  const frame = ui.elements.get("ytd-note-card");
  assert.equal(frame.contentWindow.message.type, "ytd-open-note");
  assert.equal(frame.contentWindow.message.pageDark, true);
  assert.match(frame.style.cssText, /border-radius:\s*16px/);
  assert.match(frame.style.cssText, /background:\s*#221f1b/i);

  await ui.message({
    action: "showNoteSavedFeedback",
    note: { timestamp: "0:15", videoTitle: "Dark mode clip", text: "Dark theme excerpt.", timestampedUrl: "https://www.youtube.com/watch?v=abcdefghijk&t=15s" },
  });
  const toast = ui.elements.get("ytd-note-toast");
  assert.ok(toast);
  assert.match(toast.style.cssText, /background:\s*#302b25/i);
  assert.match(toast.style.cssText, /color:\s*#f1ece4/i);
  assert.doesNotMatch(toast.innerHTML, /\u2014/);
});

test("note-card resolves Espresso Dark from pageDark under auto theme and honors explicit light override", async () => {
  const noteCardSource = fs.readFileSync(path.join(__dirname, "../note-card.js"), "utf8");
  const topicInputSource = fs.readFileSync(path.join(__dirname, "../note-topic-input.js"), "utf8");
  const vistillUi = require("../i18n.js");

  for (const [storedTheme, pageDark, expectedTheme] of [
    ["auto", true, "dark"],
    ["auto", false, "light"],
    ["light", true, "light"],
    ["dark", false, "dark"],
  ]) {
    const attrs = new Map();
    const elements = new Map();
    function getEl(id) {
      if (!elements.has(id)) {
        elements.set(id, {
          hidden: id === "confirm" || id === "source-platform",
          value: "",
          checked: false,
          textContent: "",
          placeholder: "",
          focus() {},
          addEventListener(type, fn) { this[type] = fn; },
        });
      }
      return elements.get(id);
    }
    const parent = {};
    const context = vm.createContext({
      parent,
      VISTILL_UI: vistillUi,
      window: getEl("window"),
      document: {
        title: "",
        documentElement: {
          lang: "en",
          setAttribute(name, value) { attrs.set(name, value); },
          removeAttribute(name) { attrs.delete(name); },
        },
        getElementById: getEl,
        querySelectorAll: () => [],
        addEventListener() {},
      },
      sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      chrome: {
        storage: {
          local: {
            async get(key) {
              if (key === "ytd_theme") return { ytd_theme: storedTheme };
              if (key === "ytd_options_language") return { ytd_options_language: "en" };
              return {};
            },
          },
          onChanged: { addListener() {} },
        },
        runtime: {
          id: "test-extension",
          onMessage: { addListener() {} },
          async sendMessage(message) {
            if (message.cmd === "read") {
              return {
                success: true,
                note: {
                  id: "note_1",
                  videoId: "bili:BV1GJ411x7h7:p1",
                  videoTitle: "Bilibili clip",
                  timestamp: "0:15",
                  text: "Sample quote",
                  topic: "Tennis",
                  topicSource: "auto",
                  annotation: "",
                },
              };
            }
            return { success: true };
          },
        },
      },
    });
    vm.runInContext(topicInputSource, context);
    vm.runInContext(noteCardSource, context);
    context.window.message({
      source: parent,
      origin: "https://www.bilibili.com",
      data: {
        type: "ytd-open-note",
        session: webcrypto.randomUUID(),
        draftId: webcrypto.randomUUID(),
        pageDark,
      },
    });
    await new Promise(setImmediate);
    assert.equal(attrs.get("data-theme"), expectedTheme);
    assert.equal(getEl("source-platform").hidden, false);
    assert.equal(getEl("source-platform").textContent, "B站");
    assert.equal(getEl("topicOrigin").textContent, "Auto-assigned");
    assert.equal(context.document.title, "Edit Vistill note");
  }
});

test("note-card supports zh-CN copy, YT platform badge, and Cancel closing an unmodified card", async () => {
  const noteCardSource = fs.readFileSync(path.join(__dirname, "../note-card.js"), "utf8");
  const topicInputSource = fs.readFileSync(path.join(__dirname, "../note-topic-input.js"), "utf8");
  const vistillUi = require("../i18n.js");
  const elements = new Map();
  const commands = [];
  function getEl(id) {
    if (!elements.has(id)) {
      elements.set(id, {
        hidden: id === "confirm" || id === "source-platform",
        value: "",
        checked: false,
        textContent: "",
        placeholder: "",
        focus() {},
        addEventListener(type, fn) { this[type] = fn; },
      });
    }
    return elements.get(id);
  }
  const parent = {};
  const context = vm.createContext({
    parent,
    VISTILL_UI: vistillUi,
    window: getEl("window"),
    document: {
      title: "",
      documentElement: { lang: "en", setAttribute() {}, removeAttribute() {} },
      getElementById: getEl,
      querySelectorAll: () => [],
      addEventListener() {},
    },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    chrome: {
      storage: {
        local: {
          async get(key) {
            if (key === "ytd_theme") return { ytd_theme: "auto" };
            if (key === "ytd_options_language") return { ytd_options_language: "zh-CN" };
            return {};
          },
        },
        onChanged: { addListener() {} },
      },
      runtime: {
        id: "test-extension",
        onMessage: { addListener() {} },
        async sendMessage(message) {
          commands.push(message);
          if (message.cmd === "read") {
            return {
              success: true,
              note: {
                id: "note_yt",
                videoId,
                videoTitle: "YouTube talk",
                timestamp: "1:05",
                text: "Key idea",
                topic: "AI",
                topicSource: "auto",
                annotation: "",
              },
            };
          }
          return { success: true };
        },
      },
    },
  });
  vm.runInContext(topicInputSource, context);
  vm.runInContext(noteCardSource, context);
  context.window.message({
    source: parent,
    origin: "https://www.youtube.com",
    data: {
      type: "ytd-open-note",
      session: webcrypto.randomUUID(),
      draftId: webcrypto.randomUUID(),
      pageDark: false,
    },
  });
  await new Promise(setImmediate);
  assert.equal(context.document.documentElement.lang, "zh-CN");
  assert.equal(context.document.title, "编辑 Vistill 笔记");
  assert.equal(getEl("source-platform").hidden, false);
  assert.equal(getEl("source-platform").textContent, "YT");
  assert.equal(getEl("topicOrigin").textContent, "自动归类");
  getEl("cancel").click();
  await new Promise(setImmediate);
  assert.equal(commands.at(-1).cmd, "close");
});
