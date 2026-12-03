const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const { webcrypto } = require("node:crypto");

const source = (name) => fs.readFileSync(path.join(__dirname, "..", name), "utf8");
const listener = { addListener() {} };
const videoA = "tennis_A";
const videoB = "tennis_B";
const panelSender = { id: "digest", url: "chrome-extension://digest/sidepanel.html?tabId=13" };
const legacy = {
  id: "note_1", videoId: videoA, videoTitle: "Contact point",
  timestampSeconds: 12, timestamp: "0:12", text: "Strike in front.",
  rawText: "strike in front", createdAt: 123,
};

function createWorker({
  fetch, prepare,
  data = {
    ytd_notes: [legacy],
    ["digest_" + videoB]: { timestamp: Date.now(), transcript: [{ start: 0, text: "Turn early." }] },
  },
} = {}) {
  let dispatch;
  const local = {
    async setAccessLevel() {},
    async get(key) { return structuredClone(key == null ? data : { [key]: data[key] }); },
    async remove(key) { for (const name of [].concat(key)) delete data[name]; },
    async set(changes) { Object.assign(data, structuredClone(changes)); },
  };
  const chrome = {
    sidePanel: { async setPanelBehavior() {} },
    storage: { local, onChanged: listener },
    action: { onClicked: listener },
    tabs: { onUpdated: listener, onActivated: listener },
    runtime: {
      id: "digest", getURL: name => "chrome-extension://digest/" + name,
      onInstalled: listener, onStartup: listener,
      onMessage: { addListener(fn) { dispatch = fn; } },
    },
  };
  const context = vm.createContext({
    chrome, URL, console, crypto: webcrypto, importScripts() {}, fetch,
    setTimeout, clearTimeout, AbortController, TextDecoder,
    YTD_SETTINGS: require("../settings.js"),
  });
  vm.runInContext(source("digest-cache.js"), context);
  vm.runInContext(source("note-topics.js"), context);
  vm.runInContext(source("background.js"), context);
  prepare?.(context);
  return (message, sender = panelSender) => new Promise((resolve) => dispatch(message, sender, resolve));
}

test("retries share one capture even during simultaneous writes and after the excerpt changes", async () => {
  const data = {};
  let lookups = 0;
  const send = createWorker({ data, prepare(worker) {
    worker.handleFetchTranscript = async () => { lookups++; throw new Error("Unavailable"); };
  } });
  const capture = {
    action: "saveNote", videoId: videoA, timestamp: 3, captureId: webcrypto.randomUUID(),
  };
  const [first, second] = await Promise.all([1, 2].map(() => send({ ...capture, quoteText: "Try this." })));
  assert.equal(first.note.id, "note_" + capture.captureId);
  assert.equal(second.note.id, first.note.id);
  await send({ action: "updateNote", noteId: first.note.id, annotation: "My thought", topic: "Tennis",
    previous: { annotation: "", topic: "" } });
  const retried = await send(capture);
  assert.equal(retried.note.annotation, "My thought");
  assert.equal(retried.note.topic, "Tennis");
  assert.equal(retried.note.rawText, "Try this.");
  assert.equal(data.ytd_notes.length, 1);
  assert.equal(lookups, 0);
});

test("only an embedded note card can relay a command to the player in its own tab", async () => {
  const calls = [];
  const url = "chrome-extension://digest/note-card.html";
  const send = createWorker({ prepare({ chrome }) {
    chrome.runtime.id = "digest";
    chrome.runtime.getURL = name => "chrome-extension://digest/" + name;
    chrome.tabs.sendMessage = async (...args) => { calls.push(structuredClone(args)); return { success: true }; };
  } });
  const sender = { id: "digest", url, frameId: 9, tab: { id: 13, url: "https://www.youtube.com/watch?v=tennis_A" } };
  const message = { action: "playerCardCommand", cmd: "close", session: webcrypto.randomUUID() };
  assert.equal((await send({ ...message, tabId: 99 }, sender)).success, true);
  assert.deepEqual(calls[0], [13, message, { frameId: 0 }]);
  for (const invalid of [{ url: "https://www.youtube.com/" }, { id: "other" }, { frameId: 0 }, { tab: {} }]) {
    assert.equal((await send(message, { ...sender, ...invalid })).success, false);
  }
  assert.equal((await send({ ...message, cmd: "write" }, sender)).success, false);
  assert.equal((await send({ ...message, session: "guess" }, sender)).success, false);
  assert.equal(calls.length, 1);
});

