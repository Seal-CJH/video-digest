const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const context = vm.createContext({ TextEncoder, Blob, atob });
for (const file of ["settings.js", "zip-store.js", "notes-markdown.js"]) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", file), "utf8"), context);
}
const { topicKey, build, download } = context.YTD_NOTE_EXPORT;
const notes = [
  { topic: "网球正手", annotation: "先转肩\n再挥拍，练习 [[引拍]]。", text: "Prepare early.", videoId: "abcdefghijk", videoTitle: "Lesson [A]", timestampSeconds: 75 },
  { text: "Old note", videoId: "mnopqrstuvw", videoTitle: "Footwork", timestampSeconds: 9 },
  { topic: " 网球正手 ", annotation: "留出击球空间", rawText: "Make space.", videoId: "12345678901", videoTitle: "Lesson B", timestampSeconds: 123 },
];

test("a topic export collects notes from different videos with annotations and timestamp links", () => {
  const { filename, markdown } = build(notes, { topic: "网球正手" });
  assert.equal(filename, "网球正手.md");
  assert.ok(markdown.startsWith('---\ntitle: "网球正手"\ntags:\n  - vistill\ntopics:\n  - "网球正手"\n---\n'));
  assert.ok(markdown.includes("> 先转肩\n> 再挥拍，练习 [[引拍]]。"));
  assert.ok(markdown.includes("https://www.youtube.com/watch?v=abcdefghijk&t=75s"));
  assert.ok(markdown.includes("https://www.youtube.com/watch?v=12345678901&t=123s"));
  assert.ok(markdown.includes("Make space."));
  assert.doesNotMatch(markdown, /Old note|^## /m);
});

test("the notebook groups interleaved videos by topic and keeps legacy notes", () => {
  const { filename, markdown } = build(notes);
  assert.equal(filename, "Vistill Notes.md");
  assert.ok(markdown.startsWith('---\ntitle: "Vistill Notes"\ntags:\n  - vistill\n'));
  assert.ok(markdown.includes("\n# Vistill Notes\n"));
  assert.deepEqual(markdown.match(/^## .+$/gm), ["## 网球正手", "## Unfiled"]);
  assert.match(markdown, /先转肩[\s\S]*留出击球空间[\s\S]*## Unfiled[\s\S]*Old note/);
  const unfiled = build(notes, { topic: "" });
  assert.equal(unfiled.filename, "Unfiled.md");
  assert.doesNotMatch(unfiled.markdown, /My note|Lesson/);
});

test("export keeps Obsidian filenames portable, quotes YAML, and treats video text as literal", () => {
  const topic = 'a: "quote" / #网球?';
  const note = { ...notes[0], topic, text: "A\n![link](https://example.org/image)\n<img>" };
  const { filename, markdown } = build([note], { topic });
  assert.equal(JSON.parse(markdown.split("\n")[1].slice(7)), topic);
  assert.doesNotMatch(filename, /[/:#"?]/);
  assert.ok(markdown.includes("> A\n> !\\[link\\](https://example.org/image)\n> &lt;img&gt;"));
  assert.ok(markdown.includes("[Lesson \\[A\\] · 1:15]("));
  assert.equal(topicKey("  PRe\u0301p    work  "), topicKey("PRÉP Work"));
  assert.equal(build([], { topic: "CON" }).filename, "_CON.md");
});

test("export passes the complete UTF-8 Markdown file to the panel downloader", () => {
  let args;
  context.downloadTextFile = (...values) => { args = values; };
  download(notes, { topic: "网球正手" });
  const { markdown, filename } = build(notes, { topic: "网球正手" });
  assert.deepEqual(args, [markdown, filename, "text/markdown;charset=utf-8"]);
});

test("the Obsidian archive contains the selected topic, its JPEG and the correct Bilibili part link", async (t) => {
  const { execFileSync } = require("node:child_process");
  const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "digest-export-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const frame = { id: "note_frame", topic: "单板", annotation: "观察板刃", videoTitle: "进阶课",
    hasScreenshot: true, videoId: "bili:BV161TT6gE7L:p3", timestampSeconds: 123 };
  const jpg = Buffer.from([255, 216, 255, 217]);
  const downloaded = [];
  context.downloadBlob = (blob, name) => downloaded.push({ blob, name });
  const readScreenshot = async (id) => {
    assert.equal(id, frame.id);
    return "data:image/jpeg;base64," + jpg.toString("base64");
  };
  await download([frame, { ...frame, id: "excluded", topic: "Other" }], { topic: "单板", readScreenshot });
  assert.equal(downloaded[0].name, "单板.zip");
  const zip = path.join(dir, downloaded[0].name);
  fs.writeFileSync(zip, Buffer.from(await downloaded[0].blob.arrayBuffer()));
  execFileSync("unzip", ["-t", zip]);
  assert.deepEqual(execFileSync("unzip", ["-p", zip, "assets/note_frame.jpg"]), jpg);
  const markdown = execFileSync("unzip", ["-p", zip, "*.md"], { encoding: "utf8" });
  assert.match(markdown, /!\[Video frame\]\(assets\/note_frame\.jpg\)/);
  assert.match(markdown, /BV161TT6gE7L\/\?p=3&t=123\)/);
  assert.ok(markdown.includes("观察板刃"));
  assert.doesNotMatch(markdown, /excluded|Other/);
  await assert.rejects(download([frame], { readScreenshot: async () => { throw new Error("missing frame"); } }), /missing frame/);
  assert.equal(downloaded.length, 1, "a missing screenshot must not yield a broken archive");
});
