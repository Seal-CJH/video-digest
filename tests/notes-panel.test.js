const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { webcrypto } = require("node:crypto");

const source = fs.readFileSync(path.join(__dirname, "..", "sidepanel.js"), "utf8");
const topicInput = fs.readFileSync(path.join(__dirname, "..", "note-topic-input.js"), "utf8");

function panel(sendMessage) {
  const elements = new Map();
  const document = {
    addEventListener() {},
    querySelectorAll() { return []; },
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, {
        style: {}, value: "",
        addEventListener(type, listener) { this["on" + type] = listener; },
        showModal() { this.open = true; }, close() { this.open = false; },
        focus() { document.activeElement = this; },
      });
      return elements.get(id);
    },
  };
  const context = vm.createContext({
    console, document, crypto: webcrypto, setTimeout() {}, clearTimeout() {}, YTD_SETTINGS: require("../settings.js"),
    chrome: { storage: { local: { async get() { return {}; } } },
      tabs: { onUpdated: { addListener() {} } }, runtime: { sendMessage } },
  });
  vm.runInContext(topicInput, context);
  vm.runInContext(source, context);
  vm.runInContext('currentVideoId = "abcdef12345"; currentVideoTitle = "Groundstrokes";', context);
  return { context, document };
}

test("a captured passage opens for typing immediately and keeps the draft across a failed save", async () => {
  const messages = [];
  let failFirstCapture;
  const { context, document } = panel(async (message) => {
    messages.push(message);
    if (messages.length === 1) return new Promise((resolve) => { failFirstCapture = resolve; });
    if (message.action === "saveNote") return { success: true, note: { id: "note_1" } };
    return { success: true };
  });
  const get = (id) => document.getElementById(id);
  const session = context.openExcerptNote({ text: "Step into the ball.", seconds: 28 });
  assert.equal(get("noteEditor").open, true);
  assert.equal(document.activeElement, get("noteAnnotation"));
  get("noteAnnotation").value = "提前准备";
  get("noteTopic").value = "网球正手";
  get("noteTopic").oninput();
  failFirstCapture({ success: false, error: "Chrome storage is full." });
  await session;
  assert.equal(messages[0].quoteText, "Step into the ball.");
  assert.equal(messages[0].timestamp, 28);
  assert.equal(get("saveNoteEdit").disabled, false);
  assert.equal(get("noteEditorStatus").textContent, "Chrome storage is full.");
  await context.submitNoteEdit({ preventDefault() {} });
  assert.equal(messages[1].captureId, messages[0].captureId);
  assert.equal(messages[2].action, "updateNote");
  assert.equal(messages[2].noteId, "note_1");
  assert.equal(messages[2].annotation, "提前准备");
  assert.equal(messages[2].topic, "网球正手");
  assert.equal(messages[2].topicEdited, true);
  assert.equal(get("noteEditor").open, false);
});

test("a new excerpt pauses its own tab before saving, while editing a saved note leaves playback alone", async () => {
  const actions = [];
  const { context, document } = panel(async message => {
    actions.push(message.action);
    return { success: true, note: { id: "saved" } };
  });
  context.chrome.tabs.sendMessage = async (tabId, message, options) => {
    assert.equal(tabId, 42);
    assert.equal(message.videoId, "abcdef12345");
    assert.equal(options.frameId, 0);
    actions.push(message.action);
  };
  vm.runInContext("youtubeTabId = 42;", context);
  await context.openExcerptNote({ text: "Selected passage.", seconds: 20 });
  assert.deepEqual(actions, ["pauseForNote", "saveNote"]);
  document.getElementById("noteEditor").close();
  context.openNoteEditor({ id: "saved", text: "Selected passage." });
  assert.deepEqual(actions, ["pauseForNote", "saveNote"]);
});

test("automatic filing appears in the editor and saving a thought leaves ownership of the topic intact", async () => {
  const messages = [];
  const { context, document } = panel(async message => {
    messages.push(message);
    if (message.action === "saveNote") return {
      success: true, note: { id: "note_slice", topic: "Tennis slice", topicSource: "auto" },
    };
    return { success: true };
  });
  await context.openExcerptNote({ text: "Keep the backswing short.", seconds: 10 });
  assert.equal(document.getElementById("noteTopic").value, "Tennis slice");
  assert.equal(document.getElementById("noteTopicOrigin").textContent, "Auto-assigned");
  document.getElementById("noteAnnotation").value = "Try this.";
  await context.submitNoteEdit({ preventDefault() {} });
  assert.equal(messages[1].topicEdited, false);
});

