const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = (name) => fs.readFileSync(path.join(__dirname, "..", name), "utf8");
const listeners = { addListener() {} };
const tick = () => new Promise((resolve) => setImmediate(resolve));
const video = "abcdefghijk";
const digest = {
  transcript: [{ start: 0, text: "First." }],
  transcriptText: "First.",
  transcriptTimestamped: "[0:00] First.",
  timestamp: Date.now(),
};

function makeElement() {
  return {
    style: {}, innerHTML: "", children: [],
    appendChild(item) { this.children.push(item); },
    replaceChildren(...items) { this.children = items; },
    addEventListener(name, callback) { this[name] = callback; },
  };
}

function panelContext(cache = {}, readConfig = () => ({}), url = `https://www.youtube.com/watch?v=${video}`) {
  const messages = [];
  const pending = [];
  const changes = [];
  let initialize;
  const elements = new Map();
  function element(id) {
    if (!elements.has(id)) elements.set(id, makeElement());
    return elements.get(id);
  }
  const local = {
    get: async (key) => key ? { [key]: cache[key] } : cache,
    set: async (value) => Object.assign(cache, value),
  };
  const context = vm.createContext({
    URL, URLSearchParams, console, setTimeout, clearTimeout, clearInterval,
    YTD_SETTINGS: require("../settings.js"),
    window: { location: new URL("chrome-extension://test/sidepanel.html?tabId=7"), addEventListener() {} },
    document: {
      addEventListener(event, callback) { if (event === "DOMContentLoaded") initialize = callback; },
      querySelectorAll: () => [], getElementById: element,
      createElement: makeElement,
    },
    navigator: { locks: { request: async (_, callback) => callback() } },
    chrome: {
      storage: { local, onChanged: { addListener: (listener) => changes.push(listener) } },
      windows: { getCurrent: async () => ({ id: 1 }) },
      tabs: {
        onActivated: listeners, onUpdated: listeners,
        async get(id) {
          assert.equal(id, 7);
          return { url };
        },
      },
      runtime: {
        onMessage: listeners,
        async sendMessage(message) {
          messages.push(message);
          if (message.action === "checkConfig") return readConfig();
          if (message.action === "fetchTranscript")
            return { success: true, ...digest, transcriptTextTimestamped: digest.transcriptTimestamped };
          if (message.action === "analyzeTranscript")
            return new Promise((resolve) => pending.push(resolve));
          return { success: true };
        },
      },
    },
  });
  vm.runInContext(source("digest-cache.js"), context);
  vm.runInContext(source("sidepanel.js"), context);
  // Keep real navigation, request scheduling and caching; stub display-only helpers.
  vm.runInContext(`
    renderTranscript = () => {};
    renderAnalysisResults = () => {};
    setupExplainFeature = () => {};
    loadNotes = () => {};
    showState = () => {};
    startPlaybackTracking = stopPlaybackTracking = () => {};
  `, context);
  return {
    messages, pending, element,
    open: () => initialize(),
    settingsChanged: (newValue) => changes.forEach((fn) => fn({ ytd_settings: { newValue } }, "local")),
    run: (code) => vm.runInContext(code, context),
    start: (id) => vm.runInContext(`startDigest("${id}", "https://www.youtube.com/watch?v=${id}")`, context),
  };
}

test("saving both keys resumes a panel that opened during setup exactly once", async () => {
  const panel = panelContext({}, () => ({ hasSupadataKey: false, hasAiKey: false }));
  panel.run("let notebookReads = 0; loadNotes = () => { notebookReads++; }");
  await panel.open();
  assert.equal(panel.run("notebookReads"), 1, "the local notebook opens even when both providers are unconfigured");
  assert.equal(panel.run("currentVideoId"), video);
  assert.equal(panel.pending.length, 0);
  const settings = { supadataApiKey: "captions" };
  panel.settingsChanged(settings);
  await tick();
  assert.equal(panel.messages.filter((m) => m.action === "fetchTranscript").length, 0);
  settings.aiApiKey = "overview";
  panel.settingsChanged(settings);
  await tick();
  panel.settingsChanged(settings);
  await tick();
  assert.equal(panel.messages.filter((m) => m.action === "fetchTranscript").length, 1);
  assert.equal(panel.pending.length, 1);
});

