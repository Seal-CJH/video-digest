// Each topic becomes an Obsidian note or a section of the full notebook.
var YTD_NOTE_EXPORT = (() => {
  const notebookTitle = "Video Digest Notes";
  const unfiledTitle = "Unfiled";

  function singleLine(value) {
    return String(value ?? "").normalize("NFC").replace(/\s+/gu, " ").trim();
  }

  function topicKey(topic) {
    return singleLine(topic).toLowerCase();
  }

  function literal(text) {
    return text
      .replace(/[\\`*_[\]~#^|=%]/g, "\\$&")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function quoted(text) {
    return text.replace(/\r\n?/g, "\n")
      .split("\n")
      .map((line) => "> " + line)
      .join("\n");
  }

  function formatNote(note, imagePath) {
    const blocks = [];
    const annotation = (note.annotation || "").trim();
    if (annotation) blocks.push("> [!note] My note\n" + quoted(annotation));

    const excerpt = note.text || note.rawText;
    if (excerpt) blocks.push("> [!quote] Saved excerpt\n" + quoted(literal(excerpt)));
    if (imagePath) blocks.push("![Video frame](" + imagePath + ")");

    const offset = Number(note.timestampSeconds);
    const seconds = Number.isFinite(offset) ? Math.max(0, Math.floor(offset)) : 0;
    const time = Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
    const label = literal(singleLine(note.videoTitle) || "Video") + " · " + time;
    let source = label;
    try {
      const url = YTD_SETTINGS.timestampedVideoUrl(note.videoId, seconds);
      source = "[" + label + "](" + url + ")";
    } catch {
      // Retain the content and source label of legacy notes missing a video ID.
    }
    const channel = singleLine(note.channelName);
    blocks.push(channel ? source + " · " + literal(channel) : source);
    return blocks.join("\n\n");
  }

  function filenameFor(title) {
    const stem = title.replace(/[<>:"/\\|?*#^[\]\u0000-\u001F]/g, " ");
    let name = Array.from(singleLine(stem))
      .slice(0, 60).join("").replace(/^[. ]+|[. ]+$/g, "");
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) name = "_" + name;
    return (name || notebookTitle) + ".md";
  }

  // null selects the entire notebook. An empty topic selects unfiled notes.
  function build(notes, { topic = null, imagePaths = new Map() } = {}) {
    const groups = new Map();
    const selectedKey = topic === null ? null : topicKey(topic);
    for (const note of notes) {
      const key = topicKey(note.topic);
      if (selectedKey !== null && key !== selectedKey) continue;
      if (!groups.has(key)) {
        groups.set(key, { title: singleLine(note.topic) || unfiledTitle, notes: [] });
      }
      groups.get(key).notes.push(note);
    }

    const title = selectedKey === null ? notebookTitle : singleLine(topic) || unfiledTitle;
    const properties = ["---", "title: " + JSON.stringify(title), "tags:", "  - video-digest"];
    const topics = [...groups].filter(([key]) => key);
    if (topics.length) {
      properties.push("topics:");
      for (const [, group] of topics) properties.push("  - " + JSON.stringify(group.title));
    }
    properties.push("---");
    const sections = [properties.join("\n"), "# " + literal(title)];
    for (const group of groups.values()) {
      if (selectedKey === null) sections.push("## " + literal(group.title));
      sections.push(group.notes.map(note => formatNote(note, imagePaths.get(note.id))).join("\n\n---\n\n"));
    }
    return { filename: filenameFor(title), markdown: sections.join("\n\n") + "\n" };
  }

  async function download(notes, { topic = null, readScreenshot } = {}) {
    const imagePaths = new Map();
    const files = [];
    for (const note of notes) {
      if (!note.hasScreenshot || imagePaths.has(note.id)) continue;
      if (topic !== null && topicKey(topic) !== topicKey(note.topic)) continue;
      if (!/^[A-Za-z0-9_-]{1,100}$/.test(note.id)) throw new Error("Invalid screenshot ID.");
      const dataUrl = await readScreenshot(note.id);
      const encoded = dataUrl.slice("data:image/jpeg;base64,".length);
      const bytes = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
      const name = "assets/" + note.id + ".jpg";
      files.push({ name, bytes });
      imagePaths.set(note.id, name);
    }
    const { filename, markdown } = build(notes, { topic, imagePaths });
    if (!files.length) {
      downloadTextFile(markdown, filename, "text/markdown;charset=utf-8");
      return;
    }
    files.unshift({ name: filename, bytes: new TextEncoder().encode(markdown) });
    downloadBlob(buildStoredZip(files), filename.replace(/\.md$/, ".zip"));
  }

  return { topicKey, build, download };
})();