test("clearing an inherited topic remains an explicit choice when an automatic update arrives", async () => {
  const messages = [];
  const { context, document } = panel(async message => {
    messages.push(message);
    return { success: true };
  });
  context.openNoteEditor({ id: "note_slice", topic: "Tennis slice", topicSource: "auto" });
  const field = document.getElementById("noteTopic");
  field.value = "";
  field.oninput();
  vm.runInContext('noteTopicInput.apply({ topic: "Tennis slice", topicSource: "auto" });', context);
  assert.equal(field.value, "");
  assert.equal(document.getElementById("noteTopicOrigin").textContent, "");
  await context.submitNoteEdit({ preventDefault() {} });
  assert.equal(messages[0].topicEdited, true);
  assert.equal(messages[0].topic, "");
});

test("a video without a full transcript still allows opening Notes and returning to its error state", () => {
  const { context, document } = panel();
  vm.runInContext("startPlaybackTracking = stopPlaybackTracking = () => {};", context);
  context.showState("error");
  assert.equal(document.getElementById("tabsNav").style.display, "flex");
  context.switchTab("notes");
  assert.equal(document.getElementById("resultsState").style.display, "block");
  assert.equal(document.getElementById("errorState").style.display, "none");
  context.switchTab("transcript");
  assert.equal(document.getElementById("errorState").style.display, "block");
  assert.equal(document.getElementById("resultsState").style.display, "none");
});

test("a Bilibili part without captions offers a retry and keeps local notes openable without keys", async () => {
  const id = "bili:BV161TT6gE7L:p3";
  const messages = [];
  const { context, document } = panel(async (message) => {
    messages.push(message);
    if (message.action === "getNotes") return { success: true, notes: [] };
    if (message.action === "getVideoInfo") return { title: "单板进阶", channelName: "教练" };
    if (message.action === "fetchTranscript") return { success: false, error: "BILIBILI_NO_SUBTITLES" };
    throw new Error("Unexpected message " + message.action);
  });
  const tabs = ["transcript", "overview", "notes"].map(tab => ({
    dataset: { tab }, classList: { toggle() {} },
  }));
  document.querySelectorAll = selector => selector === ".tab" ? tabs : [];
  context.YTD_DIGEST_CACHE = { read: async () => null };
  vm.runInContext("panelConfig = {hasAiKey:false, hasSupadataKey:false}; youtubeTabId = 7; renderNotes = () => {};", context);
  await context.handleVideoUrl("https://www.bilibili.com/video/BV161TT6gE7L/?p=3&t=123");
  assert.equal(tabs.some(tab => tab.hidden), false);
  assert.equal(document.getElementById("errorTitle").textContent, "No subtitles for this part");
  assert.equal(document.getElementById("errorBtn").textContent, "Try Again");
  assert.equal(document.getElementById("errorNotesBtn").hidden, false);
  assert.equal(document.getElementById("errorNotesBtn").textContent, "Open Notes");
  context.switchTab("notes");
  assert.equal(document.getElementById("resultsState").style.display, "block");
  assert.equal(document.getElementById("videoTitle").textContent, "单板进阶");
  assert.deepEqual(messages.map(message => message.action), ["getNotes", "getVideoInfo", "fetchTranscript"]);
  assert.equal(messages[1].videoId, id);
});

test("a screenshot is read on demand and can be viewed at its original size", async () => {
  const messages = [];
  const dataUrl = "data:image/jpeg;base64,/9j/2Q==";
  const { context, document } = panel(async message => {
    messages.push(message);
    return { success: true, dataUrl };
  });
  document.createElement = () => ({
    addEventListener(name, fn) { this[name] = fn; },
    setAttribute(name, value) { this[name] = value; },
    append(image) { this.image = image; },
    classList: { toggle() { return true; } },
  });
  const view = { childElementCount: 0, replaceChildren(button) { this.button = button; this.childElementCount = 1; } };
  const details = { querySelector: () => view, addEventListener(name, fn) { this[name] = fn; } };
  context.setupScreenshotViewer(details, { id: "note_1", timestamp: "1:15", videoTitle: "示意图" });
  await details.toggle();
  assert.equal(messages.length, 0);
  details.open = true;
  await details.toggle();
  assert.equal(messages[0].action, "getNoteScreenshot");
  assert.equal(messages[0].noteId, "note_1");
  assert.equal(view.button.image.src, dataUrl);
  assert.ok(view.button.image.alt.includes("1:15"));
  assert.equal(view.button["aria-pressed"], "false");
  view.button.click();
  assert.equal(view.button["aria-pressed"], "true");
  await details.toggle();
  assert.equal(messages.length, 1);
});