test("saving settings during the initial key check takes precedence over its late reply", async () => {
  let finishCheck;
  const panel = panelContext({}, () => new Promise((resolve) => { finishCheck = resolve; }));
  const opening = panel.open();
  await tick();
  panel.settingsChanged({ supadataApiKey: "captions", aiApiKey: "overview" });
  await tick();
  finishCheck({ hasSupadataKey: false, hasAiKey: false });
  await opening;
  assert.equal(panel.run("panelConfig.hasAiKey && panelConfig.hasSupadataKey"), true);
  assert.equal(panel.element("errorTitle").textContent, undefined);
  assert.equal(panel.pending.length, 1);
});

test("native Bilibili captions need no key, and enabling DeepSeek unlocks Overview on the same part", async () => {
  const id = "bili:BV161TT6gE7L:p3";
  const url = "https://www.bilibili.com/video/BV161TT6gE7L/?p=3&t=123";
  const panel = panelContext({}, () => ({ hasSupadataKey: false, hasAiKey: false }), url);
  await panel.open();
  assert.equal(panel.run("currentTranscriptText"), "First.");
  const fetch = panel.messages.find(m => m.action === "fetchTranscript");
  assert.equal(fetch.videoId, id);
  assert.equal(fetch.tabId, 7);
  assert.equal(panel.pending.length, 0);
  const keyNotice = panel.element("chapterList").children[0];
  assert.equal(keyNotice.className, "status-card");
  assert.match(keyNotice.textContent, /DeepSeek/);
  keyNotice.children[0].click();
  assert.equal(panel.messages.at(-1).action, "openOptions");
  panel.run('currentTranscriptMode = "zh"; translateTranscript()');
  assert.match(panel.element("transcriptModeNotice").textContent, /DeepSeek/);
  panel.run('currentTranscriptMode = "original";');
  panel.settingsChanged({ aiApiKey: "overview" });
  await tick();
  assert.equal(panel.pending.length, 1);
  assert.equal(panel.messages.at(-1).videoId, id);
  panel.settingsChanged({ aiApiKey: "" });
  await tick();
  panel.pending[0]({ success: true, analysis: { chapters: [], keyQuotes: [] } });
  await tick();
  assert.equal(panel.run("currentAnalysis"), null, "a late result should not replace the current view");
  panel.run('currentTranscriptLanguage = "ai-zh"; currentTranscriptMode = "bilingual"; translateTranscript()');
  assert.match(panel.element("transcriptModeNotice").textContent, /already in Chinese/);
  panel.run('let savedExport; downloadTextFile = (content, filename) => { savedExport = {content, filename}; }; currentVideoTitle = "滑雪"; exportTranscript();');
  assert.equal(panel.run("savedExport.filename"), "滑雪-transcript.txt");
  assert.match(panel.run("savedExport.content"), /bilibili\.com\/video\/BV161TT6gE7L\/\?p=3/);
});

for (const cached of [false, true]) {
  test(`${cached ? "cached" : "fresh"} transcript preloads Overview before any click and reuses the request`, async () => {
    const panel = panelContext(cached ? { [`digest_${video}`]: digest } : {});
    await panel.start(video);
    await tick();
    assert.equal(panel.pending.length, 1);
    assert.equal(panel.messages.filter((m) => m.action === "fetchTranscript").length, cached ? 0 : 1);
    panel.run('switchTab("overview"); switchTab("overview")');
    assert.equal(panel.pending.length, 1);
    panel.pending[0]({ success: true, analysis: { chapters: [], keyQuotes: [] } });
    await tick();
    assert.ok(panel.run("currentAnalysis"));
  });
}