test("notebook and provider requests belong to the panel, and a player capture belongs to its current video", async () => {
  const send = createWorker();
  const url = "https://www.youtube.com/watch?v=" + videoA;
  const player = { id: "digest", url, tab: { id: 13, url }, frameId: 0 };
  const card = { ...player, url: "chrome-extension://digest/note-card.html", frameId: 4 };
  for (const sender of [player, card]) {
    for (const action of ["getNotes", "getNoteScreenshot", "deleteNote", "fetchTranscript", "translateContent", "explainSelection"]) {
      assert.equal((await send({ action }, sender)).success, false);
    }
  }
  const capture = { action: "saveNote", videoId: videoB, captureId: webcrypto.randomUUID() };
  assert.equal((await send(capture, player)).success, false);
  assert.equal((await send({ action: "getVideoInfo", tabId: 42 }, panelSender)).success, false);
  assert.ok((await send({ action: "getNotes" }, panelSender)).success);
});

test("a Bilibili frame and private annotation save together without a transcript or network request", async () => {
  const data = {};
  const session = webcrypto.randomUUID();
  const captureId = webcrypto.randomUUID();
  let requests = 0;
  let diskFull = true;
  const send = createWorker({ data, fetch() { requests++; throw Error("Offline"); }, prepare({ chrome }) {
    chrome.runtime.id = "digest";
    chrome.runtime.getURL = name => "chrome-extension://digest/" + name;
    chrome.tabs.sendMessage = async (_tabId, message) => ({
      success: message.session === session, noteId: "note_" + captureId, note: { id: "note_" + captureId },
    });
    const set = chrome.storage.local.set;
    chrome.storage.local.set = async changes => {
      if (diskFull && changes.ytd_notes?.some(note => note.hasScreenshot)) throw Error("Storage quota exceeded");
      return set(changes);
    };
  } });
  const videoId = "bili:BV161TT6gE7L:p2";
  const url = "https://www.bilibili.com/video/BV161TT6gE7L/?p=2";
  const tab = { id: 13, url };
  const sender = { id: "digest", url: "chrome-extension://digest/note-card.html", frameId: 5, tab };
  const player = { id: "digest", url, frameId: 0, tab };
  const saved = await send({ action: "saveNote", videoId, captureId,
    timestamp: 52, videoTitle: "单板滑雪" }, player);
  assert.equal(saved.note.timestamp, "0:52");
  assert.equal(saved.note.text, "");
  assert.equal(requests, 0);
  const key = "ytd_screenshot_" + saved.note.id;
  const screenshot = "data:image/jpeg;base64,/9j/2Q==";
  const update = { action: "updateNote", session, previous: { annotation: "", topic: "" },
    annotation: "Edge angle", topic: "Snowboarding", screenshot, screenshotSeconds: 55 };
  assert.equal((await send(update, { id: "digest", url: "https://www.bilibili.com/" })).success, false);
  assert.match((await send(update, sender)).error, /quota/);
  assert.equal(data[key], undefined);
  assert.equal(data.ytd_notes[0].annotation, "");
  diskFull = false;
  assert.equal((await send({ ...update, screenshot: "data:image/svg+xml,test" }, sender)).success, false);
  const { note } = await send(update, sender);
  assert.equal(note.hasScreenshot, true);
  assert.equal(note.annotation, "Edge angle");
  assert.equal(note.timestamp, "0:55");
  const sourceUrl = new URL(note.timestampedUrl);
  assert.equal(sourceUrl.searchParams.get("p"), "2");
  assert.equal(sourceUrl.searchParams.get("t"), "55");
  assert.equal(data[key], screenshot);
  assert.equal(JSON.stringify(data).includes(session), false);
  assert.equal(Object.hasOwn(saved.note, "annotation"), false);
  const cardNote = await send({ action: "playerCardCommand", cmd: "read", session }, sender);
  assert.equal(cardNote.note.annotation, "Edge angle");
  const labels = await send({ action: "getNoteTopics", session }, sender);
  assert.deepEqual([...labels.topics], ["Snowboarding"]);
  assert.equal(labels.notes, undefined);
  const ownTopic = await send({ action: "getNoteTopic", session }, sender);
  assert.equal(ownTopic.topic, "Snowboarding");
  assert.equal((await send(update, { ...sender, tab: { ...tab, id: 2 } })).success, false);
  assert.equal((await send({ ...update, session: webcrypto.randomUUID() }, sender)).success, false);
  const read = { action: "getNoteScreenshot", noteId: note.id };
  assert.equal((await send(read, player)).success, false);
  assert.equal((await send(read, { id: "digest", url: "chrome-extension://digest/sidepanel.html?tabId=2" })).dataUrl, screenshot);
  assert.equal(JSON.stringify((await send({ action: "getNotes" })).notes).includes("base64"), false);
  await send({ action: "deleteNote", noteId: note.id });
  assert.equal(data[key], undefined);
  assert.equal((await send(read, sender)).success, false);
  assert.equal(requests, 0);
});

