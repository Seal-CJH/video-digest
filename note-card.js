// The video page only hosts the frame. Note content and drafts stay inside
// extension contexts. The embedding script only supplies a routing token.
let session;
let draftKey;
const form = document.getElementById("form");
const thoughts = document.getElementById("thoughts");
const topic = document.getElementById("topic");
const topicInput = new NoteTopicInput(topic, document.getElementById("topicOrigin"));
const statusLine = document.getElementById("status");
const save = document.getElementById("save");
const retry = document.getElementById("retry");
const confirmClose = document.getElementById("confirm");
const attachFrame = document.getElementById("attach-frame");
const preview = document.getElementById("frame-preview");
let screenshot = null;
let screenshotSeconds;
let note = null;
let submitting = false;
let requestedTopics = false;

function command(cmd) {
  return chrome.runtime.sendMessage({ action: "playerCardCommand", cmd, session });
}

async function readCapture(cmd) {
  retry.hidden = true;
  statusLine.textContent = "";
  document.getElementById("excerpt").textContent = "Saving note…";
  try {
    const result = await command(cmd);
    if (!result?.success || !result.note) {
      throw new Error(result?.error || "Could not save this note.");
    }
    note = result.note;
    document.getElementById("time").textContent = note.timestamp;
    document.getElementById("source-title").textContent = note.videoTitle;
    document.getElementById("excerpt").textContent = note.text || note.rawText || "";
    screenshot = typeof result.screenshot === "string" && result.screenshot.startsWith("data:image/jpeg;base64,")
      ? result.screenshot : null;
    screenshotSeconds = result.screenshotSeconds;
    document.getElementById("frame-choice").hidden = !screenshot;
    const frameError = document.getElementById("frame-error");
    frameError.hidden = !result.screenshotError;
    frameError.textContent = result.screenshotError || "";
    if (screenshot) {
      const time = Math.floor(screenshotSeconds / 60) + ":" + String(screenshotSeconds % 60).padStart(2, "0");
      document.getElementById("frame-time").textContent = time;
      preview.src = screenshot;
    }
    updatePreview();
    // Typing can start before the transcript request finishes.
    if (!thoughts.value) thoughts.value = note.annotation || "";
    topicInput.apply(note);
    if (!note.topic && !note.topicSource) void refreshAutoTopic();
    save.disabled = false;
    if (document.activeElement === topic) void loadTopics();
  } catch (error) {
    document.getElementById("excerpt").textContent = "Note could not be saved";
    statusLine.textContent = error.message;
    retry.hidden = false;
  }
}

function updatePreview() {
  preview.hidden = !screenshot || !attachFrame.checked;
}
attachFrame.addEventListener("change", updatePreview);

async function refreshAutoTopic() {
  if (!note) return;
  const result = await chrome.runtime.sendMessage({ action: "getNoteTopic", session }).catch(() => null);
  if (result?.topicSource !== "auto" && result?.topicSource !== "unclassified") return;
  note = { ...note, topic: result.topic, topicSource: result.topicSource };
  topicInput.apply(note);
}

chrome.runtime.onMessage.addListener((message, sender) => {
  if (sender.id === chrome.runtime.id && message.action === "noteTopicsChanged") void refreshAutoTopic();
});

function modified() {
  return thoughts.value.trim() !== (note?.annotation || "") || topicInput.edited ||
    Boolean(screenshot && attachFrame.checked && !note?.hasScreenshot);
}

async function closeCard() {
  try {
    try {
      if (draftKey) sessionStorage.removeItem(draftKey);
    } catch {
      // Embedded storage can be disabled in the browser.
    }
    const result = await command("close");
    if (!result?.success) throw new Error(result?.error || "Could not close the note.");
  } catch (error) {
    statusLine.textContent = error.message;
  }
}

function requestClose() {
  if (submitting) return;
  if (!modified()) {
    void closeCard();
    return;
  }
  confirmClose.hidden = false;
  document.getElementById("actions").hidden = true;
  document.getElementById("keep").focus();
}