test("returning from Notes and repeated visibility events share the pending transcript translation", async () => {
  const requests = [];
  const observers = [];
  const { context, document } = panel(message => new Promise(resolve => requests.push({ message, resolve })));
  const tick = () => new Promise(setImmediate);
  const row = { dataset: { segmentIndex: "0" }, classList: { contains: () => false, toggle() {}, add() {}, remove() {} },
    querySelector: () => null };
  Object.assign(context, {
    row, window: { getSelection: () => null }, CSS: { escape: value => value },
    requestAnimationFrame: fn => fn(), YTD_DIGEST_CACHE: { async update() {} },
    IntersectionObserver: class {
      constructor(callback) { observers.push(() => callback([{ isIntersecting: true, target: row }])); }
      observe() {}
      disconnect() {}
    },
  });
  document.querySelector = () => row;
  document.getElementById("langSpinner").classList = { toggle() {} };
  vm.runInContext(`
    currentTranscript = [{ start: 0, text: "Keep the racket level." }];
    currentTranscriptMode = "zh"; digestState = "results";
    renderTranscriptModeRows = () => [row];
    startPlaybackTracking = stopPlaybackTracking = () => {};
  `, context);

  await context.translateTranscript();
  await tick();
  assert.equal(requests.length, 1);
  observers[0]();
  context.switchTab("notes");
  context.switchTab("transcript");
  observers[1]();
  await tick();
  assert.equal(requests.length, 1);
  requests[0].resolve({ success: false, error: "Temporary provider failure" });
  await tick();
  assert.equal(requests.length, 1);

  context.retryTranslationSegment(0, 0);
  await tick();
  assert.equal(requests.length, 2);
  const [{ id }] = requests[1].message.content.segments;
  requests[1].resolve({ success: true, translatedContent: { segments: [{ id, text: "拍面保持水平。" }] } });
  await tick();
  observers[1]();
  await tick();
  assert.equal(requests.length, 2);
  assert.deepEqual(Array.from(vm.runInContext("transcriptParagraphCache.values()", context)), ["拍面保持水平。"]);
});

test("overlapping batches share only requests for the same video, language and source segment", async () => {
  const requests = [];
  const { context } = panel(message => new Promise(resolve => requests.push({ message, resolve })));
  const first = { id: "one", text: "First sentence." };
  const second = { id: "two", text: "Second sentence." };
  const work = [
    context.sharedTranscriptTranslations([first], "video-a", "zh"),
    context.sharedTranscriptTranslations([first, second], "video-a", "zh"),
    context.sharedTranscriptTranslations([first], "video-b", "zh"),
    context.sharedTranscriptTranslations([first], "video-a", "other-language"),
    context.sharedTranscriptTranslations([{ ...first, text: "Revised sentence." }], "video-a", "zh"),
  ];
  assert.equal(requests.length, 5);
  assert.deepEqual(Array.from(requests[1].message.content.segments, item => item.id), ["two"]);
  requests.forEach(({ message, resolve }, i) => resolve({ success: true, translatedContent: {
    segments: message.content.segments.map(({ id }) => ({ id, text: String(i) })),
  } }));
  const results = await Promise.all(work);
  assert.deepEqual(results.map(items => Array.from(items, item => item.text)), [["0"], ["0", "1"], ["2"], ["3"], ["4"]]);
});

test("deleting a note offers a 5-second undo window before committing storage deletion", async () => {
  const deleted = [];
  const timers = new Map();
  let nextTimer = 0;
  const { context, document } = panel(async (message) => {
    if (message.action === "deleteNote") deleted.push(message.noteId);
    return { success: true };
  });
  context.setTimeout = (fn, delay) => {
    const id = ++nextTimer;
    timers.set(id, { fn, delay });
    return id;
  };
  context.clearTimeout = (id) => timers.delete(id);
  vm.runInContext(`
    savedNotes = [
      { id: "note_a", videoId: "abcdef12345", text: "First" },
      { id: "note_b", videoId: "abcdef12345", text: "Second" },
    ];
    renderNotes = () => { updateNotesTabCount(); };
  `, context);

  context.scheduleNoteDeletion("note_a");
  assert.deepEqual(Array.from(context.notesInView(), (n) => n.id), ["note_b"]);
  assert.equal(document.getElementById("notesUndoToast").hidden, false);
  assert.equal(document.getElementById("notesTabCount").textContent, "1");
  assert.equal(deleted.length, 0);
  assert.equal([...timers.values()][0].delay, 5000);

  context.undoNoteDeletion();
  assert.equal(timers.size, 0);
  assert.equal(document.getElementById("notesUndoToast").hidden, true);
  assert.deepEqual(Array.from(context.notesInView(), (n) => n.id), ["note_a", "note_b"]);
  assert.equal(deleted.length, 0);

  context.scheduleNoteDeletion("note_a");
  context.scheduleNoteDeletion("note_b");
  assert.deepEqual(deleted, ["note_a"]);
  const remaining = [...timers.values()][0];
  await remaining.fn();
  assert.deepEqual(deleted, ["note_a", "note_b"]);
  assert.equal(document.getElementById("notesUndoToast").hidden, true);
});
