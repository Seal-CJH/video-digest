const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const { webcrypto } = require("node:crypto");

const bvid = "BV161TT6gE7L";
const id = "bili:" + bvid + ":p2";
const view = { bvid, pages: [{ page: 1, cid: 131 }, { page: 2, cid: 932 }] };
const humanUrl = "//aisubtitle.hdslb.com/bfs/subtitle/track.json?auth_key=fixture";
const captions = { body: [
  { from: 65.44, to: 67.5, content: " 立刃 " },
  { from: 1.25, to: 4, content: "重心" },
  { from: -1, to: 1, content: "Invalid" },
  { from: 8, to: 7, content: "Invalid" },
] };
const player = { bvid, cid: 932, need_login_subtitle: true, subtitle: { subtitles: [
  { lan: "ai-zh", subtitle_url: "//aisubtitle.hdslb.com/bfs/ai_subtitle/track" },
  { lan: "zh-Hans", subtitle_url: "" }, { lan: "zh-Hans", subtitle_url: humanUrl },
] } };
const source = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

function provider(responses) {
  const requests = [];
  const context = vm.createContext({ URL, AbortSignal, async fetch(url, options) {
    requests.push({ url, options });
    const response = responses.shift();
    if (response instanceof Error) throw response;
    assert.ok(response, "unexpected request");
    return response instanceof Response ? response : Response.json(response);
  } });
  vm.runInContext(source("bilibili-transcript.js"), context);
  return { context, requests, run: vm.runInContext("BILI_TRANSCRIPTS.fetchTranscript", context) };
}
const success = data => ({ code: 0, data });

test("native cues use the requested part and keep fractional timing, with session credentials only on Bilibili API requests", async () => {
  const { run, requests } = provider([success(view), success(player), captions]);
  const result = await run(id);
  assert.equal(result.success, true);
  assert.equal(result.language, "zh-Hans");
  assert.deepEqual(Array.from(result.transcript, line => line.start), [1.25, 65.44]);
  assert.equal(result.transcriptText, "重心 立刃");
  assert.equal(result.transcriptTextTimestamped, "[0:01] 重心\n[1:05] 立刃");
  assert.equal(JSON.stringify(result).includes("auth_key"), false);
  assert.deepEqual(requests.map(({url}) => url.href), [
    "https://api.bilibili.com/x/web-interface/view?bvid=" + bvid,
    "https://api.bilibili.com/x/player/wbi/v2?bvid=" + bvid + "&cid=932",
    "https:" + humanUrl,
  ]);
  assert.deepEqual(requests.map(({options}) => options.credentials), ["include", "include", "omit"]);
  assert.ok(requests.every(({options}) => options.redirect === "error"));
});

test("the adapter distinguishes an empty accessible list, login, mismatched part, unavailable track and network error", async () => {
  for (const [label, responses, expected, calls] of [
    ["no tracks", [success(view), success({ need_login_subtitle: false, subtitle: { subtitles: [] } })], "BILIBILI_NO_SUBTITLES", 2],
    ["login", [success(view), success({ need_login_subtitle: true, subtitle: { subtitles: [] } })], "BILIBILI_LOGIN_REQUIRED", 2],
    ["login and blank URL", [success(view), success({ need_login_subtitle: true, subtitle: { subtitles: [{ subtitle_url: "" }] } })], "BILIBILI_LOGIN_REQUIRED", 2],
    ["missing subtitle data", [success(view), success({})], "BILIBILI_UNAVAILABLE", 2],
    ["blocked endpoint", [{ code: -412 }], "BILIBILI_UNAVAILABLE", 1],
    ["missing part", [success({ ...view, pages: view.pages.slice(0, 1) })], "BILIBILI_UNAVAILABLE", 1],
    ["stale player", [success(view), success({ ...player, cid: 131 })], "BILIBILI_UNAVAILABLE", 2],
    ["unsafe link", [success(view), success({ subtitle: { subtitles: [{ subtitle_url: "//subtitle.bilibili.com.example.com/file" }] } })], "BILIBILI_UNAVAILABLE", 2],
    ["nonstandard port", [success(view), success({ subtitle: { subtitles: [{ subtitle_url: "http://aisubtitle.hdslb.com:8080/file" }] } })], "BILIBILI_UNAVAILABLE", 2],
    ["userinfo", [success(view), success({ subtitle: { subtitles: [{ subtitle_url: "https://user@aisubtitle.hdslb.com/file" }] } })], "BILIBILI_UNAVAILABLE", 2],
    ["unrelated legacy path", [success(view), success({ subtitle: { subtitles: [{ subtitle_url: "http://i0.hdslb.com/bfs/face/portrait.json" }] } })], "BILIBILI_UNAVAILABLE", 2],
    ["unexpected legacy filename", [success(view), success({ subtitle: { subtitles: [{ subtitle_url: "http://i0.hdslb.com/bfs/subtitle/image.jpg" }] } })], "BILIBILI_UNAVAILABLE", 2],
    ["logged out API", [{ code: -101 }], "BILIBILI_LOGIN_REQUIRED", 1],
    ["offline", [new TypeError("offline")], "BILIBILI_NETWORK", 1],
  ]) {
    const { run, requests } = provider(responses);
    assert.equal((await run(id)).error, expected, label);
    assert.equal(requests.length, calls, label);
  }
});