function keepEditing() {
  confirmClose.hidden = true;
  document.getElementById("actions").hidden = false;
  thoughts.focus();
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!note || submitting || !confirmClose.hidden) return;
  if (!modified()) {
    await closeCard();
    return;
  }
  submitting = true;
  save.disabled = true;
  attachFrame.disabled = true;
  thoughts.readOnly = topic.readOnly = true;
  statusLine.textContent = "";
  try {
    const annotation = thoughts.value.trim();
    const newTopic = topic.value.trim();
    const result = await chrome.runtime.sendMessage({
      action: "updateNote", session, annotation, topic: newTopic, topicEdited: topicInput.edited,
      previous: { annotation: note.annotation || "", topic: note.topic || "" },
      ...(attachFrame.checked && screenshot && { screenshot, screenshotSeconds }),
    });
    if (!result?.success) throw new Error(result?.error || "Could not save your changes.");
    note = result.note || { ...note, annotation, topic: newTopic };
    topicInput.reset(note);
    await closeCard();
  } catch (error) {
    statusLine.textContent = attachFrame.checked && /quota|storage.*full|disk.*full/i.test(error.message)
      ? "Screenshot storage is full. Uncheck Attach screenshot to save your text."
      : error.message;
  } finally {
    submitting = false;
    save.disabled = false;
    attachFrame.disabled = false;
    thoughts.readOnly = topic.readOnly = false;
  }
});

document.getElementById("close").addEventListener("click", requestClose);
document.getElementById("keep").addEventListener("click", keepEditing);
document.getElementById("discard").addEventListener("click", closeCard);
retry.addEventListener("click", () => void readCapture("retry"));
document.addEventListener("keydown", (event) => {
  if (event.isComposing) return;
  if (event.key === "Escape") {
    event.preventDefault();
    if (confirmClose.hidden) requestClose();
    else keepEditing();
  } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    if (!save.disabled) form.requestSubmit();
  }
});

async function loadTopics() {
  if (!note || requestedTopics) return;
  requestedTopics = true;
  try {
    const result = await chrome.runtime.sendMessage({ action: "getNoteTopics", session });
    if (!result?.success) throw new Error();
    const suggestions = document.getElementById("topics");
    for (const value of result.topics) suggestions.append(new Option(value));
  } catch {
    requestedTopics = false;
  }
}
topic.addEventListener("focus", loadTopics);

// Reparenting an iframe for fullscreen recreates its document on older
// Chrome. Session storage is tab-scoped, and the draft stays inside the frame.
form.addEventListener("input", () => {
  try {
    if (draftKey) sessionStorage.setItem(draftKey, JSON.stringify({
      thoughts: thoughts.value, topic: topic.value, topicEdited: topicInput.edited, attachFrame: attachFrame.checked,
    }));
  } catch {
    // The live editor continues to hold the draft.
  }
});

window.addEventListener("message", (event) => {
  const token = event.data?.session;
  const draftId = event.data?.draftId;
  if (session || event.source !== parent || !["https://www.youtube.com", "https://www.bilibili.com"].includes(event.origin) ||
      event.data?.type !== "ytd-open-note" || typeof token !== "string" ||
      !/^[0-9a-f-]{36}$/i.test(token) || typeof draftId !== "string" ||
      !/^[0-9a-f-]{36}$/i.test(draftId) || draftId === token) return;
  session = token;
  draftKey = "ytd-note-draft-" + draftId;
  try {
    const draft = JSON.parse(sessionStorage.getItem(draftKey));
    if (draft && typeof draft.thoughts === "string" && typeof draft.topic === "string") {
      thoughts.value = draft.thoughts;
      attachFrame.checked = draft.attachFrame === true;
      if (draft.topicEdited) {
        topic.value = draft.topic;
        topicInput.markEdited();
      }
    } else if (Array.isArray(draft) && draft.length === 2 && draft.every(value => typeof value === "string")) {
      [thoughts.value, topic.value] = draft;
      if (topic.value) topicInput.markEdited();
    }
  } catch {
    // The optional copy may be unavailable or unreadable.
  }
  thoughts.focus();
  void readCapture("read");
});

thoughts.focus();