test("Bilibili notes use this part's cached cue at the captured frame and keep gaps free of unrelated quotes", async () => {
  const videoId = "bili:BV161TT6gE7L:p2";
  const cue = { start: 12.45, duration: 1.25, text: "Observe the edge." };
  const data = { ["digest_" + videoId]: { timestamp: Date.now(), transcript: [cue] } };
  const send = createWorker({ data, fetch() { throw Error("Unexpected network request"); } });
  const at = async (id, seconds) => (await send({
    action: "saveNote", videoId: id, timestamp: Math.floor(seconds), playbackSeconds: seconds,
  })).note;
  assert.equal((await at(videoId, 12.75)).text, cue.text);
  assert.equal((await at(videoId, 19)).text, "");
  assert.equal((await at("bili:BV161TT6gE7L:p1", 12.75)).text, "");
});

test("expiring the oldest note also removes its stored screenshot", async () => {
  const data = { ytd_notes: Array.from({ length: 99 }, (_, index) => ({ ...legacy, id: String(index) })).concat({
    ...legacy, hasScreenshot: true,
  }), ["ytd_screenshot_" + legacy.id]: "fixture" };
  const send = createWorker({ data });
  await send({ action: "saveNote", videoId: videoA, timestamp: 10, quoteText: "Next note" });
  assert.equal(data.ytd_notes.length, 100);
  assert.equal(data.ytd_notes.some(note => note.id === legacy.id), false);
  assert.equal(data["ytd_screenshot_" + legacy.id], undefined);
});

test("the note card keeps the captured frame optional and can save text when capture fails", async () => {
  for (const mode of ["text", "screenshot", "unavailable"]) {
    const elements = new Map();
    function element(id) {
      if (!elements.has(id)) elements.set(id, {
        hidden: id === "confirm", value: "", checked: false, focus() {},
        addEventListener(type, fn) { this[type] = fn; },
      });
      return elements.get(id);
    }
    const parent = {};
    const requests = [];
    const draftKeys = [];
    const note = { ...legacy, topic: "Test", annotation: "" };
    const screenshot = "data:image/jpeg;base64,/9j/2Q==";
    const capture = mode === "unavailable"
      ? { screenshot: null, screenshotError: "This video cannot be captured." }
      : { screenshot, screenshotSeconds: 15 };
    const context = vm.createContext({
      parent, window: element("window"), document: { getElementById: element, addEventListener() {} },
      sessionStorage: { getItem(key) { draftKeys.push(key); return null; }, removeItem() {} },
      chrome: { runtime: { onMessage: listener, async sendMessage(message) {
        requests.push(structuredClone(message));
        return message.cmd === "read" ? { success: true, note, ...capture } : { success: true };
      } } },
    });
    vm.runInContext(source("note-topic-input.js"), context);
    vm.runInContext(source("note-card.js"), context);
    const event = { source: parent, data: {
      type: "ytd-open-note", session: webcrypto.randomUUID(), draftId: webcrypto.randomUUID(),
    } };
    context.window.message({ ...event, origin: "https://www.bilibili.com.example.org" });
    assert.equal(requests.length, 0);
    context.window.message({ ...event, origin: "https://www.bilibili.com" });
    await new Promise(setImmediate);
    assert.deepEqual(draftKeys, ["ytd-note-draft-" + event.data.draftId]);
    assert.equal(element("frame-preview").hidden, true);
    assert.equal(element("frame-error").hidden, mode !== "unavailable");
    if (mode === "screenshot") {
      element("attach-frame").checked = true;
      element("attach-frame").change();
      assert.equal(element("frame-preview").hidden, false);
      assert.equal(element("frame-preview").src, screenshot);
    } else element("thoughts").value = "My note";
    await element("form").submit({ preventDefault() {} });
    const update = requests.find(message => message.action === "updateNote");
    assert.equal(update.screenshot, mode === "screenshot" ? screenshot : undefined);
    assert.equal(update.annotation, mode === "screenshot" ? "" : "My note");
    assert.equal(requests.at(-1).cmd, "close");
  }
});