test("returning to a finished digest renders its stored overview without a provider call", async () => {
  const panel = panelContext({ [`digest_${video}`]: { ...digest, analysis: { chapters: [], keyQuotes: [] } } });
  await panel.start(video);
  panel.run('switchTab("overview")');
  assert.equal(panel.pending.length, 0);
  assert.ok(panel.run("currentAnalysis"));
});

test("late overview from an earlier video cannot replace the new video's result", async () => {
  const panel = panelContext();
  await panel.start(video);
  await panel.start("zyxwvutsrqp");
  await tick();
  assert.equal(panel.pending.length, 2);
  panel.pending[1]({ success: true, analysis: { chapters: [], keyQuotes: [], marker: "second" } });
  panel.pending[0]({ success: true, analysis: { chapters: [], keyQuotes: [], marker: "first" } });
  await tick();
  assert.equal(panel.run("currentAnalysis.marker"), "second");
});

test("a failed preload offers a retry while transcript and tab switching stay available", async () => {
  const panel = panelContext();
  await panel.start(video);
  panel.pending[0]({ success: false, error: "RATE_LIMITED", message: "Try again shortly." });
  await tick();
  panel.run('switchTab("overview"); switchTab("transcript"); switchTab("overview")');
  assert.equal(panel.pending.length, 1);
  assert.equal(panel.run("currentTranscriptText"), digest.transcriptText);
  const error = panel.element("chapterList").children[0];
  assert.equal(error.textContent, "Try again shortly.");
  error.children[0].click();
  assert.equal(panel.pending.length, 2);
  panel.pending[1]({ success: true, analysis: { chapters: [] } });
  await tick();
  assert.ok(panel.run("currentAnalysis"));
});

test("the worker shares generation across panels and saves the result after the requester leaves", async () => {
  const key = `digest_${video}`;
  const cache = { [key]: { ...digest } };
  const pending = [];
  const analysis = { chapters: [], keyQuotes: [] };
  let onMessage;
  const context = vm.createContext({
    console, importScripts() {},
    chrome: {
      sidePanel: { setPanelBehavior() {} },
      runtime: {
        id: "digest", getURL: name => "chrome-extension://digest/" + name,
        onMessage: { addListener(callback) { onMessage = callback; } },
        onStartup: listeners, onInstalled: listeners,
      },
      tabs: { onUpdated: listeners, onActivated: listeners },
      storage: {
        local: {
          async setAccessLevel() {},
          async get(key) { return { [key]: structuredClone(cache[key]) }; },
          async set(value) { Object.assign(cache, value); },
        },
      },
    },
    navigator: { locks: { request: async (_, callback) => callback() } },
    provider: () => new Promise((resolve) => pending.push(resolve)),
  });
  vm.runInContext(source("digest-cache.js"), context);
  vm.runInContext(source("background.js"), context);
  vm.runInContext("handleAnalyzeTranscript = provider", context);
  const message = { action: "analyzeTranscript", videoId: video, transcriptText: digest.transcriptTimestamped };
  const sender = { id: "digest", url: "chrome-extension://digest/sidepanel.html?tabId=1" };
  const request = () => new Promise((resolve) => onMessage(message, sender, resolve));
  onMessage(message, sender, () => {}); // First panel closed before it got a response.
  const second = request();
  await tick();
  assert.equal(pending.length, 1);
  cache[key].paragraphCache = { sentence: "翻译" };
  pending[0]({ success: true, analysis });
  assert.deepEqual((await second).analysis, analysis);
  assert.deepEqual(cache[key].analysis, analysis);
  assert.equal(cache[key].paragraphCache.sentence, "翻译");
  assert.deepEqual((await request()).analysis, analysis);
  assert.equal(pending.length, 1);

  // A still-open transcript tab saving translations preserves the worker's overview.
  const panel = panelContext(cache);
  await panel.start(video);
  await panel.run('currentAnalysis = null; updateCache()');
  assert.deepEqual(cache[key].analysis, analysis);
});
