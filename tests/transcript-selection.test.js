const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(
  path.resolve(__dirname, "..", "sidepanel.js"),
  "utf8",
);

test("all timestamped transcript row clicks use the selection-aware seek helper", () => {
  assert.match(
    source,
    /function hasNonCollapsedTextSelection\(\)[\s\S]*?selection\.rangeCount > 0 && !selection\.isCollapsed/,
  );
  assert.match(
    source,
    /function seekFromTranscriptEntryClick\(event, seconds\)[\s\S]*?if \(hasNonCollapsedTextSelection\(\)\) \{[\s\S]*?event\.preventDefault\(\);[\s\S]*?event\.stopPropagation\(\);[\s\S]*?return;[\s\S]*?\}[\s\S]*?seekTo\(seconds\);/,
  );

  const guardedRowHandlers = source.match(
    /div\.addEventListener\("click", \(event\) =>\s+seekFromTranscriptEntryClick\(event, group\.start\),\s+\);/g,
  );
  assert.equal(
    guardedRowHandlers?.length,
    1,
    "raw transcript rows must use the guard",
  );
  assert.match(
    source,
    /div\.addEventListener\("click", \(event\) =>\s+seekFromTranscriptEntryClick\(event, segment\.start\),\s+\);/,
    "translated-only and bilingual rows must use the guard",
  );
  assert.doesNotMatch(
    source,
    /div\.addEventListener\("click", \(\) => seekTo\(group\.start\)\);/,
  );
});