test("adding thoughts to a legacy note preserves its source while a different video is captured", async () => {
  const send = createWorker();
  const previous = { topic: "", annotation: "" };
  const save = { action: "saveNote", videoId: videoB, timestamp: 1, videoTitle: "Unit turn" };
  const update = {
    action: "updateNote", noteId: legacy.id, topic: "  网球   正手  ",
    annotation: "Two\nlines.", previous,
  };
  const results = await Promise.all([send(save), send(update), send(save)]);
  assert.ok(results.every((result) => result.success), JSON.stringify(results));
  const { notes } = await send({ action: "getNotes" });
  assert.equal(notes.length, 3);
  assert.equal(new Set(notes.map((n) => n.id)).size, 3);
  const edited = notes.find((n) => n.id === legacy.id);
  assert.deepEqual(structuredClone(edited), { ...legacy, topic: "网球 正手", topicSource: "manual", annotation: "Two\nlines." });
  assert.equal(notes[0].topic, "");
  assert.equal(notes[0].annotation, "");

  const conflict = await send({ ...update, annotation: "Stale draft" });
  assert.equal(conflict.success, false);
  assert.match(conflict.error, /edited in another panel/);
  assert.ok((await send({ action: "deleteNote", noteId: notes[0].id })).success);
  assert.equal((await send({ action: "getNotes", videoId: videoA })).notes[0].annotation, "Two\nlines.");
  assert.equal((await send({ ...update, noteId: notes[0].id })).success, false);
});

test("This Video and All Notes export the visible notes or selected topic, including legacy unfiled notes", async () => {
  const items = [
    legacy, { ...legacy, id: "a", topic: "Serve" },
    { ...legacy, id: "b", videoId: videoB, topic: " SERVE " },
  ];
  const exports = [];
  const panel = vm.createContext({
    console,
    chrome: { tabs: { onUpdated: listener } },
    document: {
      addEventListener() {},
      getElementById(id) { return ["exportNotesBtn", "notesStatus"].includes(id) ? {} : null; },
    },
    items,
    record(notes, { topic }) { exports.push({ ids: Array.from(notes, n => n.id), topic }); },
  });
  vm.runInContext(source("sidepanel.js"), panel);
  vm.runInContext(source("notes-markdown.js"), panel);
  vm.runInContext('YTD_NOTE_EXPORT.download = record; savedNotes = items; currentVideoId = "tennis_A";', panel);
  assert.deepEqual(Array.from(panel.notesInView(), n => n.id), ["note_1", "a"]);
  await panel.exportNotes();
  assert.deepEqual(exports.pop(), { ids: ["note_1", "a"], topic: null });

  panel.setNotesFilter(true);
  await panel.exportNotes();
  assert.deepEqual(exports.pop(), { ids: ["note_1", "a", "b"], topic: null });
  vm.runInContext('selectedNoteTopic = "serve"', panel);
  await panel.exportNotes();
  assert.deepEqual(exports.pop(), { ids: ["a", "b"], topic: "Serve" });
  vm.runInContext('selectedNoteTopic = ""', panel);
  await panel.exportNotes();
  assert.deepEqual(exports.pop(), { ids: ["note_1"], topic: "" });
});


test("first Overview and visible player notes persist using the clicked material and its time", async () => {
  const data = { ytd_settings: { supadataApiKey: "fixture" } };
  let network = 0;
  const send = createWorker({ data, fetch() { network++; throw Error("Offline"); } });
  const base = { action: "saveNote", videoId: videoA, timestamp: 9 };
  const quote = await send({ ...base, quoteText: "The selected quotation." });
  const caption = await send({ ...base, visibleCaption: "Words on screen.", visibleCaptionTimestamp: 12 });
  assert.equal(quote.success, true);
  assert.equal(caption.success, true);
  assert.deepEqual(data.ytd_notes.map(n => [n.rawText, n.text, n.timestampSeconds]), [
    ["Words on screen.", "Words on screen.", 12],
    ["The selected quotation.", "The selected quotation.", 9],
  ]);
  assert.equal(network, 0);
});