test("an HTTP track is upgraded before fetching and a failed preferred track falls back to another offered language", async () => {
  const legacyPath = "i0.hdslb.com/bfs/subtitle/" + "c".repeat(40) + ".json";
  const tracks = [{ lan: "zh-Hans", subtitle_url: "http:" + humanUrl }, { lan: "en", subtitle_url: "http://" + legacyPath }];
  for (const response of [new Response("", { status: 403 }), new Error("offline"), {}, { body: [] }, new Response("")]) {
    const { run, requests } = provider([success(view), success({ subtitle: { subtitles: tracks } }), response, captions]);
    const result = await run(id);
    assert.equal(result.success, true);
    assert.equal(result.language, "en");
    assert.deepEqual(requests.slice(2).map(({url}) => url.href), ["https:" + humanUrl, "https://" + legacyPath]);
    assert.ok(requests.slice(2).every(({options}) => options.credentials === "omit"));
  }
});

test("empty cues, failed requests and untried tracks produce distinct outcomes within the retry budget", async () => {
  function create(tracks, responses) {
    return provider([success(view), success({ subtitle: { subtitles: tracks.map(i => ({
      lan: "en", subtitle_url: "https://aisubtitle.hdslb.com/bfs/subtitle/" + i + ".json",
    })) } }), ...responses]);
  }
  const empty = { body: [] };
  const malformed = { body: [{ from: 8, to: 2, content: "Invalid times" }] };
  for (const [tracks, responses, error] of [
    [[1, 1, 2], [empty, empty], "BILIBILI_NO_SUBTITLES"],
    [[1, 2], [new Response("", { status: 403 }), empty], "BILIBILI_UNAVAILABLE"],
    [[1, 2], [empty, new Error("offline")], "BILIBILI_NETWORK"],
    [[1, 2], [malformed, empty], "BILIBILI_UNAVAILABLE"],
    [[1, 2], [new Response("", { status: 429 })], "BILIBILI_UNAVAILABLE"],
    [[1, 2], [new Response("", { status: 412 })], "BILIBILI_UNAVAILABLE"],
    [[1, 2, 3, 4], [empty, empty, empty], "BILIBILI_UNAVAILABLE"],
  ]) {
    const { run, requests } = create(tracks, responses);
    assert.equal((await run(id)).error, error);
    assert.equal(requests.length, 2 + responses.length);
  }
});

test("concurrent Bilibili panels share the provider request and reopen from the per-part cache without a key", async () => {
  const { context, requests } = provider([success(view), success(player), captions]);
  const stored = {};
  const listener = { addListener() {} };
  Object.assign(context, {
    crypto: webcrypto, console, importScripts() {}, YTD_SETTINGS: require("../settings.js"),
    chrome: {
      sidePanel: { setPanelBehavior() {} }, tabs: { onUpdated: listener },
      runtime: { onStartup: listener, onInstalled: listener, onMessage: listener },
      storage: { onChanged: listener, local: {
        async setAccessLevel() {},
        async get(key) { return key == null ? stored : { [key]: stored[key] }; },
        async set(changes) { Object.assign(stored, changes); },
        async remove(key) { delete stored[key]; },
      } },
    },
  });
  vm.runInContext(source("digest-cache.js"), context);
  vm.runInContext(source("background.js"), context);
  const results = await Promise.all([context.handleFetchTranscript(id), context.handleFetchTranscript(id)]);
  assert.ok(results.every(result => result.success));
  assert.equal((await context.handleFetchTranscript(id)).transcriptText, "重心 立刃");
  assert.equal(requests.length, 3);
  assert.deepEqual(Object.keys(stored), ["digest_" + id]);
  assert.equal(JSON.stringify(stored).includes("auth_key"), false);
});