test("the Explain tooltip preserves selection and contains pointer events", () => {
  assert.match(
    source,
    /tooltip\.addEventListener\("mousedown", \(event\) => \{\s+event\.preventDefault\(\);\s+event\.stopPropagation\(\);/,
  );
  assert.match(
    source,
    /tooltip\.addEventListener\("mouseup", \(event\) => \{\s+event\.stopPropagation\(\);/,
  );
  assert.match(
    source,
    /\.addEventListener\("click", async \(event\) => \{\s+event\.preventDefault\(\);\s+event\.stopPropagation\(\);/,
  );
});

const vm = require("node:vm");

function loadInteractionHandlers(globals = {}) {
  const sandbox = vm.createContext({
    document: { addEventListener() {} },
    chrome: { tabs: { onUpdated: { addListener() {} } } },
    ...globals,
  });
  vm.runInContext(source, sandbox);
  return sandbox;
}

test("switching between Transcript and Notes preserves only the transcript position", () => {
  const viewport = { scrollTop: 240, classList: { remove() {} } };
  const follow = { style: {} };
  let cleared = 0;
  let dismissed = 0;
  const app = loadInteractionHandlers({
    document: {
      addEventListener() {},
      querySelectorAll: () => [],
      getElementById: id => id === "contentArea" ? viewport : follow,
    },
    window: { getSelection: () => ({ removeAllRanges() { cleared++; } }) },
    requestAnimationFrame: callback => callback(),
    showDismissed() { dismissed++; },
  });
  Object.assign(app, {
    transcriptTabIsActive: () => vm.runInContext('activePanelTab === "transcript"', app),
    startPlaybackTracking() {}, closeExplanation() {}, showState() {},
  });
  vm.runInContext('currentVideoId = "lecture_A"; digestState = "results"; transcriptActions = { dismiss: showDismissed };', app);
  app.switchTab("notes");
  assert.equal(viewport.scrollTop, 0);
  assert.equal(cleared, 1);
  assert.equal(dismissed, 1);
  viewport.scrollTop = 600;
  app.switchTab("transcript");
  assert.equal(viewport.scrollTop, 240);
  assert.equal(vm.runInContext("autoScrollEnabled", app), false);
});

test("a panel reconciles navigation in its own video tab, including pending and committed URLs", () => {
  let listener;
  const urls = [];
  const app = loadInteractionHandlers({
    chrome: { tabs: { onUpdated: { addListener(fn) { listener = fn; } } } },
  });
  vm.runInContext("youtubeTabId = 5; panelConfig = {};", app);
  app.handleVideoUrl = url => urls.push(url);
  const oldUrl = "https://www.youtube.com/watch?v=lecture_A";
  const nextUrl = "https://www.bilibili.com/video/BV161TT6gE7L/?p=2";
  listener(7, { url: nextUrl }, { url: nextUrl });
  listener(5, { title: "New title" }, { url: oldUrl });
  listener(5, { status: "loading" }, { pendingUrl: nextUrl, url: oldUrl });
  listener(5, { status: "complete" }, { url: nextUrl });
  listener(5, { url: "https://example.com/" }, { url: oldUrl });
  assert.deepEqual(urls, [nextUrl, nextUrl, "https://example.com/"]);
});

test("one shared passage toolbar waits for hover, follows its row, and reads a finished translation on click", async () => {
  const element = (extras = {}) => {
    const handlers = new Map();
    return {
      style: {}, dataset: {}, setAttribute() {}, contains() { return false; },
      addEventListener: (name, handler) => handlers.set(name, handler),
      fire: (name, event = {}) => handlers.get(name)(event),
      ...extras,
    };
  };
  const time = element();
  const addNote = element({ closest: () => addNote });
  const explain = element();
  const row = element({
    dataset: { seconds: "12.5" }, closest: () => row,
    classList: { add() {}, remove() {} }, querySelector: () => time,
    getBoundingClientRect: () => ({ top: 130, bottom: 180, right: 335 }),
  });
  const list = element({ contains: (node) => node === row });
  const viewport = element({ getBoundingClientRect: () => ({ top: 90, bottom: 500 }) });
  const toolbar = element({
    contains: (node) => node === addNote,
    querySelector: (selector) => selector === ".selection-note-btn" ? addNote : explain,
    getBoundingClientRect: () => ({ height: 28, width: 90 }),
  });
  const timers = new Map();
  let timerId = 0;
  const document = element({
    createElement: () => toolbar, querySelector: () => null, body: { appendChild() {} },
    getElementById: (id) => id === "transcriptList" ? list : viewport,
  });
  const app = loadInteractionHandlers({
    document,
    setTimeout(callback, delay) { timers.set(++timerId, { callback, delay }); return timerId; },
    clearTimeout(id) { timers.delete(id); },
    window: element({ innerWidth: 360, getSelection: () => ({ rangeCount: 0 }) }),
  });
  const notes = [];
  let text = "Original line.";
  app.transcriptRowText = () => text;
  app.openExcerptNote = (note) => notes.push(note);
  vm.runInContext('digestState = "results"; activePanelTab = "transcript";', app);
  app.setupExplainFeature();
  const move = () => list.fire("pointermove", { target: row, pointerType: "mouse", buttons: 0 });
  const click = () => toolbar.fire("click", { target: addNote, preventDefault() {}, stopPropagation() {} });

  move();
  assert.equal(toolbar.hidden, true);
  assert.equal(timers.get(timerId).delay, 350);
  viewport.fire("scroll");
  assert.equal(timers.size, 0);
  move();
  timers.get(timerId).callback();
  assert.equal(toolbar.hidden, false);
  assert.equal(toolbar.dataset.mode, "passage");
  assert.equal(explain.hidden, true);
  list.fire("pointerleave", { relatedTarget: null });
  toolbar.fire("pointerenter");
  assert.equal(timers.size, 0);
  text += "\n对应的译文。";
  await click();
  assert.equal(notes.length, 1);
  assert.equal(notes[0].text, text);
  assert.equal(notes[0].seconds, 12.5);
  assert.equal(notes[0].trigger, time);
  assert.equal(toolbar.hidden, true);

  move();
  app.hideTranscriptActions();
  assert.equal(timers.size, 0, "switching videos or transcript modes cancels a delayed hover");
  text = "";
  move();
  timers.get(timerId).callback();
  assert.equal(toolbar.hidden, true, "pending-only translations have no passage to capture");
  text = "完成翻译";
  vm.runInContext("transcriptActions", app).refreshTranslation(row);
  assert.equal(toolbar.hidden, false);
  await click();
  assert.equal(notes[1].text, text);
});

test("touching caption text opens actions, while the timestamp and ordinary mouse clicks seek", () => {
  const app = loadInteractionHandlers({ window: { getSelection: () => ({ rangeCount: 0 }) } });
  const rows = [];
  const times = [];
  app.openPassage = (row) => rows.push(row);
  app.seekTo = (seconds) => times.push(seconds);
  vm.runInContext("transcriptActions = { showPassage: openPassage };", app);
  const row = {};
  const tap = { currentTarget: row, pointerType: "touch", target: { closest: () => null } };
  app.seekFromTranscriptEntryClick(tap, 20);
  app.seekFromTranscriptEntryClick({ ...tap, target: { closest: () => ({}) } }, 20);
  app.seekFromTranscriptEntryClick({ ...tap, pointerType: "mouse" }, 45);
  assert.deepEqual(rows, [row]);
  assert.deepEqual(times, [20, 45]);
});

test("multi-row excerpts use the first selected caption's time and exclude control-only rows", () => {
  const app = loadInteractionHandlers({ Node: { ELEMENT_NODE: 1 } });
  const rows = ["", "end of first caption", "第二段"].map((text, index) => ({
    dataset: { seconds: String(index * 12) }, text, querySelector: () => buttons[index],
  }));
  const buttons = [{}, {}, {}];
  rows.forEach((row, index) => { row.nextElementSibling = rows[index + 1]; });
  const boundary = (row) => ({ nodeType: 3, parentElement: { closest: () => row } });
  const startContainer = boundary(rows[0]);
  const endContainer = boundary(rows[2]);
  const list = { contains: (node) => node === startContainer || node === endContainer };
  const range = { startContainer, endContainer, intersectsNode: () => true };
  app.transcriptRowText = (row, clippedRange) => {
    assert.equal(clippedRange, range);
    return row.text;
  };
  const excerpt = app.selectedTranscriptExcerpt(list, range);
  assert.equal(excerpt.seconds, 12);
  assert.equal(excerpt.text, "end of first caption\n第二段");
  assert.equal(excerpt.trigger, buttons[1]);
  assert.equal(app.selectedTranscriptExcerpt(list, { ...range, endContainer: {} }), null);
  assert.equal(app.selectedTranscriptExcerpt(list, { ...range, collapsed: true }), null);
});

test("a late explanation cannot replace a newer selection or reappear after a video switch", async () => {
  const requests = [];
  const modals = [];
  const app = loadInteractionHandlers({
    chrome: {
      tabs: { onUpdated: { addListener() {} } },
      runtime: {
        sendMessage: () => new Promise((resolve, reject) => requests.push({ resolve, reject })),
      },
    },
    document: {
      addEventListener() {},
      getElementById: (id) => (id === "videoInfo" || id === "headerMetaRow") ? { style: {} } : null,
      createElement(tag) {
        const modal = {
          tagName: tag,
          content: { innerHTML: "Loading" },
          isConnected: false,
          open: false,
          listeners: {},
          setAttribute() {},
          addEventListener(type, fn) { this.listeners[type] = fn; },
          showModal() { this.open = true; this.showModalCalled = true; },
          close() { this.open = false; this.closeCalled = true; },
          remove() { this.isConnected = false; },
          querySelector(selector) {
            if (selector === ".explain-modal-content") return this.content;
            return { addEventListener: (_, callback) => { this.dismissClick = callback; } };
          },
        };
        return modal;
      },
      body: { appendChild(modal) { modal.isConnected = true; modals.push(modal); } },
    },
  });
  app.escapeHtml = String;
  app.showState = () => {};
  const first = app.showExplanation("First passage");
  assert.equal(modals[0].tagName, "dialog");
  assert.equal(modals[0].showModalCalled, true);
  modals[0].dismissClick();
  assert.equal(modals[0].closeCalled, true);
  const second = app.showExplanation("Second passage");
  requests[0].resolve({ success: true, explanation: "Stale explanation" });
  await first;
  assert.equal(modals[0].content.innerHTML, "Loading");
  assert.equal(modals[1].content.innerHTML, "Loading");

  await app.startDigest(null, null);
  assert.equal(modals[1].isConnected, false);
  const third = app.showExplanation("Passage from a different video");
  requests[1].reject(new Error("Stale provider error"));
  await second;
  assert.equal(modals[2].content.innerHTML, "Loading");
  requests[2].resolve({ success: true, explanation: "Current explanation" });
  await third;
  assert.match(modals[2].content.innerHTML, /Current explanation/);
});