test("a saved excerpt stays available during polishing, preserves concurrent edits and stays deleted", async () => {
  const pending = [];
  const data = { ["digest_" + videoA]: { timestamp: Date.now(), transcript: [
    { start: 10, text: "Prepare." }, { start: 50, text: "Finish." },
  ] } };
  const send = createWorker({ data, prepare(worker) {
    worker.cleanupNoteText = () => new Promise(resolve => pending.push(resolve));
  } });
  const click = { action: "saveNote", videoId: videoA, timestamp: 3, visibleCaption: "Other", visibleCaptionTimestamp: 6 };
  const saved = send(click);
  await new Promise(setImmediate);
  assert.equal(data.ytd_notes?.length, 1, "persist first and respond before DeepSeek finishes");
  const { note } = await saved;
  assert.equal(note.rawText, "Prepare.");
  assert.equal(note.timestampSeconds, 3);
  await send({ action: "updateNote", noteId: note.id, annotation: "My thought", topic: "Forehand",
    previous: { annotation: "", topic: "" } });
  pending.shift()("Turn early.");
  await new Promise(setImmediate);
  assert.deepEqual(data.ytd_notes.map(n => [n.text, n.rawText, n.annotation, n.topic]),
    [["Turn early.", "Prepare.", "My thought", "Forehand"]]);
  const second = await send(click);
  await send({ action: "deleteNote", noteId: second.note.id });
  pending.shift()("Deleted");
  await new Promise(setImmediate);
  assert.equal(data.ytd_notes.length, 1);
  await send(click);
  delete data.ytd_notes; // Settings cleared all notes before polishing finished.
  pending.shift()("Cleared");
  await new Promise(setImmediate);
  assert.equal(data.ytd_notes, undefined);
});

test("old empty caches are repaired from a completed async transcript, and empty results return a useful error", async () => {
  for (const nested of [true, false]) {
    const key = "digest_" + videoB;
    const data = { ytd_settings: { supadataApiKey: "fixture" }, [key]: { timestamp: Date.now(), transcript: [] } };
    const content = nested ? [{ text: "First words", offset: 6000 }] : [];
    const result = { content, lang: "en" };
    const send = createWorker({ data,
      prepare(worker) { worker.setTimeout = (fn) => setTimeout(fn, 0); },
      fetch: async url => url.includes("/transcript/")
        ? Response.json({ status: "completed", ...(nested ? { result } : result) })
        : Response.json({ jobId: "test-job" }, { status: 202 }),
    });
    const response = await send({ action: "saveNote", videoId: videoB, timestamp: 1 });
    if (nested) {
      assert.equal(response.note?.rawText, "First words");
      assert.equal(data[key].transcriptText, "First words");
    } else {
      assert.equal(response.success, false);
      assert.equal(response.error, "EMPTY_TRANSCRIPT");
      assert.match(response.message, /caption|subtit|transcript/i);
      assert.equal(data[key], undefined);
    }
  }
});

test("old and new slice notes in different languages share a topic while unrelated slices stay separate", async () => {
  const data = { ytd_notes: [
    { ...legacy, id: "old", videoTitle: "Master your backhand slice", text: "Use a backhand grip." },
    { ...legacy, id: "cake", videoTitle: "Cutting a cake", text: "Use the knife to get a clean slice." },
    { ...legacy, id: "golf", videoTitle: "Eliminate the golf slice", text: "Draw the ball." },
    { ...legacy, id: "private", topic: "My private practice" },
  ] };
  const send = createWorker({ data });
  const { notes } = await send({ action: "getNotes" });
  assert.equal(notes[0].topic, "Tennis slice");
  assert.equal(notes[0].topicSource, "auto");
  assert.equal(notes[1].topic, undefined);
  assert.equal(notes[2].topic, undefined);
  assert.equal(notes[3].topic, "My private practice");
  const saved = await send({ action: "saveNote", videoId: videoB, videoTitle: "反手切削教程", quoteText: "注意反手握拍" });
  assert.equal(saved.note.topic, "Tennis slice");
  const edited = await send({ action: "updateNote", noteId: "old", topic: "", topicEdited: true,
    annotation: "", previous: { topic: "Tennis slice", annotation: "" } });
  assert.equal(edited.note.topicSource, "manual");
  assert.equal((await send({ action: "getNotes" })).notes.find(n => n.id === "old").topic, "");
});

test("existing topic names are reused locally across videos and aliases", async () => {
  const data = { ytd_notes: [
    { ...legacy, id: "named", topic: "网球切削" },
    { ...legacy, id: "named2", topic: "Gradient descent" },
  ] };
  const send = createWorker({ data });
  for (const [title, quote, topic] of [
    ["Tennis backhand slice", "Open the racket face.", "网球切削"],
    ["Training neural networks", "Gradient descent uses the slope.", "Gradient descent"],
  ]) {
    const saved = await send({ action: "saveNote", videoId: videoB, videoTitle: title, quoteText: quote });
    assert.equal(saved.note.topic, topic);
  }
});

