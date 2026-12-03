// The video page only hosts the frame. Note content and drafts stay inside
// extension contexts. The embedding script only supplies a routing token.
const ui = typeof VISTILL_UI !== "undefined" ? VISTILL_UI : null;
let session;
let draftKey;
let themePreference = "auto";
let currentLang = "en";
let hostPageDark;
let hostOrigin = "";
let captureState = "loading";

const form = document.getElementById("form");
const thoughts = document.getElementById("thoughts");
const topic = document.getElementById("topic");
const topicOrigin = document.getElementById("topicOrigin");
const topicInput = new NoteTopicInput(topic, topicOrigin);
const statusLine = document.getElementById("status");
const save = document.getElementById("save");
const retry = document.getElementById("retry");
const cancel = document.getElementById("cancel");
const confirmClose = document.getElementById("confirm");
const attachFrame = document.getElementById("attach-frame");
const preview = document.getElementById("frame-preview");
let screenshot = null;
let screenshotSeconds;
let note = null;
let submitting = false;
let requestedTopics = false;

function t(key, fallback, params) {
  return ui ? ui.t(currentLang, key, params) : fallback;
}

function applyCardTheme() {
  const options = typeof hostPageDark === "boolean" ? { pageDark: hostPageDark } : {};
  if (ui) {
    ui.applyTheme(document, themePreference, options);
    return;
  }
  const root = document?.documentElement;
  if (!root || typeof root.setAttribute !== "function") return;
  if (themePreference === "light" || themePreference === "dark") {
    root.setAttribute("data-theme", themePreference);
  } else if (typeof hostPageDark === "boolean") {
    root.setAttribute("data-theme", hostPageDark ? "dark" : "light");
  } else if (typeof root.removeAttribute === "function") {
    root.removeAttribute("data-theme");
  }
}

function detectPlatform(currentNote) {
  if (typeof currentNote?.videoId === "string" && currentNote.videoId.startsWith("bili:")) {
    return "bilibili";
  }
  if (typeof currentNote?.timestampedUrl === "string" && currentNote.timestampedUrl.includes("bilibili.com")) {
    return "bilibili";
  }
  if (hostOrigin === "https://www.bilibili.com") return "bilibili";
  if (currentNote || hostOrigin === "https://www.youtube.com") return "youtube";
  return "";
}

function updatePlatformBadge() {
  const platformEl = document.getElementById("source-platform");
  if (!platformEl) return;
  const platform = detectPlatform(note);
  if (!platform) {
    platformEl.hidden = true;
    platformEl.textContent = "";
    return;
  }
  platformEl.hidden = false;
  platformEl.textContent = platform === "bilibili"
    ? t("platformBilibili", "B站")
    : t("platformYouTube", "YT");
}

function syncTopicInputCopy() {
  if (topicOrigin) {
    topicOrigin.textContent = !topicInput.edited && note?.topicSource === "auto" && note?.topic
      ? t("autoAssigned", "Auto-assigned")
      : "";
  }
  if (topic) {
    const isUnfiledPlaceholder = topicInput.edited ||
      note?.topicSource === "manual" ||
      note?.topicSource === "unclassified";
    topic.placeholder = isUnfiledPlaceholder
      ? t("unfiled", "Unfiled")
      : t("topicPlaceholder", "Auto-file or enter a topic");
  }
}

function applyCardLanguage() {
  if (document?.documentElement) {
    document.documentElement.lang = currentLang;
  }
  if (typeof document !== "undefined") {
    document.title = t("noteCardPageTitle", "Edit Vistill note");
  }
  ui?.applyI18n?.(document, currentLang);
  if (preview) {
    preview.alt = t("framePreviewAlt", "Video frame to attach to this note");
  }
  const excerptEl = document.getElementById("excerpt");
  if (excerptEl) {
    if (captureState === "loading") {
      excerptEl.textContent = t("savingNoteEllipsis", "Saving note...");
    } else if (captureState === "error") {
      excerptEl.textContent = t("noteCouldNotBeSaved", "Note could not be saved");
    }
  }
  updatePlatformBadge();
  syncTopicInputCopy();
}

