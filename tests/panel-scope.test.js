const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const read = (name) => fs.readFileSync(path.join(__dirname, "..", name), "utf8");
const YTD_SETTINGS = require("../settings.js");
const video = (id) => "https://www.youtube.com/watch?v=" + id;
const tabs = [
  { id: 11, windowId: 1, active: true, url: video("video_A") },
  { id: 12, windowId: 1, active: false, url: "https://example.com/" },
  { id: 21, windowId: 2, active: true, url: video("video_B") },
];

function event() {
  const listeners = [];
  return {
    addListener: (listener) => listeners.push(listener),
    emit: (...args) => Promise.all(listeners.map((listener) => listener(...args))),
  };
}

function makeChrome() {
  return {
    runtime: { id: "digest", getURL: name => "chrome-extension://digest/" + name,
      onInstalled: event(), onStartup: event(), onMessage: event() },
    storage: { onChanged: event(), local: { async setAccessLevel() {}, async get() { return {}; } } },
    action: { onClicked: event() },
    windows: { async getCurrent() { return { id: 1 }; } },
    tabs: {
      onActivated: event(),
      onUpdated: event(),
      async get(id) { return tabs.find((tab) => tab.id === id); },
      async query(query) {
        if (query.lastFocusedWindow) return [tabs[2]];
        return query.url ? [tabs[0], tabs[2]] : tabs;
      },
    },
  };
}

test("only actual YouTube tabs have a panel, including tabs open before installation", async () => {
  const chrome = makeChrome();
  const options = new Map();
  const opened = [];
  chrome.sidePanel = {
    async setOptions(value) { options.set(value.tabId, value); },
    async setPanelBehavior(value) { chrome.behavior = value; },
    async open({ tabId }) { opened.push(tabId); },
  };
  vm.runInNewContext(read("background.js"), { chrome, console, URL, YTD_SETTINGS, importScripts() {} });
  await chrome.runtime.onInstalled.emit({ reason: "update" });
  await new Promise(setImmediate);
  assert.equal(JSON.parse(read("manifest.json")).side_panel?.default_path, undefined);
  for (const tabId of [11, 21]) {
    const option = options.get(tabId);
    assert.equal(option?.enabled, true);
    assert.equal(new URL(option.path, "https://extension.test/").searchParams.get("tabId"), String(tabId));
  }
  assert.notEqual(options.get(12)?.enabled, true);

  for (const url of ["https://www.youtube.com/", "https://www.youtube.com/results?v=video_A", video("x")]) {
    await chrome.tabs.onUpdated.emit(11, { url }, { ...tabs[0], url });
    assert.equal(options.get(11)?.enabled, false);
  }
  assert.deepEqual(opened, []);

  const other = { ...tabs[0], url: "https://www.youtube.com.example.org/watch?v=video_A" };
  await chrome.tabs.onUpdated.emit(11, { url: other.url }, other);
  await chrome.action.onClicked.emit(other);
  assert.notEqual(options.get(11)?.enabled, true);
  assert.deepEqual(opened, []);

  const response = await new Promise((resolve) => {
    chrome.runtime.onMessage.emit({ action: "openSidePanel" },
      { id: "digest", frameId: 0, url: tabs[2].url, tab: tabs[2] }, resolve);
  });
  assert.equal(response.success, true);
  assert.deepEqual(opened, [21]);
});

test("a tab switch never closes a panel or makes it read another window's video", async () => {
  const chrome = makeChrome();
  const ready = event();
  let closes = 0;
  const messages = [];
  const cache = {
    digest_video_A: {
      timestamp: Date.now(), transcript: [{ start: 0, text: "Saved A" }],
      transcriptText: "Saved A", analysis: { chapters: [] },
    },
  };
  const pending = [];
  chrome.storage.local.get = async (key) => key == null ? cache : { [key]: cache[key] };
  chrome.runtime.sendMessage = async (message) => {
    messages.push(message);
    if (message.action === "checkConfig") return { hasSupadataKey: true, hasAiKey: true };
    if (message.action === "fetchTranscript") return new Promise((resolve) => pending.push(resolve));
    return {};
  };
  const location = new URL("chrome-extension://test/sidepanel.html?tabId=11");
  const panel = vm.createContext({
    chrome, console, URL, URLSearchParams, YTD_SETTINGS, location, setTimeout, clearTimeout,
    window: { location, close() { closes++; } },
    document: {
      addEventListener(name, fn) { if (name === "DOMContentLoaded") ready.addListener(fn); },
      querySelectorAll() { return []; },
      getElementById() { return { style: {} }; },
    },
  });
  vm.runInContext(read("digest-cache.js"), panel);
  vm.runInContext(read("sidepanel.js"), panel);
  Object.assign(panel, {
    setupEventListeners() {}, showState() {}, renderTranscript() {},
    setupExplainFeature() {}, loadNotes() {}, renderAnalysisResults() {}, triggerAnalysis() {},
  });
  const currentText = () => vm.runInContext("currentTranscriptText", panel);
  await ready.emit();
  await chrome.tabs.onActivated.emit({ tabId: 12, windowId: 1 });
  await chrome.tabs.onActivated.emit({ tabId: 11, windowId: 1 });
  await chrome.tabs.onUpdated.emit(21, { url: video("video_C") }, tabs[2]);
  assert.equal(closes, 0);
  assert.equal(currentText(), "Saved A");
  assert.equal(messages.filter((m) => m.action === "fetchTranscript").length, 0);
  assert.deepEqual(messages.filter((m) => m.action === "getVideoInfo").map((m) => m.tabId), [11]);

  // Leave C before its transcript arrives, then return to cached A in the same tab.
  await chrome.tabs.onUpdated.emit(11, { url: video("video_C") }, tabs[0]);
  await new Promise(setImmediate);
  assert.equal(pending.length, 1);
  await chrome.tabs.onUpdated.emit(11, { url: video("video_A") }, tabs[0]);
  await new Promise(setImmediate);
  pending[0]({ success: true, transcript: [], transcriptText: "Late C" });
  await new Promise(setImmediate);
  assert.equal(currentText(), "Saved A");

});