test("classification batches public excerpts, leaves private names local, and never overwrites a manual edit", async () => {
  const data = { ytd_settings: { aiApiKey: "fixture" }, ytd_notes: [
    { ...legacy, id: "one", text: "Public first excerpt", videoTitle: "Lesson one" },
    { ...legacy, id: "two", text: "Public second excerpt", videoTitle: "Lesson two",
      annotation: "Private thought", rawText: "Public unpolished excerpt" },
    { ...legacy, id: "three", videoTitle: "Unclear", text: "Good." },
    { ...legacy, id: "four", topic: "Private library name" },
  ] };
  const requests = [];
  let outcome;
  const send = createWorker({ data, prepare(worker) {
    worker.requestAiCompletion = async request => {
      requests.push(request);
      return new Promise(resolve => { outcome = resolve; });
    };
  } });
  await Promise.all([send({ action: "getNotes" }), send({ action: "getNotes" })]);
  await new Promise(setImmediate);
  assert.equal(requests.length, 1);
  const prompt = requests[0].messages[1].content;
  assert.doesNotMatch(prompt, /Private|library name/);
  assert.match(prompt, /Public unpolished excerpt/);
  assert.equal(JSON.parse(prompt).notes.length, 3);
  await send({ action: "updateNote", noteId: "one", topic: "", topicEdited: true,
    annotation: "", previous: { annotation: "", topic: "" } });
  outcome({ text: JSON.stringify({ assignments: [
    { index: 0, topic: "Ignored result" }, { index: 1, topic: "Public concept" }, { index: 2, topic: "" },
  ] }) });
  await new Promise(setImmediate);
  assert.equal(data.ytd_notes[0].topic, "");
  assert.equal(data.ytd_notes[0].topicSource, "manual");
  assert.equal(data.ytd_notes[1].topic, "Public concept");
  assert.equal(data.ytd_notes[2].topicSource, "unclassified");
  const edited = await send({ action: "updateNote", noteId: "two", annotation: "My revised thought", topic: "",
    topicEdited: false, previous: { annotation: "Private thought", topic: "" } });
  assert.equal(edited.note.topic, "Public concept");
  await send({ action: "getNotes" });
  await new Promise(setImmediate);
  assert.equal(requests.length, 1);
});

test("semantic matches reuse a prior group by its numbered public example", async () => {
  const data = { ytd_settings: { aiApiKey: "fixture" }, ytd_notes: [{
    ...legacy, topic: "My existing group", topicSource: "auto", annotation: "My private thoughts",
    rawText: "Reuse brush bristles to blend wet colors.", videoTitle: "Watercolor"
  }] };
  const requests = [];
  const send = createWorker({ data, prepare(worker) {
    worker.requestAiCompletion = async request => {
      requests.push(request);
      return { text: JSON.stringify({ assignments: [{ index: 0, topic: "Paint blending", referenceIndex: 0 }] }) };
    };
  } });
  const saved = await send({ action: "saveNote", videoId: videoB, quoteText: "Let the pigments mix on the paper." });
  await new Promise(setImmediate);
  const note = data.ytd_notes.find(n => n.id === saved.note.id);
  assert.equal(note.topic, "My existing group");
  assert.equal(note.topicSource, "auto");
  const payload = requests[0].messages[1].content;
  assert.doesNotMatch(payload, /My existing group|My private thoughts/);
  assert.equal(JSON.parse(payload).references[0].excerpt, data.ytd_notes[1].rawText);
});

test("an interrupted or failed classifier is not resubmitted on every notebook read", async () => {
  const data = { ytd_settings: { aiApiKey: "fixture" }, ytd_notes: [legacy] };
  let calls = 0;
  const configure = { data, prepare(worker) {
    worker.requestAiCompletion = async () => { calls++; throw Error("Provider temporarily unavailable"); };
  } };
  const send = createWorker(configure);
  await send({ action: "getNotes" });
  await new Promise(setImmediate);
  await send({ action: "getNotes" });
  const reopened = createWorker(configure);
  await reopened({ action: "getNotes" });
  await new Promise(setImmediate);
  assert.equal(calls, 1);
  data.ytd_notes[0].topicRetryAt = Date.now() - 1;
  await reopened({ action: "getNotes" });
  await new Promise(setImmediate);
  assert.equal(calls, 2);
});