async function initPreferences() {
  if (!ui) return;
  const storage = typeof chrome !== "undefined" ? chrome?.storage?.local : null;
  const [storedTheme, storedLang] = await Promise.all([
    ui.readThemePreference(storage),
    ui.readLanguagePreference(storage),
  ]);
  themePreference = storedTheme;
  currentLang = storedLang;
  applyCardTheme();
  applyCardLanguage();
  ui.watchPreferences(typeof chrome !== "undefined" ? chrome : null, {
    onThemeChange(nextTheme) {
      themePreference = nextTheme;
      applyCardTheme();
    },
    onLanguageChange(nextLang) {
      currentLang = nextLang;
      applyCardLanguage();
    },
  });
}

function command(cmd) {
  return chrome.runtime.sendMessage({ action: "playerCardCommand", cmd, session });
}

async function readCapture(cmd) {
  retry.hidden = true;
  statusLine.textContent = "";
  captureState = "loading";
  document.getElementById("excerpt").textContent = t("savingNoteEllipsis", "Saving note...");
  try {
    const result = await command(cmd);
    if (!result?.success || !result.note) {
      throw new Error(result?.error || t("couldNotSaveThisNote", "Could not save this note."));
    }
    note = result.note;
    captureState = "ready";
    document.getElementById("time").textContent = note.timestamp;
    document.getElementById("source-title").textContent = note.videoTitle;
    document.getElementById("excerpt").textContent = note.text || note.rawText || "";
    updatePlatformBadge();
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
    syncTopicInputCopy();
    if (!note.topic && !note.topicSource) void refreshAutoTopic();
    save.disabled = false;
    if (document.activeElement === topic) void loadTopics();
  } catch (error) {
    captureState = "error";
    document.getElementById("excerpt").textContent = t("noteCouldNotBeSaved", "Note could not be saved");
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
  syncTopicInputCopy();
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
    if (!result?.success) throw new Error(result?.error || t("couldNotCloseNote", "Could not close the note."));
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
    if (!result?.success) throw new Error(result?.error || t("couldNotSaveChanges", "Could not save changes."));
    note = result.note || { ...note, annotation, topic: newTopic };
    topicInput.reset(note);
    syncTopicInputCopy();
    await closeCard();
  } catch (error) {
    statusLine.textContent = attachFrame.checked && /quota|storage.*full|disk.*full/i.test(error.message)
      ? t("screenshotStorageFull", "Screenshot storage is full. Uncheck Attach screenshot to save your text.")
      : error.message;
  } finally {
    submitting = false;
    save.disabled = false;
    attachFrame.disabled = false;
    thoughts.readOnly = topic.readOnly = false;
  }
});

document.getElementById("close").addEventListener("click", requestClose);
if (cancel) cancel.addEventListener("click", requestClose);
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
  syncTopicInputCopy();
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
  hostOrigin = event.origin;
  if (typeof event.data.pageDark === "boolean") {
    hostPageDark = event.data.pageDark;
    applyCardTheme();
  }
  updatePlatformBadge();
  try {
    const draft = JSON.parse(sessionStorage.getItem(draftKey));
    if (draft && typeof draft.thoughts === "string" && typeof draft.topic === "string") {
      thoughts.value = draft.thoughts;
      attachFrame.checked = draft.attachFrame === true;
      if (draft.topicEdited) {
        topic.value = draft.topic;
        topicInput.markEdited();
        syncTopicInputCopy();
      }
    } else if (Array.isArray(draft) && draft.length === 2 && draft.every(value => typeof value === "string")) {
      [thoughts.value, topic.value] = draft;
      if (topic.value) {
        topicInput.markEdited();
        syncTopicInputCopy();
      }
    }
  } catch {
    // The optional copy may be unavailable or unreadable.
  }
  thoughts.focus();
  void readCapture("read");
});

void initPreferences();
thoughts.focus();