test("the worker completes a transcript after its panel leaves and respects a cache clear", async () => {
  const chrome = makeChrome();
  const cache = {};
  const pending = [];
  const local = chrome.storage.local;
  local.get = async (key) => key == null ? { ...cache } : { [key]: cache[key] };
  local.set = async (values) => Object.assign(cache, values);
  local.remove = async (keys) => {
    for (const key of [].concat(keys)) delete cache[key];
  };
  chrome.sidePanel = { setPanelBehavior() {} };
  const worker = vm.createContext({
    chrome, console, URL, YTD_SETTINGS, crypto: require("node:crypto").webcrypto,
    importScripts() {}, provider: () => new Promise((resolve) => pending.push(resolve)),
  });
  vm.runInContext(read("digest-cache.js"), worker);
  vm.runInContext(read("background.js"), worker);
  worker.fetchTranscript = worker.provider;

  function request(videoId) {
    return new Promise((resolve) => {
      chrome.runtime.onMessage.emit({ action: "fetchTranscript", videoId },
        { id: "digest", url: chrome.runtime.getURL("sidepanel.html?tabId=11") }, resolve);
    });
  }
  const result = {
    success: true, transcript: [{ start: 0, text: "Contact point." }],
    transcriptText: "Contact point.", transcriptTextTimestamped: "[0:00] Contact point.", language: "en",
  };

  request("video_A"); // The first panel navigated away before the provider answered.
  const joined = request("video_A");
  await new Promise(setImmediate);
  assert.equal(pending.length, 1);
  pending[0](result);
  assert.equal((await joined).transcriptText, result.transcriptText);
  assert.equal(cache.digest_video_A.transcriptTimestamped, result.transcriptTextTimestamped);
  assert.equal((await request("video_A")).language, "en");
  assert.equal(pending.length, 1);

  const clearing = request("video_B");
  await new Promise(setImmediate);
  await local.remove("digest_video_B");
  pending[1](result);
  await clearing;
  assert.equal(cache.digest_video_B, undefined);
});

test("watch-page navigation retires old excerpt actions before preferences resolve", async () => {
  const chrome = makeChrome();
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, { style: {}, textContent: "" });
    return elements.get(id);
  };
  const panel = vm.createContext({
    chrome, console, URL, YTD_SETTINGS, setTimeout, clearTimeout,
    document: { addEventListener() {}, querySelectorAll: () => [], getElementById: element },
  });
  vm.runInContext(read("sidepanel.js"), panel);
  let finishPreferenceRead;
  const writes = [];
  const views = [];
  Object.assign(panel, {
    resetTranscriptSearch() {}, loadNotes() {},
    renderNotes() { views.push(Array.from(panel.notesInView(), note => note.videoId)); },
    loadTranscriptViewState: async () => null,
    loadDisplayLanguageMode: () => new Promise(resolve => { finishPreferenceRead = resolve; }),
    saveDisplayLanguageMode: async (videoId, mode) => { writes.push([videoId, mode]); },
  });

  for (const [activeTab, chosenMode] of [["overview", null], ["notes", "zh"], ["notes", "original"]]) {
    Object.assign(panel, { initialTab: activeTab });
    vm.runInContext(`
      currentVideoId = "video_A"; digestState = "results"; activePanelTab = initialTab;
      currentTranscriptMode = "bilingual"; currentAnalysis = { chapters: [], keyQuotes: [] };
      panelConfig = { hasSupadataKey: false, hasAiKey: false };
      savedNotes = [{videoId: "video_A"}, {videoId: "video_B"}];
    `, panel);
    const lists = ["transcriptList", "chapterList", "quotesList", "notesList"];
    lists.forEach(id => { element(id).textContent = "Old excerpt and action"; });

    const opening = panel.handleVideoUrl(video("video_B"));
    assert.equal(vm.runInContext("digestState", panel), "loading");
    assert.ok(lists.every(id => !element(id).textContent));
    if (chosenMode) {
      assert.equal(element("resultsState").style.display, "block");
      assert.deepEqual(views.at(-1), ["video_B"]);
      await panel.handleDisplayLanguageModeChange(chosenMode);
    } else {
      assert.equal(element("resultsState").style.display, "none");
    }
    // A settings change can restart this same video during its initial read.
    const restarted = chosenMode === "zh" ? panel.startDigest("video_B", video("video_B")) : null;
    finishPreferenceRead("bilingual");
    await Promise.all([opening, restarted]);
    assert.equal(vm.runInContext("currentTranscriptMode", panel), chosenMode || "bilingual");
  }
  assert.deepEqual(writes, [["video_B", "zh"], ["video_B", "original"]]);
});
