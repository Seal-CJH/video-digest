/**
 * SIDE PANEL LOGIC
 *
 * Handles the UI for Vistill: video detection, transcript analysis,
 * bilingual reading, note-taking, and export features.
 */

const DEBUG = false;
const debugLog = (...args) => {
  if (DEBUG) console.log(...args);
};

// ============================================================
// STATE
// ============================================================

let currentUiLanguage = "en";
let currentVideoId = null;

function uiT(key, params, fallback) {
  const api = globalThis.VISTILL_UI;
  if (api && typeof api.t === "function") {
    return api.t(currentUiLanguage, key, params || {});
  }
  return fallback;
}

function applyPanelLanguage(language) {
  const api = globalThis.VISTILL_UI;
  currentUiLanguage = api?.normalizeLanguage ? api.normalizeLanguage(language) : "en";
  if (typeof document === "undefined") return;
  if (document.documentElement) document.documentElement.lang = currentUiLanguage;
  if (typeof document.title === "string") {
    document.title = uiT("panelTitle", {}, "Vistill");
  }
  api?.applyI18n?.(document, currentUiLanguage);
  const settingsBtn = document.getElementById("settingsBtn");
  if (settingsBtn && typeof settingsBtn.setAttribute === "function") {
    const label = uiT("openVistillSettings", {}, "Open Vistill settings");
    settingsBtn.setAttribute("aria-label", label);
    settingsBtn.setAttribute("title", label);
  }
  if (typeof renderNotes === "function" && savedNotes?.length) renderNotes();
  if (typeof renderAnalysisResults === "function" && currentAnalysis) {
    renderAnalysisResults(currentAnalysis);
  }
}

async function initThemeAndLanguage() {
  const api = globalThis.VISTILL_UI;
  if (!api || typeof document === "undefined") return;
  const storage = chrome?.storage?.local;
  try {
    await api.loadAndApplyTheme(storage, document);
    const language = await api.readLanguagePreference(storage);
    applyPanelLanguage(language);
  } catch {
    api.applyTheme(document, "auto");
  }
  api.watchPreferences(chrome, {
    onThemeChange: (theme) => api.applyTheme(document, theme),
    onLanguageChange: (language) => applyPanelLanguage(language),
  });
}
let currentVideoUrl = null;
let currentAnalysis = null;
let currentTranscript = null;
let currentTranscriptText = null; // Plain text (for display/export)
let currentTranscriptTimestamped = null; // With timestamps for AI analysis
let currentTranscriptLanguage = null;
let currentVideoTitle = "";
let currentChannelName = "";
let currentVideoDescription = "";
let currentVideoDuration = 0;
let pendingOverview = null;
let youtubeTabId = null;
let digestGeneration = 0;
let panelConfig = null;
let errorAction = null;
let digestState = "welcome";
let activePanelTab = "transcript";

// --- Translation state ---
// The universal language control supports original content, Chinese, and an
// aligned bilingual view across Transcript, Overview, and Notes.
let currentTranscriptMode = "original";
const DISPLAY_LANGUAGE_MODE_KEY = "ytd_display_language_modes_by_video";
const DISPLAY_LANGUAGE_MODES = new Set(["original", "zh", "bilingual"]);
let translationGeneration = 0; // Invalidates responses from older UI modes/videos.
let translationWorkCount = 0;
let transcriptScrollObserver = null;
// Stable keys include the video, source mode, language, and semantic segment ID.
let transcriptParagraphCache = new Map();
let interfaceTranslationCache = new Map();
let interfaceTranslationInFlight = new Set();
let interfaceTranslationFailures = new Set();
const TRANSLATION_MESSAGE_TIMEOUT_MS = 130_000;
const TRANSLATION_BATCH_SIZE = 3;

// --- Transcript search state ---
// Matches point to visible marks in the active transcript language mode.
// Search navigation only scrolls the panel. It does not seek the video.
let transcriptSearchMatches = [];
let transcriptSearchIndex = -1;

/**
 * Prevent a stopped service worker or dead message channel from leaving the
 * transcript queue stuck forever. The underlying Chrome message cannot be
 * cancelled, so settled guards deliberately ignore any late response.
 */
function sendTranslationMessage(message) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timeoutId;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      callback(value);
    };

    timeoutId = setTimeout(() => {
      finish(
        reject,
        new Error(
          "Translation request timed out after 130 seconds. Please Retry.",
        ),
      );
    }, TRANSLATION_MESSAGE_TIMEOUT_MS);

    let messagePromise;
    try {
      messagePromise = chrome.runtime.sendMessage(message);
    } catch (error) {
      finish(reject, error);
      return;
    }

    Promise.resolve(messagePromise).then(
      (result) => finish(resolve, result),
      (error) => finish(reject, error),
    );
  });
}

// --- Auto-scroll state (follow video playback in transcript) ---
let autoScrollEnabled = true; // True = scroll transcript to follow video playback
let autoScrollInterval = null; // setInterval ID for polling video time
let lastAutoScrollTime = 0; // Timestamp of last programmatic scroll (ignores scroll events within 1s)

// --- Transcript reading position state ---
// Session storage survives a side panel close but clears when Chrome closes.
const TRANSCRIPT_VIEW_STATE_KEY = "ytd_transcript_view_state";
let pendingTranscriptViewState = null;
let pendingVideoPreferences = null;
let transcriptViewStateSaveTimer = null;
let isRestoringTranscriptView = false;
let lastTranscriptScrollTop = null;

// ============================================================
// TRANSCRIPT GROUPING
// ============================================================

const TRANSCRIPT_SEGMENT_LIMITS = Object.freeze({
  minChars: 60,
  idealChars: 180,
  maxChars: 320,
  maxSeconds: 20,
});

function normalizeCaptionText(text) {
  return String(text || "")
    .replace(/\s+/g, " ")
    .replace(/([\u3400-\u9fff])\s+([\u3400-\u9fff])/g, "$1$2")
    .replace(/([，。；：！？])\s+(?=[\u3400-\u9fff])/g, "$1")
    .replace(/\s+([,.;:!?，。；：！？])/g, "$1")
    .trim();
}

/**
 * Splits a single oversized thought at the strongest nearby punctuation.
 * Word boundaries are the final safety valve for captions with no punctuation.
 */
function splitOversizedThought(text, maxChars) {
  const parts = [];
  let rest = normalizeCaptionText(text);

  while (rest.length > maxChars) {
    const windowText = rest.slice(0, maxChars + 1);
    const lowerBound = Math.floor(maxChars * 0.55);
    let cut = -1;

    for (const pattern of [/[;:；：]\s*/g, /[,，]\s*/g, /\s/g]) {
      pattern.lastIndex = 0;
      let match;
      while ((match = pattern.exec(windowText))) {
        if (match.index >= lowerBound) cut = match.index + match[0].length;
      }
      if (cut > 0) break;
    }

    if (cut <= 0) cut = maxChars;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }

  if (rest) parts.push(rest);
  return parts;
}

/**
 * Reconstructs complete sentences across raw caption boundaries. Each segment
 * keeps the timestamp of the first caption that contributed text. Character
 * and time limits prevent a malformed Supadata entry from becoming one giant
 * row while punctuation remains the preferred boundary.
 */
function groupTranscriptEntries(entries, limits = TRANSCRIPT_SEGMENT_LIMITS) {
  if (!Array.isArray(entries) || entries.length === 0) return [];

  const pieces = [];
  entries.forEach((entry, entryIndex) => {
    const text = normalizeCaptionText(entry?.text);
    if (!text) return;
    const start = Number.isFinite(Number(entry.start)) ? Number(entry.start) : 0;
    const duration = Math.max(0, Number(entry.duration) || 0);
    const sentenceParts =
      text.match(/[^.!?;:,。！？；：，]+(?:[.!?;:,。！？；：，]+["')\]”’）】」』]*|$)/g) ||
      [text];
    let consumedChars = 0;

    sentenceParts.forEach((sentencePart) => {
      const cleanPart = normalizeCaptionText(sentencePart);
      if (!cleanPart) return;
      const oversizedParts = splitOversizedThought(cleanPart, limits.maxChars);
      oversizedParts.forEach((part, partIndex) => {
        const ratio = text.length ? Math.min(1, consumedChars / text.length) : 0;
        pieces.push({
          text: part,
          start: start + duration * ratio,
          semanticEnd:
            /[.!?。！？]["')\]”’）】」』]*$/.test(part) ||
            oversizedParts.length > 1,
          clauseEnd: /[;:,；：，]["')\]”’）】」』]*$/.test(part),
          sourceOrder: `${entryIndex}:${partIndex}`,
        });
        consumedChars += part.length + 1;
      });
    });
  });

  const grouped = [];
  let current = null;

  const flush = () => {
    if (!current || !current.text.trim()) return;
    const index = grouped.length;
    const text = normalizeCaptionText(current.text);
    grouped.push({
      id: `segment-${index}-${Math.round(current.start * 1000)}`,
      start: current.start,
      text,
      texts: [text],
    });
    current = null;
  };

  pieces.forEach((piece) => {
    if (!current) current = { start: piece.start, text: "" };
    current.text = normalizeCaptionText(`${current.text} ${piece.text}`);
    const elapsed = Math.max(0, piece.start - current.start);
    const comfortablySized = current.text.length >= limits.minChars;
    const reachedIdeal = current.text.length >= limits.idealChars;
    const atNaturalBoundary =
      piece.semanticEnd ||
      (piece.clauseEnd &&
        (reachedIdeal ||
          current.text.length >= limits.maxChars ||
          elapsed >= limits.maxSeconds));
    const reachedGuardrail =
      atNaturalBoundary &&
      (current.text.length >= limits.maxChars || elapsed >= limits.maxSeconds);
    const reachedHardGuardrail =
      current.text.length >= Math.round(limits.maxChars * 1.2) ||
      elapsed >= limits.maxSeconds + 5;

    if (
      (atNaturalBoundary && (comfortablySized || elapsed >= 8)) ||
      (atNaturalBoundary && reachedIdeal) ||
      reachedGuardrail ||
      reachedHardGuardrail
    ) {
      flush();
    }
  });
  flush();

  return grouped;
}

// ============================================================
// INITIALIZATION
// ============================================================

document.addEventListener("DOMContentLoaded", async () => {
  void initThemeAndLanguage();
  const tabParam = new URL(window.location.href).searchParams.get("tabId");
  if (!tabParam || !/^\d+$/.test(tabParam)) return;
  youtubeTabId = Number(tabParam);
  setTranscriptModeButtons("original");
  setupEventListeners();
  await YTD_DIGEST_CACHE.prune().catch((error) => debugLog("Cache cleanup failed:", error));

  const configStatus = await chrome.runtime.sendMessage({
    action: "checkConfig",
  });

  // A settings save received during startup is newer than this initial read.
  if (panelConfig === null) await applyPanelConfig(configStatus);
});

async function applyPanelConfig(configStatus) {
  const previous = panelConfig;
  if (previous && previous.hasAiKey === configStatus.hasAiKey &&
      previous.hasSupadataKey === configStatus.hasSupadataKey) return;
  panelConfig = configStatus;
  if (currentVideoId) {
    if (previous?.hasAiKey === configStatus.hasAiKey && YTD_SETTINGS.isBilibiliVideoId(currentVideoId)) return;
    return startDigest(currentVideoId, currentVideoUrl);
  }
  const generation = digestGeneration;
  try {
    const tab = await chrome.tabs.get(youtubeTabId);
    if (generation === digestGeneration && configStatus === panelConfig) {
      await handleVideoUrl(tab.url);
    }
  } catch (error) {
    if (generation === digestGeneration) showState("welcome");
  }
}

// A panel belongs to the tab encoded in its path. Chrome hides or restores
// the panel when the active tab changes. Only navigation inside its own tab
// changes what this document should display, including YouTube SPA navigation.
function getNavigationUrl(changeInfo, tab) {
  if (changeInfo.url) return changeInfo.url;
  if (changeInfo.status !== "loading" && changeInfo.status !== "complete") return "";
  return tab?.pendingUrl || tab?.url || "";
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (tabId !== youtubeTabId || panelConfig === null) return;
  const url = getNavigationUrl(changeInfo, tab);
  if (url) handleVideoUrl(url);
});

function handleVideoUrl(url) {
  const videoId = YTD_SETTINGS.getWatchVideoId(url);
  if (videoId !== currentVideoId) return startDigest(videoId, url);
}

function setupEventListeners() {
  // Tab switching
  document.querySelectorAll(".tab").forEach((tab) => {
    tab.addEventListener("click", () => switchTab(tab.dataset.tab));
  });

  // Error retry
  document.getElementById("errorBtn").addEventListener("click", () => {
    if (errorAction) {
      errorAction();
      return;
    }
    if (currentVideoId) {
      startDigest(currentVideoId, currentVideoUrl);
    }
  });

  document.getElementById("errorNotesBtn")?.addEventListener("click", () => {
    switchTab("notes");
  });

  document.getElementById("notesUndoBtn")?.addEventListener("click", () => {
    undoNoteDeletion();
  });

  document.getElementById("settingsBtn")?.addEventListener("click", () => {
    chrome.runtime.sendMessage({ action: "openOptions" });
  });

  // Transcript actions
  document
    .getElementById("copyTranscriptBtn")
    ?.addEventListener("click", copyTranscript);
  document
    .getElementById("exportTranscriptBtn")
    ?.addEventListener("click", exportTranscript);
  document.querySelectorAll(".transcript-mode-btn").forEach((button) => {
    button.addEventListener("click", () => {
      handleDisplayLanguageModeChange(button.dataset.transcriptMode);
    });
  });
  setupTranscriptSearch();

  // pagehide also covers closing the side panel without a tab change.
  window.addEventListener("pagehide", () => {
    void saveCurrentTranscriptViewState();
    void commitPendingNoteDeletion();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      void saveCurrentTranscriptViewState();
      transcriptScrollObserver?.disconnect();
      transcriptScrollObserver = null;
      stopPlaybackTracking();
    } else {
      if (transcriptTabIsActive()) startPlaybackTracking();
      translateVisibleTab(activePanelTab);
    }
  });

  // Follow playback button: re-enables auto-scroll after user scrolled away
  document
    .getElementById("followPlaybackBtn")
    ?.addEventListener("click", () => {
      autoScrollEnabled = true;
      document.getElementById("followPlaybackBtn").style.display = "none";
      // Jump straight back to the line currently being spoken. We scroll
      // directly (not via playbackTrackingTick) because the tick skips
      // entries that are already highlighted, and the current line almost
      // always IS highlighted, which made this button appear to do nothing.
      if (!scrollToActiveEntry()) {
        playbackTrackingTick(); // No highlight yet: let a tick establish one
      }
    });

  // Notes filter buttons
  document.getElementById("notesFilterThis")?.addEventListener("click", () => {
    setNotesFilter(false);
  });
  document.getElementById("notesFilterAll")?.addEventListener("click", () => {
    setNotesFilter(true);
  });
  document.getElementById("notesTopicFilter").addEventListener("change", (event) => {
    selectedNoteTopic = JSON.parse(event.target.value);
    renderNotes();
  });
  document.getElementById("exportNotesBtn").addEventListener("click", exportNotes);
  document.getElementById("noteEditForm").addEventListener("submit", submitNoteEdit);
  const noteEditor = document.getElementById("noteEditor");
  noteEditor.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.isComposing) {
      event.preventDefault();
      if (!document.getElementById("saveNoteEdit").disabled) {
        document.getElementById("noteEditForm").requestSubmit();
      }
    }
  });
  noteEditor.addEventListener("close", () => {
    if (noteEditor.open) return;
    const trigger = noteEditorSession?.trigger;
    noteEditorSession = null;
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
  });
  document.getElementById("cancelNoteEdit").addEventListener("click", () => {
    noteEditor.close();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    const settingsChange = changes[YTD_SETTINGS.STORAGE_KEY];
    if (settingsChange) {
      const settings = YTD_SETTINGS.normalize(settingsChange.newValue);
      void applyPanelConfig({
        hasSupadataKey: Boolean(settings.supadataApiKey),
        hasAiKey: Boolean(settings.aiApiKey),
      });
    }
    if (changes.ytd_notes) {
      notesReadGeneration++;
      savedNotes = changes.ytd_notes.newValue || [];
      if (
        pendingNoteDeletion &&
        !savedNotes.some((note) => note.id === pendingNoteDeletion.noteId)
      ) {
        clearPendingNoteDeletionUi();
      }
      const liveKeys = new Set(savedNotes.map(note => interfaceTranslationCacheKey(
        "notes", getNoteTranslationId(note), note.text || note.rawText || "",
      )));
      for (const cache of [interfaceTranslationCache, interfaceTranslationFailures]) {
        for (const key of cache.keys()) {
          if (key.startsWith(`${currentVideoId}:zh:notes:`) && !liveKeys.has(key)) cache.delete(key);
        }
      }
      const session = noteEditorSession;
      if (session?.note.id) {
        const updated = savedNotes.find(item => item.id === session.note.id);
        if (updated?.topicSource === "auto" || updated?.topicSource === "unclassified") {
          session.note = { ...session.note, topic: updated.topic, topicSource: updated.topicSource };
          noteTopicInput.apply(session.note);
        }
      }
      renderNotes();
    }
  });
}

function setNotesFilter(showAll) {
  allNotesScope = showAll;
  const thisVideoButton = document.getElementById("notesFilterThis");
  const allNotesButton = document.getElementById("notesFilterAll");
  thisVideoButton?.classList.toggle("active", !showAll);
  thisVideoButton?.setAttribute("aria-pressed", String(!showAll));
  allNotesButton?.classList.toggle("active", showAll);
  allNotesButton?.setAttribute("aria-pressed", String(showAll));
  renderNotes();
}

// ============================================================
// DIGEST PIPELINE
// ============================================================

async function startDigest(videoId, videoUrl) {
  const videoChanged = videoId !== currentVideoId;
  if (videoChanged) {
    void saveCurrentTranscriptViewState();
    lastTranscriptScrollTop = null;
    pendingTranscriptViewState = null;
    pendingVideoPreferences = null;
    currentTranscriptMode = "original";
    setTranscriptModeButtons("original");
    resetTranscriptSearch();
    transcriptParagraphCache.clear();
    interfaceTranslationCache.clear();
  }
  hideTranscriptActions();
  closeExplanation();
  // Invalidate old results before looking up metadata or the saved digest.
  const generation = ++digestGeneration;
  const isCurrent = () => generation === digestGeneration;
  translationGeneration += 1;
  interfaceTranslationInFlight = new Set();
  interfaceTranslationFailures.clear();
  transcriptScrollObserver?.disconnect();
  transcriptScrollObserver = null;
  pendingOverview = null;
  errorAction = null;
  currentVideoId = videoId;
  currentVideoUrl = videoUrl;
  currentTranscript = null;
  currentTranscriptText = null;
  currentTranscriptTimestamped = null;
  currentTranscriptLanguage = null;
  currentAnalysis = null;
  currentVideoTitle = "";
  currentChannelName = "";
  currentVideoDescription = "";
  currentVideoDuration = 0;
  document.getElementById("videoInfo").style.display = "none";
  const headerMetaRow = document.getElementById("headerMetaRow");
  if (headerMetaRow?.style) headerMetaRow.style.display = "none";
  if (videoChanged) {
    // These controls capture an excerpt from the previous video. Remove them
    // before any storage read yields to clicks or auxiliary tab navigation.
    for (const id of ["transcriptList", "chapterList", "quotesList", "notesList"]) {
      document.getElementById(id).textContent = "";
    }
  }

  if (!videoId) {
    showState("welcome");
    return;
  }

  showState("loading");
  updateLoading("Fetching transcript", "");
  document.getElementById("transcriptModeNotice").textContent = "";
  if (videoChanged) {
    pendingVideoPreferences = {
      read: Promise.all([loadTranscriptViewState(videoId), loadDisplayLanguageMode(videoId)]),
      restoreMode: true,
    };
    if (activePanelTab === "notes") renderNotes();
  }
  if (pendingVideoPreferences) {
    const preferences = pendingVideoPreferences;
    const [position, mode] = await preferences.read;
    if (!isCurrent()) return;
    pendingVideoPreferences = null;
    pendingTranscriptViewState = position;
    lastTranscriptScrollTop = position?.scrollTop ?? null;
    if (preferences.restoreMode) {
      currentTranscriptMode = mode;
      setTranscriptModeButtons(mode);
    }
  }
  const isBilibili = YTD_SETTINGS.isBilibiliVideoId(videoId);
  void loadNotes();
  if (!isBilibili && panelConfig && (!panelConfig.hasSupadataKey || !panelConfig.hasAiKey)) {
    showConfigError(panelConfig);
    return;
  }
  try {
    const [cached, info] = await Promise.all([
      YTD_DIGEST_CACHE.read(videoId).catch(() => null),
      chrome.runtime.sendMessage({
        action: "getVideoInfo",
        tabId: youtubeTabId,
        videoId,
      }).catch(() => null),
    ]);
    if (!isCurrent()) return;

    currentVideoTitle = info?.title || cached?.videoTitle || "";
    currentChannelName = info?.channelName || cached?.channelName || "";
    currentVideoDescription = info?.description || "";
    currentVideoDuration = info?.duration || 0;
    if (currentVideoTitle || currentChannelName) {
      document.getElementById("videoTitle").textContent = currentVideoTitle;
      document.getElementById("videoChannel").textContent = currentChannelName;
      document.getElementById("videoInfo").style.display = "block";
      const metaRow = document.getElementById("headerMetaRow");
      if (metaRow?.style) metaRow.style.display = "flex";
    }

    if (cached?.transcript) {
      currentAnalysis = cached.analysis || null;
      currentTranscript = cached.transcript;
      currentTranscriptText = cached.transcriptText;
      currentTranscriptTimestamped = cached.transcriptTimestamped || cached.transcriptText;
      currentTranscriptLanguage = cached.transcriptLanguage || null;
      for (const [key, value] of Object.entries(cached.paragraphCache || {})) {
        transcriptParagraphCache.set(key, value);
      }
      for (const [key, value] of Object.entries(cached.interfaceCache || {})) {
        if (key.startsWith(`${videoId}:zh:overview:`)) interfaceTranslationCache.set(key, value);
      }
    } else {
      const result = await chrome.runtime.sendMessage({
        action: "fetchTranscript", videoId, tabId: youtubeTabId,
        videoTitle: currentVideoTitle, channelName: currentChannelName,
      });
      if (!isCurrent()) return;
      if (!result.success) {
        if (result.error === "NO_SUPADATA_KEY") {
          showError(
            uiT("errorApiKeyMissing", {}, "API key missing"),
            uiT("errorSupadataMissing", {}, "Add your Supadata API key in Vistill Settings."),
          );
        } else if (isBilibili) {
          const titles = {
            BILIBILI_NO_SUBTITLES: uiT("errorBilibiliNoSubtitles", {}, "No subtitles for this part"),
            BILIBILI_LOGIN_REQUIRED: uiT("errorBilibiliLoginRequired", {}, "Bilibili sign-in required"),
            BILIBILI_NETWORK: uiT("errorBilibiliNetwork", {}, "Could not reach Bilibili"),
          };
          showError(
            titles[result.error] || uiT("errorBilibiliFallbackTitle", {}, "Could not load Bilibili subtitles"),
            [result.message, uiT("errorBilibiliNotesHint", {}, "You can still use Notes to save a frame or your thoughts.")].filter(Boolean).join(" "),
            { showOpenNotes: true },
          );
        } else {
          showError(uiT("errorNoTranscript", {}, "No transcript found"), result.message || result.error);
        }
        return;
      }
      currentTranscript = result.transcript;
      currentTranscriptText = result.transcriptText;
      currentTranscriptTimestamped = result.transcriptTextTimestamped;
      currentTranscriptLanguage = result.language || null;
    }

    renderTranscript();
    showState("results");
    setupExplainFeature();
    if (transcriptTabIsActive()) {
      startPlaybackTracking();
      restorePendingTranscriptViewState(videoId);
    }
    translateVisibleTab(activePanelTab);

    if (currentAnalysis) {
      renderAnalysisResults(currentAnalysis);
      highlightMomentsOnPage(currentAnalysis.keyMoments);
    } else {
      void triggerAnalysis();
    }
  } catch (error) {
    if (isCurrent()) showError("Could not load this video", error.message);
  }
}

// ============================================================
// RENDERING
// ============================================================

function interfaceTranslationCacheKey(surface, id, text) {
  return `${currentVideoId || "none"}:zh:${surface}:${id}:${text}`;
}

function getInterfaceTranslation(surface, id, text) {
  return interfaceTranslationCache.get(
    interfaceTranslationCacheKey(surface, id, text),
  );
}

function renderLocalizedContent(text, surface, id) {
  const original = String(text || "");
  if (!original) return "";
  const cacheKey = interfaceTranslationCacheKey(surface, id, original);
  const translated = getInterfaceTranslation(surface, id, original);
  if (currentTranscriptMode === "original" || panelConfig?.hasAiKey === false) return escapeHtml(original);

  const translation = translated
    ? escapeHtml(translated)
    : interfaceTranslationFailures.has(cacheKey)
      ? '<span class="translation-error">Translation unavailable.</span>'
      : '<span class="translation-pending">Translating...</span>';
  if (currentTranscriptMode === "bilingual") {
    return `<span class="localized-copy"><span class="localized-original">${escapeHtml(original)}</span><span class="localized-translation">${translation}</span></span>`;
  }
  return `<span class="localized-copy"><span class="localized-translation">${translation}</span></span>`;
}

function getLocalizedPlainText(text, surface, id) {
  const original = String(text || "");
  const translated = getInterfaceTranslation(surface, id, original);
  if (currentTranscriptMode === "zh") return translated || original;
  if (currentTranscriptMode === "bilingual" && translated) {
    return `${original}\n\n${translated}`;
  }
  return original;
}

async function translateInterfaceSegments(surface, segments, rerender) {
  if (!resultTabIsActive(surface) || currentTranscriptMode === "original" ||
      panelConfig?.hasAiKey === false || !segments.length) return;
  const generation = translationGeneration;
  const videoId = currentVideoId;
  const inFlight = interfaceTranslationInFlight;
  const missing = segments
    .filter((segment) => segment.text)
    .map((segment) => ({
      ...segment,
      cacheKey: interfaceTranslationCacheKey(
        surface,
        segment.id,
        segment.text,
      ),
    }))
    .filter(
      (segment) =>
        !interfaceTranslationCache.has(segment.cacheKey) &&
        !interfaceTranslationFailures.has(segment.cacheKey) &&
        !inFlight.has(segment.cacheKey),
    );
  if (!missing.length) return;

  missing.forEach((segment) => inFlight.add(segment.cacheKey));
  setTranslatingSpinner(true);
  try {
    for (
      let start = 0;
      start < missing.length;
      start += TRANSLATION_BATCH_SIZE
    ) {
      if (generation !== translationGeneration || !resultTabIsActive(surface)) break;
      let batch = missing.slice(start, start + TRANSLATION_BATCH_SIZE);
      if (surface === "notes") {
        const visibleKeys = new Set(notesInView().map(note => interfaceTranslationCacheKey(
          surface, getNoteTranslationId(note), note.text || note.rawText || "",
        )));
        batch = batch.filter(segment => visibleKeys.has(segment.cacheKey));
        if (!batch.length) continue;
      }
      let result;
      try {
        result = await sendTranslationMessage({
          action: "translateContent",
          content: {
            segments: batch.map(({ id, text }) => ({ id, text })),
          },
          contentType: "interfaceBatch",
          targetLanguage: "zh",
          videoTitle: surface === "overview" ? currentVideoTitle : "",
        });
      } catch (error) {
        result = { success: false, error: error.message };
      }
      if (
        generation !== translationGeneration ||
        videoId !== currentVideoId ||
        currentTranscriptMode === "original"
      ) {
        return;
      }
      const aligned = alignTranslatedSegmentBatch(
        batch,
        result?.success ? result.translatedContent?.segments : [],
      );
      aligned.forEach((item, index) => {
        if (surface === "notes" && !savedNotes.some(note =>
          getNoteTranslationId(note) === batch[index].id && (note.text || note.rawText) === batch[index].text)) return;
        if (item.text) {
          interfaceTranslationCache.set(batch[index].cacheKey, item.text);
        } else {
          interfaceTranslationFailures.add(batch[index].cacheKey);
        }
      });
      // Match the Transcript UX: reveal and persist every small batch as soon
      // as it returns instead of waiting for the full Overview or Notes list.
      if (resultTabIsActive(surface)) rerender();
      if (surface === "overview") await updateCache();
    }
  } catch (error) {
    if (generation === translationGeneration) missing.forEach((segment) =>
      interfaceTranslationFailures.add(segment.cacheKey),
    );
  } finally {
    missing.forEach((segment) => inFlight.delete(segment.cacheKey));
    setTranslatingSpinner(false);
  }
}

function getOverviewTranslationSegments() {
  if (!currentAnalysis) return [];
  const segments = [];
  (currentAnalysis.chapters || []).forEach((chapter, index) => {
    if (chapter.title) {
      segments.push({ id: `chapter-${index}-title`, text: chapter.title });
    }
    if (chapter.summary) {
      segments.push({ id: `chapter-${index}-summary`, text: chapter.summary });
    }
  });
  [...(currentAnalysis.keyQuotes || [])]
    .sort((a, b) => (a.timestampSeconds || 0) - (b.timestampSeconds || 0))
    .forEach((quote, index) => {
      if (quote.quote) segments.push({ id: `quote-${index}`, text: quote.quote });
    });
  return segments;
}

function translateOverviewContent() {
  return translateInterfaceSegments(
    "overview",
    getOverviewTranslationSegments(),
    () => {
      const contentArea = document.getElementById("contentArea");
      const scrollTop = contentArea?.scrollTop || 0;
      renderAnalysisResults(currentAnalysis);
      if (contentArea) contentArea.scrollTop = scrollTop;
    },
  );
}

function getNoteTranslationId(note) {
  const stablePart = String(note.id || note.createdAt || `${note.videoId}-${note.timestampSeconds}`)
    .replace(/[^A-Za-z0-9_-]/g, "-")
    .slice(0, 96);
  return `note-${stablePart}`;
}

function translateNotesContent() {
  // Only selected video excerpts are eligible. Personal annotations, labels and images stay local.
  const segments = notesInView().map(note => ({
    id: getNoteTranslationId(note),
    text: note.text || note.rawText || "",
  }));
  return translateInterfaceSegments("notes", segments, () => {
    // Keep open screenshot previews, keyboard focus and note controls in place.
    const visible = new Map(notesInView().map(note => [getNoteTranslationId(note), note]));
    for (const block of document.querySelectorAll("#notesList .note-text")) {
      const id = block.closest(".note-item")?.dataset.translationId;
      const note = visible.get(id);
      if (note) block.innerHTML = renderLocalizedContent(note.text || note.rawText, "notes", id);
    }
  });
}

/**
 * Renders the analysis results into the Overview tab.
 * Shows chapters and key quotes only.
 */
function renderAnalysisResults(analysis) {
  // Chapters
  const chapterList = document.getElementById("chapterList");
  chapterList.innerHTML = "";
  (analysis.chapters || []).forEach((chapter, index) => {
    const li = document.createElement("li");
    li.className = "chapter-item";
    li.tabIndex = 0;
    li.dataset.seconds = chapter.timestampSeconds;
    li.innerHTML = `
      <span class="chapter-timestamp">${escapeHtml(chapter.timestamp)}</span>
      <div class="chapter-content">
        <span class="chapter-title">${renderLocalizedContent(chapter.title, "overview", `chapter-${index}-title`)}</span>
        <span class="chapter-summary">${renderLocalizedContent(chapter.summary || "", "overview", `chapter-${index}-summary`)}</span>
      </div>
    `;
    const jumpToChapter = () => {
      debugLog(
        "[Vistill Panel] Chapter clicked:",
        chapter.timestamp,
        chapter.timestampSeconds,
      );
      seekTo(chapter.timestampSeconds);
    };
    li.addEventListener("click", jumpToChapter);
    li.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        jumpToChapter();
      }
    });
    chapterList.appendChild(li);
  });

  // Quotes - sort by timestamp (chronological order)
  const quotesList = document.getElementById("quotesList");
  quotesList.innerHTML = "";
  const sortedQuotes = [...(analysis.keyQuotes || [])].sort(
    (a, b) => (a.timestampSeconds || 0) - (b.timestampSeconds || 0),
  );
  sortedQuotes.forEach((quote, index) => {
    const div = document.createElement("div");
    div.className = "quote-item";
    div.tabIndex = 0;
    div.dataset.seconds = quote.timestampSeconds;
    const noteLabel = escapeHtml(uiT("noteShort", {}, "Note"));
    const copyLabel = escapeHtml(uiT("copy", {}, "Copy"));
    const noteTitle = escapeHtml(uiT("quoteSaveTitle", {}, "Save this quote as a note"));
    const copyTitle = escapeHtml(uiT("quoteCopyTitle", {}, "Copy this quote"));
    div.innerHTML = `
      <div class="quote-text">${renderLocalizedContent(quote.quote, "overview", `quote-${index}`)}</div>
      <div class="quote-meta">
        <span class="quote-timestamp">${escapeHtml(quote.timestamp)}</span>
        <div class="quote-actions">
          <button class="quote-save-note-btn" type="button" title="${noteTitle}">${noteLabel}</button>
          <button class="quote-copy-btn" type="button" title="${copyTitle}">${copyLabel}</button>
        </div>
      </div>
    `;
    const jumpToQuote = () => {
      debugLog(
        "[Vistill Panel] Quote clicked:",
        quote.timestamp,
        quote.timestampSeconds,
      );
      seekTo(quote.timestampSeconds);
    };
    div.addEventListener("click", jumpToQuote);
    div.addEventListener("keydown", (event) => {
      if (event.target?.closest?.("button")) return;
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        jumpToQuote();
      }
    });

    const quoteCopyBtn = div.querySelector(".quote-copy-btn");
    quoteCopyBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      try {
        await navigator.clipboard.writeText(
          getLocalizedPlainText(quote.quote, "overview", `quote-${index}`),
        );
        quoteCopyBtn.textContent = uiT("copied", {}, "Copied");
        setTimeout(() => {
          quoteCopyBtn.textContent = uiT("copy", {}, "Copy");
        }, 1500);
      } catch (err) {
        console.error("Copy failed:", err);
      }
    });

    const quoteSaveNoteBtn = div.querySelector(".quote-save-note-btn");
    quoteSaveNoteBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      await openExcerptNote({ text: quote.quote, seconds: quote.timestampSeconds, trigger: quoteSaveNoteBtn });
    });

    quotesList.appendChild(div);
  });

  if (
    currentTranscriptMode !== "original" &&
    resultTabIsActive("overview")
  ) {
    void translateOverviewContent();
  }
}

/**
 * Legacy function for backwards compatibility with cached data.
 * Renders both transcript and analysis.
 */
function renderResults(analysis) {
  renderAnalysisResults(analysis);

  renderTranscript();

  document.getElementById("tabsNav").style.display = "flex";

  // Setup explain feature for text selection
  setupExplainFeature();
}

/**
 * Returns true while the user has a range of text selected.
 * Transcript row clicks must not seek in that state: the click emitted after
 * selection mouseup belongs to the selection/explain interaction, not playback.
 */
function hasNonCollapsedTextSelection() {
  const selection = window.getSelection();
  return Boolean(
    selection && selection.rangeCount > 0 && !selection.isCollapsed,
  );
}

/**
 * Preserves normal row-click seeking while keeping text selection inert.
 */
function seekFromTranscriptEntryClick(event, seconds) {
  if (hasNonCollapsedTextSelection()) {
    event.preventDefault();
    event.stopPropagation();
    return;
  }

  if (event.pointerType === "touch" && !event.target.closest(".transcript-time")) {
    transcriptActions?.showPassage(event.currentTarget);
    return;
  }
  seekTo(seconds);
}

const captionSelector =
  ".transcript-text, .transcript-original, .transcript-translation:not(.translation-pending):not(.translation-error)";

// Clip the selection against caption elements. Row controls, timestamps and
// translation errors can lie between the endpoints of a multi-row selection.
function transcriptRowText(row, selectionRange) {
  const lines = [];
  for (const caption of row.querySelectorAll(captionSelector)) {
    if (selectionRange && !selectionRange.intersectsNode(caption)) continue;
    const part = document.createRange();
    part.selectNodeContents(caption);
    if (selectionRange) {
      if (part.compareBoundaryPoints(Range.START_TO_START, selectionRange) < 0)
        part.setStart(selectionRange.startContainer, selectionRange.startOffset);
      if (part.compareBoundaryPoints(Range.END_TO_END, selectionRange) > 0)
        part.setEnd(selectionRange.endContainer, selectionRange.endOffset);
    }
    const content = part.cloneContents();
    for (const br of content.querySelectorAll("br")) br.replaceWith("\n");
    const text = content.textContent.trim();
    if (text) lines.push(text);
  }
  return lines.join("\n");
}

function transcriptTimeButton(timestamp) {
  return `<button class="transcript-time" type="button" aria-label="Play from ${timestamp}" title="Play from ${timestamp}">${timestamp}</button>`;
}

function passageExcerpt(row) {
  const text = transcriptRowText(row);
  if (!text) return null;
  return { text, seconds: Number(row.dataset.seconds), trigger: row.querySelector(".transcript-time") };
}

function renderTranscript() {
  if (!currentTranscript) return;

  const transcriptList = document.getElementById("transcriptList");
  hideTranscriptActions();
  transcriptList.innerHTML = "";

  const existingBadge = document.getElementById("transcriptSourceBadge");
  if (existingBadge) existingBadge.remove();

  // Group entries using smart sentence-boundary + time-guardrail logic
  const grouped = groupTranscriptEntries(currentTranscript);

  grouped.forEach((group) => {
    const div = document.createElement("div");
    div.className = "transcript-entry";
    div.dataset.seconds = group.start;

    const minutes = Math.floor(group.start / 60);
    const seconds = Math.floor(group.start % 60);
    const timestamp = `${minutes}:${String(seconds).padStart(2, "0")}`;

    div.innerHTML = `
      ${transcriptTimeButton(timestamp)}
      <span class="transcript-text">${renderSubtitleInlineMarkup(group.text)}</span>
    `;
    div.addEventListener("click", (event) =>
      seekFromTranscriptEntryClick(event, group.start),
    );
    transcriptList.appendChild(div);
  });

  // Reapply an active query after a language mode rerenders the transcript.
  refreshTranscriptSearch({ preserveIndex: false, scroll: false });

  // Start tracking video playback for auto-scroll
  startPlaybackTracking();
}

// ============================================================
// TRANSCRIPT SEARCH
// ============================================================

/**
 * Finds separate, case-insensitive literal matches. A literal search is
 * important here because punctuation such as "." must be treated as transcript
 * text, not as a regular expression command.
 */
function findLiteralTranscriptMatches(text, query) {
  const source = String(text || "");
  const needle = String(query || "").trim();
  if (!needle) return [];

  const escapedNeedle = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const matcher = new RegExp(escapedNeedle, "giu");
  const matches = [];
  for (const match of source.matchAll(matcher)) {
    matches.push({ start: match.index, end: match.index + match[0].length });
  }

  return matches;
}

/**
 * Removes old marks before a new search. Restoring plain text first prevents
 * nested marks when the user types one more letter into the search field.
 */
function clearTranscriptSearchHighlights() {
  document
    .querySelectorAll("#transcriptList mark.transcript-search-highlight")
    .forEach((mark) => {
      const parent = mark.parentNode;
      mark.replaceWith(document.createTextNode(mark.textContent || ""));
      parent?.normalize();
    });

  document
    .querySelectorAll("#transcriptList .transcript-entry.search-current")
    .forEach((row) => row.classList.remove("search-current"));
}

/**
 * Replaces matching parts of one text node with mark elements. We collect all
 * text nodes before changing the DOM, so each replacement is safe and stable.
 */
function markTranscriptTextNode(textNode, query) {
  const ranges = findLiteralTranscriptMatches(textNode.nodeValue, query);
  if (!ranges.length) return [];

  const fragment = document.createDocumentFragment();
  const marks = [];
  let cursor = 0;

  ranges.forEach(({ start, end }) => {
    if (start > cursor) {
      fragment.appendChild(
        document.createTextNode(textNode.nodeValue.slice(cursor, start)),
      );
    }

    const mark = document.createElement("mark");
    mark.className = "transcript-search-highlight";
    mark.textContent = textNode.nodeValue.slice(start, end);
    fragment.appendChild(mark);
    marks.push(mark);
    cursor = end;
  });

  if (cursor < textNode.nodeValue.length) {
    fragment.appendChild(
      document.createTextNode(textNode.nodeValue.slice(cursor)),
    );
  }

  textNode.parentNode.replaceChild(fragment, textNode);
  return marks;
}

/**
 * Updates the result count and navigation buttons from the current search
 * state. The live output gives the same information to screen reader users.
 */
function updateTranscriptSearchControls(query) {
  const count = document.getElementById("transcriptSearchCount");
  const previous = document.getElementById("transcriptSearchPrevBtn");
  const next = document.getElementById("transcriptSearchNextBtn");
  const hasMatches = transcriptSearchMatches.length > 0;

  if (count) {
    count.textContent = !query
      ? ""
      : hasMatches
        ? `${transcriptSearchIndex + 1} of ${transcriptSearchMatches.length}`
        : "No matches";
  }
  if (previous) previous.disabled = !hasMatches;
  if (next) next.disabled = !hasMatches;
}

/**
 * Shows which match is current. Search navigation pauses automatic transcript
 * following, so playback cannot pull the user away from the result they found.
 */
function revealCurrentTranscriptSearchMatch({ scroll = true } = {}) {
  transcriptSearchMatches.forEach((mark) => mark.classList.remove("current"));
  document
    .querySelectorAll("#transcriptList .transcript-entry.search-current")
    .forEach((row) => row.classList.remove("search-current"));

  const mark = transcriptSearchMatches[transcriptSearchIndex];
  if (!mark) return;

  mark.classList.add("current");
  mark.closest(".transcript-entry")?.classList.add("search-current");

  if (!scroll) return;
  if (autoScrollInterval) {
    autoScrollEnabled = false;
    document.getElementById("followPlaybackBtn").style.display = "block";
  }
  mark.scrollIntoView({ behavior: "smooth", block: "center" });
}

/**
 * Searches the transcript that is visible now. This means Original searches
 * source subtitles, Chinese searches translated text, and Bilingual searches
 * both columns. Translated rows call this again as their text arrives.
 */
function refreshTranscriptSearch({ preserveIndex = false, scroll = true } = {}) {
  const input = document.getElementById("transcriptSearchInput");
  const clearButton = document.getElementById("transcriptSearchClearBtn");
  const query = String(input?.value || "").trim();
  const previousIndex = transcriptSearchIndex;

  clearTranscriptSearchHighlights();
  transcriptSearchMatches = [];
  transcriptSearchIndex = -1;
  if (clearButton) clearButton.hidden = !input?.value;

  if (!query) {
    updateTranscriptSearchControls(query);
    return;
  }

  document
    .querySelectorAll("#transcriptList .transcript-entry")
    .forEach((row) => {
      const content = row.querySelector(".transcript-text, .transcript-copy");
      if (!content) return;

      const textNodes = [];
      const walker = document.createTreeWalker(
        content,
        NodeFilter.SHOW_TEXT,
        {
          acceptNode(node) {
            const parent = node.parentElement;
            if (!node.nodeValue || parent?.closest("button")) {
              return NodeFilter.FILTER_REJECT;
            }
            return NodeFilter.FILTER_ACCEPT;
          },
        },
      );
      while (walker.nextNode()) textNodes.push(walker.currentNode);
      textNodes.forEach((node) => {
        transcriptSearchMatches.push(...markTranscriptTextNode(node, query));
      });
    });

  if (transcriptSearchMatches.length) {
    transcriptSearchIndex = preserveIndex
      ? Math.min(Math.max(previousIndex, 0), transcriptSearchMatches.length - 1)
      : 0;
    revealCurrentTranscriptSearchMatch({ scroll });
  }
  updateTranscriptSearchControls(query);
}

/**
 * Moves through results in a loop, like the browser's built-in Find control.
 */
function moveTranscriptSearch(direction) {
  if (!transcriptSearchMatches.length) return;
  transcriptSearchIndex =
    (transcriptSearchIndex + direction + transcriptSearchMatches.length) %
    transcriptSearchMatches.length;
  revealCurrentTranscriptSearchMatch();
  updateTranscriptSearchControls(
    document.getElementById("transcriptSearchInput")?.value.trim(),
  );
}

/**
 * Clears search when the user opens a different video. A query for the old
 * video is unlikely to help and can make the next transcript look empty.
 */
function resetTranscriptSearch({ focus = false } = {}) {
  const input = document.getElementById("transcriptSearchInput");
  if (input) input.value = "";
  refreshTranscriptSearch({ scroll: false });
  if (focus) input?.focus();
}

/**
 * Wires mouse and keyboard controls once when the side panel starts.
 */
function setupTranscriptSearch() {
  const input = document.getElementById("transcriptSearchInput");
  const clearButton = document.getElementById("transcriptSearchClearBtn");
  const previous = document.getElementById("transcriptSearchPrevBtn");
  const next = document.getElementById("transcriptSearchNextBtn");
  if (!input) return;

  input.addEventListener("input", () => refreshTranscriptSearch());
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      moveTranscriptSearch(event.shiftKey ? -1 : 1);
    } else if (event.key === "Escape" && input.value) {
      event.preventDefault();
      resetTranscriptSearch({ focus: true });
    }
  });

  clearButton?.addEventListener("click", () => {
    resetTranscriptSearch({ focus: true });
  });
  previous?.addEventListener("click", () => moveTranscriptSearch(-1));
  next?.addEventListener("click", () => moveTranscriptSearch(1));
}

function getDisplayedTranscriptText() {
  if (currentTranscriptMode === "original") return currentTranscriptText || "";
  return getActiveTranscriptSegments()
    .map((segment) => {
      const translated = transcriptParagraphCache.get(
        transcriptTranslationCacheKey(segment),
      );
      if (currentTranscriptMode === "zh") return translated || segment.text;
      return translated ? `${segment.text}\n${translated}` : segment.text;
    })
    .join("\n\n");
}

function copyTranscript() {
  copyToClipboardWithFeedback(getDisplayedTranscriptText(), "copyTranscriptBtn");
}

function exportTranscript() {
  const transcriptContent = getDisplayedTranscriptText();
  const videoUrl = YTD_SETTINGS.canonicalVideoUrl(currentVideoId);
  const divider = "-".repeat(60);

  let exportText = "";
  exportText += `TRANSCRIPT\n`;
  exportText += `${"=".repeat(60)}\n\n`;
  exportText += `Title: ${currentVideoTitle || "Unknown"}\n`;
  exportText += `${uiT("creatorLabel", {}, "Creator")}: ${currentChannelName || "Unknown"}\n`;
  exportText += `URL: ${videoUrl}\n`;
  exportText += `\n${divider}\n\n`;

  if (currentVideoDescription) {
    exportText += `DESCRIPTION:\n${currentVideoDescription}\n`;
    exportText += `\n${divider}\n\n`;
  }

  exportText += `TRANSCRIPT:\n\n${transcriptContent}\n`;
  exportText += `\n${divider}\n`;
  exportText += `${uiT("exportedBy", {}, "Exported by Vistill")}\n`;

  const filename = `${sanitizeFilename(currentVideoTitle)}-transcript.txt`;
  downloadTextFile(exportText, filename);
}

// ============================================================
// UI STATE MANAGEMENT
// ============================================================

function showState(state) {
  digestState = state;
  // Saved notes remain available while this video's captions load or fail.
  const visibleState = activePanelTab === "notes" && currentVideoId ? "results" : state;
  document.getElementById("welcomeState").style.display =
    visibleState === "welcome" ? "flex" : "none";
  document.getElementById("loadingState").style.display =
    visibleState === "loading" ? "block" : "none";
  document.getElementById("errorState").style.display =
    visibleState === "error" ? "block" : "none";
  document.getElementById("resultsState").style.display =
    visibleState === "results" ? "block" : "none";
  document.getElementById("tabsNav").style.display = currentVideoId ? "flex" : "none";
  document.getElementById("transcriptModeControl").style.display =
    visibleState === "results" ? "inline-flex" : "none";
  const metaRow = document.getElementById("headerMetaRow");
  if (metaRow?.style) {
    metaRow.style.display =
      visibleState === "results" || currentVideoTitle || currentChannelName ? "flex" : "none";
  }
  const errorNotesBtn = document.getElementById("errorNotesBtn");
  if (errorNotesBtn && visibleState !== "error") {
    errorNotesBtn.hidden = true;
  }

  if (!transcriptTabIsActive()) {
    stopPlaybackTracking();
  }
}

function updateLoading(title, subtitle) {
  document.getElementById("loadingText").textContent = title;
  document.getElementById("loadingSubtext").textContent = subtitle;
}

function showError(title, message, { showOpenNotes = false } = {}) {
  errorAction = null;
  showState("error");
  document.getElementById("errorTitle").textContent = title;
  document.getElementById("errorMessage").textContent = message;
  document.getElementById("errorBtn").textContent = uiT("tryAgain", {}, "Try Again");
  const errorNotesBtn = document.getElementById("errorNotesBtn");
  if (errorNotesBtn) {
    errorNotesBtn.hidden = !showOpenNotes;
    errorNotesBtn.textContent = uiT("openNotes", {}, "Open Notes");
  }
}

function showConfigError(configStatus) {
  const missingKeys = [];
  if (!configStatus.hasSupadataKey) missingKeys.push("Supadata");
  if (!configStatus.hasAiKey) missingKeys.push("AI provider");

  showState("error");
  document.getElementById("errorTitle").textContent = uiT("errorApiKeysMissing", {}, "API Keys Missing");
  document.getElementById("errorMessage").textContent = uiT(
    "errorKeysMissingBody",
    { keys: missingKeys.join(" and "), plural: missingKeys.length !== 1 },
    `Add your ${missingKeys.join(" and ")} API key${missingKeys.length === 1 ? "" : "s"} in Vistill Settings.`,
  );
  document.getElementById("errorBtn").textContent = uiT("openSettings", {}, "Open Settings");
  const errorNotesBtn = document.getElementById("errorNotesBtn");
  if (errorNotesBtn) errorNotesBtn.hidden = true;
  errorAction = () => chrome.runtime.sendMessage({ action: "openOptions" });
}

// ============================================================
// TAB SWITCHING
// ============================================================

function switchTab(tabName) {
  if (tabName === activePanelTab) return;
  if (transcriptTabIsActive()) {
    captureCurrentTranscriptScrollTop();
    window.getSelection()?.removeAllRanges();
    pendingTranscriptViewState = { videoId: currentVideoId, scrollTop: lastTranscriptScrollTop };
  }
  transcriptScrollObserver?.disconnect();
  transcriptScrollObserver = null;
  hideTranscriptActions();
  if (tabName !== "transcript") closeExplanation();
  activePanelTab = tabName;
  document.querySelectorAll(".tab").forEach((tab) => {
    const isActive = tab.dataset.tab === tabName;
    tab.classList.toggle("active", isActive);
    tab.setAttribute?.("aria-selected", String(isActive));
  });

  document.querySelectorAll(".tab-panel").forEach((panel) => {
    panel.classList.toggle("active", panel.dataset.panel === tabName);
  });

  showState(digestState);
  if (tabName === "transcript" && digestState === "results") {
    startPlaybackTracking();
    restorePendingTranscriptViewState(currentVideoId);
  } else {
    document.getElementById("contentArea").scrollTop = 0;
  }
  if (tabName === "overview" && !currentAnalysis && digestState === "results") void triggerAnalysis();
  translateVisibleTab(tabName);
}

function translateVisibleTab(tabName) {
  if (currentTranscriptMode === "original" || !resultTabIsActive(tabName)) return;
  if (tabName === "overview" && currentAnalysis) void translateOverviewContent();
  if (tabName === "notes") void translateNotesContent();
  if (tabName === "transcript") void translateTranscript();
}

async function triggerAnalysis() {
  const videoId = currentVideoId;
  const generation = digestGeneration;
  if (!currentTranscriptTimestamped || pendingOverview === generation || currentAnalysis) return;
  const chapterList = document.getElementById("chapterList");
  const quotesList = document.getElementById("quotesList");
  if (panelConfig && !panelConfig.hasAiKey) {
    const item = document.createElement("li");
    item.className = "status-card";
    item.textContent = uiT(
      "overviewNeedKey",
      {},
      "Add your DeepSeek API key in Vistill Settings to generate chapters and key quotes.",
    );
    const openSettings = document.createElement("button");
    openSettings.type = "button";
    openSettings.className = "enhance-btn";
    openSettings.textContent = uiT("openSettings", {}, "Open Settings");
    openSettings.addEventListener("click", () => {
      chrome.runtime.sendMessage({ action: "openOptions" });
    });
    item.appendChild(openSettings);
    chapterList.replaceChildren(item);
    quotesList.replaceChildren();
    return;
  }
  pendingOverview = generation;

  if (chapterList) {
    chapterList.innerHTML =
      `<li class="status-card status-card-muted">${escapeHtml(uiT("loadingChapters", {}, "Loading chapters..."))}</li>`;
  }
  if (quotesList) {
    quotesList.innerHTML =
      `<div class="status-card status-card-muted">${escapeHtml(uiT("loadingQuotes", {}, "Loading quotes..."))}</div>`;
  }

  try {
    const analysisResult = await chrome.runtime.sendMessage({
      action: "analyzeTranscript",
      videoId,
      transcriptText: currentTranscriptTimestamped,
      videoTitle: currentVideoTitle,
      channelName: currentChannelName,
      videoDescription: currentVideoDescription,
      videoDuration: currentVideoDuration,
    });

    if (generation !== digestGeneration) return;
    if (!analysisResult?.success) {
      throw new Error(
        analysisResult?.message || analysisResult?.error || "Analysis failed.",
      );
    }

    currentAnalysis = analysisResult.analysis;
    renderAnalysisResults(currentAnalysis);
    highlightMomentsOnPage(currentAnalysis.keyMoments);
  } catch (error) {
    if (generation !== digestGeneration) return;
    quotesList.replaceChildren();
    const item = document.createElement("li");
    item.className = "status-card";
    item.textContent = error.message;
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "enhance-btn";
    retry.textContent = uiT("retryOverview", {}, "Retry overview");
    retry.addEventListener("click", () => void triggerAnalysis());
    item.appendChild(retry);
    chapterList.replaceChildren(item);
  } finally {
    if (pendingOverview === generation) pendingOverview = null;
  }
}

// ============================================================
// TIMESTAMP / SEEK
// ============================================================

async function seekTo(seconds) {
  if (seconds == null || youtubeTabId == null) return;
  try {
    await chrome.tabs.sendMessage(youtubeTabId, {
      action: "seekTo", seconds: Number(seconds), videoId: currentVideoId,
    });
  } catch (error) {
    debugLog("Cannot seek in this video tab:", error.message);
  }
}

/**
 * Plays a saved note at its timestamp.
 * - If the note belongs to the video currently open, we seek the player in place.
 * - If it belongs to a DIFFERENT video (e.g. viewing "All Notes"), seeking the
 *   current player would jump to the wrong content, so we open that video in a
 *   new tab at the right timestamp instead.
 */
function playNote(note) {
  if (note.videoId && note.videoId === currentVideoId) {
    seekTo(note.timestampSeconds);
  } else {
    chrome.tabs.create({ url: note.timestampedUrl });
  }
}

async function highlightMomentsOnPage(moments) {
  if (!moments || !moments.length) return;

  try {
    await chrome.tabs.sendMessage(youtubeTabId, {
      action: "highlightMoments",
      videoId: currentVideoId,
      moments,
      videoDuration: currentVideoDuration,
    });
  } catch (error) {
    console.error("Highlight error:", error);
  }
}

// ============================================================
// UTILITY
// ============================================================

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text || "";
  return div.innerHTML;
}

/**
 * Renders the small subset of inline formatting commonly present in subtitle
 * tracks and model translations. Everything is escaped first; only exact,
 * attribute-free allowlisted tags are restored as markup afterwards.
 */
function renderSubtitleInlineMarkup(text) {
  return escapeHtml(text).replace(
    /&lt;(\/?)(i|em|b|strong|u)&gt;|&lt;br(?:\s*\/)?&gt;/gi,
    (_match, closing, tagName) =>
      tagName ? `<${closing}${tagName.toLowerCase()}>` : "<br>",
  );
}

async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (error) {
    console.error("Copy failed:", error);
    return false;
  }
}

async function copyToClipboardWithFeedback(text, buttonId) {
  const btn = document.getElementById(buttonId);
  const original = btn.textContent;

  const success = await copyToClipboard(text);
  if (success) {
    btn.textContent = "Copied";
    setTimeout(() => {
      btn.textContent = original;
    }, 2000);
  }
}

function downloadTextFile(text, filename, type = "text/plain;charset=utf-8") {
  downloadBlob(new Blob([text], { type }), filename);
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function sanitizeFilename(str) {
  return (str || "untitled")
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s+/g, "-")
    .substring(0, 50)
    .toLowerCase();
}

// ============================================================
// TRANSCRIPT SELECTION ACTIONS
// ============================================================

function selectedTranscriptExcerpt(list, range) {
  if (range.collapsed || !list.contains(range.startContainer) || !list.contains(range.endContainer)) {
    return null;
  }

  const rowFor = (node) => {
    const element = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    return element?.closest(".transcript-entry");
  };
  const first = rowFor(range.startContainer) || list.firstElementChild;
  const last = rowFor(range.endContainer) || list.lastElementChild;
  const paragraphs = [];
  let firstCaptionRow;
  for (let row = first; row; row = row.nextElementSibling) {
    if (range.intersectsNode(row)) {
      const text = transcriptRowText(row, range);
      if (text) {
        if (!firstCaptionRow) firstCaptionRow = row;
        paragraphs.push(text);
      }
    }
    if (row === last) break;
  }
  if (!firstCaptionRow) return null;
  return {
    text: paragraphs.join("\n"),
    seconds: Number(firstCaptionRow.dataset.seconds),
    // The floating selection action disappears when the editor opens. Return
    // keyboard focus to the persistent control for the same passage.
    trigger: firstCaptionRow.querySelector(".transcript-time"),
  };
}

let transcriptActions = null;

function hideTranscriptActions() {
  transcriptActions?.dismiss();
}

function setupExplainFeature() {
  const list = document.getElementById("transcriptList");
  if (!list || transcriptActions) return;
  const viewport = document.getElementById("contentArea");
  const tooltip = document.createElement("div");
  tooltip.id = "explainTooltip";
  tooltip.className = "explain-tooltip";
  tooltip.setAttribute("role", "group");
  tooltip.setAttribute("aria-label", "Transcript actions");
  tooltip.innerHTML = `<button type="button" class="selection-note-btn"><span class="passage-bookmark" aria-hidden="true"></span>Add note</button>
    <button type="button" class="explain-btn">Explain</button>`;
  const addNote = tooltip.querySelector(".selection-note-btn");
  const explain = tooltip.querySelector(".explain-btn");
  tooltip.hidden = true;
  document.body.appendChild(tooltip);

  let excerpt = null;
  let activeRow = null;
  let hoverRow = null;
  let hoverTimer = null;
  let dragging = false;

  function clearTimer() {
    clearTimeout(hoverTimer);
    hoverTimer = null;
  }

  function dismiss() {
    clearTimer();
    activeRow?.classList.remove("has-passage-actions");
    activeRow = null;
    hoverRow = null;
    excerpt = null;
    tooltip.hidden = true;
  }

  function available() {
    return activePanelTab === "transcript" && digestState === "results" &&
      !document.querySelector("dialog[open], #explainModal");
  }

  function positionToolbar() {
    const frame = viewport.getBoundingClientRect();
    const bounds = tooltip.getBoundingClientRect();
    const gap = 5;
    let left, top;
    if (activeRow) {
      const row = activeRow.getBoundingClientRect();
      if (row.bottom <= frame.top || row.top >= frame.bottom) return dismiss();
      // Center on the whitespace between passages, keeping words and times clear.
      const half = bounds.height / 2;
      const edge = row.top >= frame.top + half ? row.top : row.bottom;
      top = edge - half;
      left = row.right - bounds.width - 5;
    } else {
      const selection = window.getSelection();
      if (!selection.rangeCount || selection.isCollapsed) return dismiss();
      const range = selection.getRangeAt(0);
      const edge = range.cloneRange();
      edge.collapse(selection.focusNode === range.startContainer && selection.focusOffset === range.startOffset);
      const rect = edge.getBoundingClientRect();
      const anchor = rect.height ? rect : range.getBoundingClientRect();
      if (!anchor.height || anchor.bottom <= frame.top || anchor.top >= frame.bottom) return dismiss();
      left = anchor.left - bounds.width / 2;
      top = anchor.bottom + gap + bounds.height <= frame.bottom
        ? anchor.bottom + gap : anchor.top - bounds.height - gap;
    }
    tooltip.style.left = Math.max(gap, Math.min(window.innerWidth - bounds.width - gap, left)) + "px";
    tooltip.style.top = Math.max(frame.top + gap, Math.min(frame.bottom - bounds.height - gap, top)) + "px";
  }

  function showPassage(row) {
    if (!available() || !list.contains(row) || hasNonCollapsedTextSelection()) return;
    dismiss();
    hoverRow = row;
    excerpt = passageExcerpt(row);
    if (!excerpt) return; // A pending translation may make this passage available later.
    activeRow = row;
    row.classList.add("has-passage-actions");
    tooltip.dataset.mode = "passage";
    addNote.title = "Add this passage to notes";
    explain.hidden = true;
    tooltip.hidden = false;
    positionToolbar();
  }

  function captureSelection() {
    const selection = window.getSelection();
    if (!selection.rangeCount || selection.isCollapsed) {
      if (!tooltip.hidden && !activeRow) dismiss();
      return;
    }
    if (!available()) return dismiss();
    const selected = selectedTranscriptExcerpt(list, selection.getRangeAt(0));
    dismiss();
    if (!selected) return;
    excerpt = selected;
    tooltip.dataset.mode = "selection";
    addNote.title = "Add the selected text to notes";
    explain.hidden = false;
    tooltip.hidden = false;
    positionToolbar();
  }

  transcriptActions = {
    dismiss, showPassage,
    isReading: () => Boolean(hoverTimer || !tooltip.hidden),
    refreshTranslation(row) {
      if (dragging || hoverTimer) return;
      if (row === hoverRow) showPassage(row);
      else if (!tooltip.hidden) {
        if (activeRow) positionToolbar();
        else captureSelection();
      }
    },
  };

  list.addEventListener("pointermove", (event) => {
    if (event.pointerType === "touch" || dragging || event.buttons || hasNonCollapsedTextSelection()) return;
    const row = event.target.closest(".transcript-entry");
    if (!row || row === hoverRow) return;
    clearTimer();
    hoverRow = row;
    hoverTimer = setTimeout(() => showPassage(row), 350);
  });

  function leavePassage(event) {
    if (event.pointerType === "touch" || (!tooltip.hidden && !activeRow)) return;
    if (tooltip.contains(event.relatedTarget) || activeRow?.contains(event.relatedTarget)) {
      clearTimer();
      hoverRow = activeRow;
      return;
    }
    clearTimer();
    hoverRow = null;
    // Allow the pointer to cross the narrow gap between the row and the floating control.
    hoverTimer = setTimeout(dismiss, 180);
  }
  list.addEventListener("pointerleave", leavePassage);
  tooltip.addEventListener("pointerleave", leavePassage);
  tooltip.addEventListener("pointerenter", () => {
    clearTimer();
    hoverRow = activeRow;
  });

  list.addEventListener("focusin", (event) => {
    if (!dragging && event.target.matches(".transcript-time")) {
      showPassage(event.target.closest(".transcript-entry"));
    }
  });
  document.addEventListener("focusin", (event) => {
    if (!list.contains(event.target) && !tooltip.contains(event.target)) dismiss();
  });

  tooltip.addEventListener("mousedown", (event) => {
    event.preventDefault();
    event.stopPropagation();
  });
  tooltip.addEventListener("mouseup", (event) => {
    event.stopPropagation();
  });
  document.addEventListener("pointerdown", (event) => {
    dragging = list.contains(event.target);
    if (!tooltip.contains(event.target)) dismiss();
  });
  const finishDrag = () => { dragging = false; };
  document.addEventListener("pointerup", finishDrag);
  document.addEventListener("pointercancel", finishDrag);
  document.addEventListener("mouseup", captureSelection);
  document.addEventListener("selectionchange", () => {
    if (!dragging && !tooltip.contains(document.activeElement)) captureSelection();
  });

  document.addEventListener("keydown", (event) => {
    if (tooltip.hidden) return;
    const focused = document.activeElement;
    const origin = excerpt?.trigger;
    if (event.key === "Escape") {
      if (tooltip.contains(focused)) origin?.focus({ preventScroll: true });
      dismiss();
    } else if (event.key === "Tab") {
      if (!event.shiftKey && !tooltip.contains(focused) && (!activeRow || focused === origin)) {
        event.preventDefault();
        addNote.focus({ preventScroll: true });
      } else if ((event.shiftKey && focused === addNote) ||
                 (!event.shiftKey && focused === (activeRow ? addNote : explain))) {
        // Continue tabbing in transcript order when leaving the body-level floating control.
        if (event.shiftKey) event.preventDefault();
        origin?.focus({ preventScroll: true });
        if (!event.shiftKey) dismiss();
      }
    }
  });
  viewport.addEventListener("scroll", () => {
    if (!tooltip.hidden && (!activeRow || excerpt.trigger.matches(":focus-visible"))) positionToolbar();
    else dismiss();
  }, { passive: true });
  window.addEventListener("resize", () => {
    if (!tooltip.hidden) positionToolbar();
  });

  tooltip.addEventListener("click", async (event) => {
    event.preventDefault();
    event.stopPropagation();
    const button = event.target.closest("button");
    if (!button || tooltip.hidden || !available()) return;
    // Read translated passages again in case the translation finished while hovering.
    const chosen = activeRow ? passageExcerpt(activeRow) : excerpt;
    dismiss();
    if (!chosen) return;
    if (button === addNote) openExcerptNote(chosen);
    else await showExplanation(chosen.text);
  });
}

let activeExplanationModal = null;
let activeExplanationTrigger = null;

function closeExplanation(modal = activeExplanationModal) {
  if (!modal) return;
  const trigger = activeExplanationModal === modal ? activeExplanationTrigger : null;
  if (activeExplanationModal === modal) {
    activeExplanationModal = null;
    activeExplanationTrigger = null;
  }
  if (modal.open && typeof modal.close === "function") {
    modal.close();
  }
  modal.remove?.();
  if (trigger?.isConnected && typeof trigger.focus === "function") {
    trigger.focus({ preventScroll: true });
  }
}

/**
 * Shows the explanation modal as a native <dialog> and fetches it from the configured AI provider.
 */
async function showExplanation(selectedText) {
  closeExplanation();
  activeExplanationTrigger = document.activeElement || null;
  const modal = document.createElement("dialog");
  modal.id = "explainModal";
  modal.className = "explain-dialog";
  modal.setAttribute?.("aria-labelledby", "explainModalTitle");
  const titleText = escapeHtml(uiT("explain", {}, "Explain"));
  const closeText = escapeHtml(uiT("close", {}, "Close"));
  const closeAria = escapeHtml(uiT("closeExplanation", {}, "Close explanation"));
  const analyzingText = escapeHtml(uiT("analyzing", {}, "Analyzing..."));
  modal.innerHTML = `
    <div class="explain-modal-header">
      <div class="explain-modal-title" id="explainModalTitle">${titleText}</div>
      <button class="explain-modal-close" id="closeExplain" type="button" aria-label="${closeAria}">${closeText}</button>
    </div>
    <div class="explain-selected-text">"${escapeHtml(selectedText.substring(0, 200))}${selectedText.length > 200 ? "..." : ""}"</div>
    <div class="explain-modal-content" id="explanationContent">
      <div class="explain-loading">
        <div class="loading-bar"></div>
        <span>${analyzingText}</span>
      </div>
    </div>
  `;

  document.body.appendChild(modal);
  activeExplanationModal = modal;
  modal.showModal?.();
  const contentDiv = modal.querySelector(".explain-modal-content");

  modal.querySelector(".explain-modal-close")?.addEventListener("click", () => closeExplanation(modal));
  modal.addEventListener("cancel", (event) => {
    event.preventDefault?.();
    closeExplanation(modal);
  });
  modal.addEventListener("click", (e) => {
    if (e.target === modal) closeExplanation(modal);
  });

  if (panelConfig && !panelConfig.hasAiKey) {
    contentDiv.textContent = uiT(
      "explainMissingKey",
      {},
      "Add your DeepSeek API key in Vistill Settings to explain this passage.",
    );
    return;
  }

  // Get some context around the selection from the transcript
  const transcriptContext = getTranscriptContext(selectedText);

  // Fetch explanation
  try {
    const result = await chrome.runtime.sendMessage({
      action: "explainSelection",
      selectedText: selectedText,
      transcriptContext: transcriptContext,
      videoTitle: currentVideoTitle,
    });

    if (!modal.isConnected) return;
    if (result.success) {
      contentDiv.innerHTML = `<div class="explain-text">${escapeHtml(result.explanation).replace(/\n\n/g, "</p><p>").replace(/\n/g, "<br>")}</div>`;
    } else {
      contentDiv.innerHTML = `<div class="explain-error">${escapeHtml(uiT("explainFailed", { error: result.error }, `Failed to get explanation: ${result.error}`))}</div>`;
    }
  } catch (error) {
    if (!modal.isConnected) return;
    contentDiv.innerHTML = `<div class="explain-error">${escapeHtml(uiT("explainError", { error: error.message }, `Error: ${error.message}`))}</div>`;
  }
}

/**
 * Gets surrounding context from the transcript for the selected text.
 */
function getTranscriptContext(selectedText) {
  const fullText = currentTranscriptText || "";
  const index = fullText.indexOf(selectedText);

  if (index === -1) return "";

  // Get 200 chars before and after
  const start = Math.max(0, index - 200);
  const end = Math.min(fullText.length, index + selectedText.length + 200);

  return fullText.substring(start, end);
}

// ============================================================
// CACHING
// ============================================================

// The worker already owns the transcript and overview. Merge only completed
// translations into the existing digest, respecting eviction or a manual clear.
async function updateCache() {
  const videoId = currentVideoId;
  if (!videoId || !currentTranscript) return;
  const paragraphCache = Object.fromEntries(
    [...transcriptParagraphCache].filter(([key]) => key.startsWith(`${videoId}:`)),
  );
  const interfaceCache = Object.fromEntries(
    [...interfaceTranslationCache].filter(([key]) => key.startsWith(`${videoId}:zh:overview:`)),
  );
  try {
    await YTD_DIGEST_CACHE.update(videoId, (entry) => ({
      ...entry,
      paragraphCache: { ...entry.paragraphCache, ...paragraphCache },
      interfaceCache: { ...Object.fromEntries(Object.entries(entry.interfaceCache || {})
        .filter(([key]) => key.startsWith(`${videoId}:zh:overview:`))), ...interfaceCache },
      timestamp: Date.now(),
    }));
  } catch (error) {
    console.error("Translation cache save error:", error);
  }
}

// ============================================================
// NOTES
// ============================================================

let savedNotes = [];
let allNotesScope = false;
let selectedNoteTopic = null;
let noteEditorSession = null;
let noteTopicInput = null;
let notesReadGeneration = 0;
let pendingNoteDeletion = null;
const UNDO_DELETE_MS = 5000;

function activeSavedNotes() {
  if (!pendingNoteDeletion) return savedNotes;
  return savedNotes.filter((note) => note.id !== pendingNoteDeletion.noteId);
}

function updateNotesTabCount() {
  const badge = document.getElementById("notesTabCount");
  if (!badge) return;
  const count = activeSavedNotes().length;
  badge.textContent = String(count);
  badge.hidden = count === 0;
}

function clearPendingNoteDeletionUi() {
  if (pendingNoteDeletion?.timer) {
    clearTimeout(pendingNoteDeletion.timer);
  }
  pendingNoteDeletion = null;
  const toast = document.getElementById("notesUndoToast");
  if (toast) toast.hidden = true;
}

async function commitPendingNoteDeletion() {
  if (!pendingNoteDeletion) return;
  const pending = pendingNoteDeletion;
  clearPendingNoteDeletionUi();
  try {
    const result = await chrome.runtime.sendMessage({ action: "deleteNote", noteId: pending.noteId });
    if (!result?.success) throw new Error(result?.error || uiT("couldNotDeleteNote", {}, "Could not delete note."));
  } catch (error) {
    const status = document.getElementById("notesStatus");
    if (status) status.textContent = error.message;
    renderNotes();
  }
}

function scheduleNoteDeletion(noteId) {
  if (!noteId) return;
  if (pendingNoteDeletion && pendingNoteDeletion.noteId !== noteId) {
    void commitPendingNoteDeletion();
  }
  clearPendingNoteDeletionUi();
  pendingNoteDeletion = {
    noteId,
    timer: setTimeout(() => {
      void commitPendingNoteDeletion();
    }, UNDO_DELETE_MS),
  };
  const toast = document.getElementById("notesUndoToast");
  const message = document.getElementById("notesUndoMessage");
  const undoBtn = document.getElementById("notesUndoBtn");
  if (message) message.textContent = uiT("noteDeleted", {}, "Note deleted");
  if (undoBtn) undoBtn.textContent = uiT("undo", {}, "Undo");
  if (toast) toast.hidden = false;
  renderNotes();
}

function undoNoteDeletion() {
  if (!pendingNoteDeletion) return;
  clearPendingNoteDeletionUi();
  renderNotes();
}

async function loadNotes() {
  const generation = ++notesReadGeneration;
  try {
    const result = await chrome.runtime.sendMessage({ action: "getNotes" });
    if (generation !== notesReadGeneration) return;
    if (!result?.success) throw new Error(result?.error || uiT("couldNotReadNotes", {}, "Could not read saved notes."));
    savedNotes = result.notes;
    renderNotes();
  } catch (error) {
    if (generation === notesReadGeneration) {
      document.getElementById("notesStatus").textContent = error.message;
    }
  }
}

function notesInView() {
  const notes = activeSavedNotes();
  if (!allNotesScope) return notes.filter((note) => note.videoId === currentVideoId);
  if (selectedNoteTopic === null) return notes;
  return notes.filter((note) => YTD_NOTE_EXPORT.topicKey(note.topic) === selectedNoteTopic);
}

let exportingNotes = false;
async function exportNotes() {
  const notes = notesInView();
  if (!notes.length || exportingNotes) return;
  const topic = allNotesScope
    ? (selectedNoteTopic === null ? null : (notes[0].topic || ""))
    : null;
  const button = document.getElementById("exportNotesBtn");
  const status = document.getElementById("notesStatus");
  exportingNotes = true;
  button.disabled = true;
  try {
    status.textContent = notes.some(note => note.hasScreenshot)
      ? uiT("preparingScreenshots", {}, "Preparing screenshots...")
      : "";
    await YTD_NOTE_EXPORT.download(notes, { topic, readScreenshot });
    status.textContent = "";
  } catch (error) {
    status.textContent = error.message;
  } finally {
    exportingNotes = false;
    button.disabled = !notesInView().length;
  }
}

async function readScreenshot(noteId) {
  const result = await chrome.runtime.sendMessage({ action: "getNoteScreenshot", noteId });
  if (!result?.success || !result.dataUrl?.startsWith("data:image/jpeg;base64,")) {
    throw new Error(result?.error || uiT("couldNotReadScreenshot", {}, "Could not read the saved screenshot."));
  }
  return result.dataUrl;
}

function renderNotes() {
  updateNotesTabCount();
  const notesList = document.getElementById("notesList");
  if (!notesList) return;

  const liveNotes = activeSavedNotes();
  const topics = new Map();
  const topicCounts = new Map();
  const unfiledLabel = uiT("unfiled", {}, "Unfiled");
  for (const note of liveNotes) {
    const key = YTD_NOTE_EXPORT.topicKey(note.topic);
    if (!topics.has(key)) topics.set(key, note.topic || unfiledLabel);
    topicCounts.set(key, (topicCounts.get(key) || 0) + 1);
  }
  const orderedTopics = [...topics].sort(([a], [b]) => {
    if (!a) return 1;
    if (!b) return -1;
    return a.localeCompare(b);
  });

  const suggestions = document.getElementById("noteTopicSuggestions");
  const topicSelect = document.getElementById("notesTopicFilter");
  topicSelect.replaceChildren(new Option(uiT("allTopics", {}, "All topics"), "null"));
  suggestions.replaceChildren();
  // Keep an emptied selection until the user chooses another topic. Moving the
  // last note out of a topic should never silently switch export to all notes.
  if (selectedNoteTopic !== null && !topics.has(selectedNoteTopic)) {
    orderedTopics.push([selectedNoteTopic, selectedNoteTopic || unfiledLabel]);
  }
  for (const [key, name] of orderedTopics) {
    const count = topicCounts.get(key) || 0;
    const label = count ? `${name} (${count})` : name;
    topicSelect.add(new Option(label, JSON.stringify(key)));
    if (key && topics.has(key)) suggestions.append(new Option(name, name));
  }
  topicSelect.value = JSON.stringify(selectedNoteTopic);

  const notes = notesInView();
  const tools = document.getElementById("notesTools");
  if (tools) tools.hidden = !allNotesScope && !notes.length;
  const topicWrap = document.getElementById("notesTopicWrap");
  if (topicWrap) topicWrap.hidden = !allNotesScope;
  const exportButton = document.getElementById("exportNotesBtn");
  exportButton.disabled = exportingNotes || !notes.length;
  exportButton.textContent = notes.some(note => note.hasScreenshot)
    ? uiT("exportZip", {}, "Export .zip")
    : uiT("exportMd", {}, "Export .md");
  if (!exportingNotes) document.getElementById("notesStatus").textContent = "";
  const notesIntro = document.getElementById("notesIntro");
  const viewingUnfiled = allNotesScope && selectedNoteTopic === "";
  notesIntro.hidden = notes.length > 0 && !viewingUnfiled;
  if (!notes.length) {
    notesIntro.textContent = allNotesScope && selectedNoteTopic !== null
      ? uiT("notesIntroEmptyTopic", {}, "No notes in this topic.")
      : uiT("notesIntroEmpty", {}, "Press N in the player to add a note or save a video frame.");
  } else if (viewingUnfiled) {
    notesIntro.textContent = uiT("notesIntroUnfiled", {}, "To file an excerpt, open Edit note and choose a topic.");
  }

  notesList.replaceChildren();
  if (allNotesScope && selectedNoteTopic === null) {
    for (const [key, name] of orderedTopics) {
      const heading = document.createElement("h3");
      heading.className = "note-topic-heading";
      heading.textContent = name;
      notesList.append(heading);
      for (const note of notes.filter((item) => YTD_NOTE_EXPORT.topicKey(item.topic) === key)) {
        notesList.append(renderNoteCard(note));
      }
    }
  } else {
    for (const note of notes) notesList.append(renderNoteCard(note));
  }
  if (resultTabIsActive("notes")) void translateNotesContent();
}

function renderNoteCard(note) {
  const card = document.createElement("article");
  const excerpt = note.text || note.rawText || "";
  const translationId = getNoteTranslationId(note);
  const isBilibili = YTD_SETTINGS?.isBilibiliVideoId?.(note.videoId);
  const platformBadge = allNotesScope
    ? `<span class="platform-pill">${escapeHtml(isBilibili ? uiT("platformBilibili", {}, "B站") : uiT("platformYouTube", {}, "YT"))}</span>`
    : "";
  const showTopicChip = Boolean(note.topic) && !(allNotesScope && selectedNoteTopic === null);
  const playTitle = escapeHtml(uiT("playFromTimestamp", {}, "Play from this timestamp"));
  const editLabel = escapeHtml(uiT("editNote", {}, "Edit note"));
  const copyLabel = escapeHtml(uiT("copyText", {}, "Copy"));
  const linkLabel = escapeHtml(uiT("copyTimestamp", {}, "Link"));
  const copyTitle = escapeHtml(uiT("copyTextTitle", {}, "Copy note text"));
  const linkTitle = escapeHtml(uiT("copyLinkTitle", {}, "Copy timestamp link"));
  const viewShotLabel = escapeHtml(uiT("viewScreenshot", {}, "View screenshot"));
  const deleteTitle = escapeHtml(uiT("deleteNote", {}, "Delete note"));
  card.className = "note-item";
  card.dataset.translationId = translationId;
  card.innerHTML = `
    <div class="note-header">
      <button class="note-timestamp" type="button" title="${playTitle}">${escapeHtml(note.timestamp)}</button>
      ${platformBadge}
      <span class="note-video-title">${escapeHtml(note.videoTitle)}</span>
    </div>
    ${showTopicChip ? `<span class="note-topic">${escapeHtml(note.topic)}</span>` : ""}
    ${note.annotation ? `<p class="note-annotation">${escapeHtml(note.annotation)}</p>` : ""}
    ${excerpt ? `<blockquote class="note-text">${renderLocalizedContent(excerpt, "notes", translationId)}</blockquote>` : ""}
    ${note.hasScreenshot ? `<details class="note-screenshot"><summary>${viewShotLabel}</summary><div class="screenshot-view"></div></details>` : ""}
    <div class="note-actions">
      <button class="note-action-btn note-edit" type="button">${editLabel}</button>
      <button class="note-action-btn note-copy-text" type="button" title="${copyTitle}">${copyLabel}</button>
      <button class="note-action-btn note-copy-link" type="button" title="${linkTitle}">${linkLabel}</button>
      <button class="note-delete" type="button" aria-label="Delete note" title="${deleteTitle}">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6M10 11v5m4-5v5"></path>
        </svg>
      </button>
    </div>
  `;
  card.querySelector(".note-timestamp").addEventListener("click", () => playNote(note));
  if (note.hasScreenshot) setupScreenshotViewer(card.querySelector(".note-screenshot"), note);
  card.querySelector(".note-edit").addEventListener("click", (event) => openNoteEditor(note, event.currentTarget));
  card.querySelector(".note-delete").addEventListener("click", () => {
    scheduleNoteDeletion(note.id);
  });

  for (const [selector, readText] of [
    [".note-copy-text", () => [note.annotation, getLocalizedPlainText(excerpt, "notes", translationId)].filter(Boolean).join("\n\n")],
    [".note-copy-link", () => note.timestampedUrl],
  ]) {
    const btn = card.querySelector(selector);
    if (!readText()) {
      btn.hidden = true;
      continue;
    }
    const label = btn.textContent;
    btn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(readText());
        btn.textContent = uiT("copied", {}, "Copied");
        setTimeout(() => { btn.textContent = label; }, 1500);
      } catch (error) {
        document.getElementById("notesStatus").textContent = error.message;
      }
    });
  }
  return card;
}

function setupScreenshotViewer(details, note) {
  const view = details.querySelector(".screenshot-view");
  let loading = false;
  details.addEventListener("toggle", async () => {
    if (!details.open || loading || view.childElementCount) return;
    loading = true;
    view.textContent = uiT("loadingScreenshot", {}, "Loading screenshot...");
    try {
      const url = await readScreenshot(note.id);
      const image = document.createElement("img");
      image.alt = `Video frame at ${note.timestamp} in ${note.videoTitle}`;
      image.src = url;
      const zoom = document.createElement("button");
      zoom.type = "button";
      zoom.className = "screenshot-zoom";
      zoom.setAttribute("aria-label", uiT("fullSizeScreenshot", {}, "Full-size screenshot"));
      zoom.setAttribute("aria-pressed", "false");
      zoom.addEventListener("click", () => {
        zoom.setAttribute("aria-pressed", String(zoom.classList.toggle("full-size")));
      });
      zoom.append(image);
      view.replaceChildren(zoom);
    } catch (error) {
      view.textContent = error.message;
    } finally {
      loading = false;
    }
  });

}

function openNoteEditor(note, trigger, capture = null) {
  const dialog = document.getElementById("noteEditor");
  if (dialog.open) return null;
  const session = { note, trigger, capture };
  noteEditorSession = session;
  document.getElementById("noteEditorHeading").textContent = capture
    ? uiT("editorHeadingAdd", {}, "Add note")
    : uiT("editorHeadingEdit", {}, "Edit note");
  document.getElementById("cancelNoteEdit").textContent = capture
    ? uiT("close", {}, "Close")
    : uiT("cancel", {}, "Cancel");
  document.getElementById("noteEditorQuote").textContent = note.text || note.rawText || "";
  document.getElementById("noteEditorSource").textContent = [note.videoTitle, note.timestamp].filter(Boolean).join(" · ");
  const topic = document.getElementById("noteTopic");
  const thoughts = document.getElementById("noteAnnotation");
  noteTopicInput ??= new NoteTopicInput(topic, document.getElementById("noteTopicOrigin"));
  noteTopicInput.reset(note);
  thoughts.value = note.annotation || "";
  topic.readOnly = thoughts.readOnly = false;
  document.getElementById("noteEditorStatus").textContent = capture
    ? uiT("savingExcerpt", {}, "Saving excerpt...")
    : "";
  const saveButton = document.getElementById("saveNoteEdit");
  saveButton.textContent = uiT("saveChanges", {}, "Save changes");
  saveButton.disabled = Boolean(capture);
  dialog.showModal();
  thoughts.focus();
  return session;
}

async function captureExcerpt(session) {
  const result = await chrome.runtime.sendMessage(session.capture);
  if (!result?.success || !result.note) {
    throw new Error(
      result?.message || result?.error || uiT("couldNotSaveExcerpt", {}, "Could not save the excerpt. Try again."),
    );
  }
  session.note = result.note;
  session.capture = null;
  if (session === noteEditorSession) {
    const stored = savedNotes.find(item => item.id === session.note.id);
    if (stored?.topicSource === "auto") session.note = { ...session.note, topic: stored.topic, topicSource: "auto" };
    noteTopicInput.apply(session.note);
  }
}

async function openExcerptNote({ text, seconds, trigger }) {
  const excerpt = text?.trim();
  if (!currentVideoId || !excerpt || !Number.isFinite(seconds)) return;
  const timestamp = Math.max(0, Math.floor(seconds));
  const note = {
    text: excerpt, videoTitle: currentVideoTitle,
    timestamp: Math.floor(timestamp / 60) + ":" + String(timestamp % 60).padStart(2, "0"),
  };
  const session = openNoteEditor(note, trigger, {
    action: "saveNote", captureId: crypto.randomUUID(), videoId: currentVideoId,
    videoTitle: currentVideoTitle, channelName: currentChannelName, timestamp, quoteText: excerpt,
  });
  if (!session) return;
  if (youtubeTabId !== null) {
    chrome.tabs.sendMessage(youtubeTabId, {
      action: "pauseForNote", videoId: session.capture.videoId,
    }, { frameId: 0 }).catch(error => debugLog("Cannot pause this video:", error.message));
  }
  const status = document.getElementById("noteEditorStatus");
  const saveButton = document.getElementById("saveNoteEdit");
  try {
    await captureExcerpt(session);
    if (noteEditorSession === session) status.textContent = uiT("excerptSaved", {}, "Excerpt saved");
  } catch (error) {
    if (noteEditorSession === session) {
      status.textContent = error.message;
      saveButton.textContent = uiT("retrySave", {}, "Retry save");
    }
  } finally {
    if (noteEditorSession === session) saveButton.disabled = false;
  }
}

async function submitNoteEdit(event) {
  event.preventDefault();
  const session = noteEditorSession;
  const saveButton = document.getElementById("saveNoteEdit");
  if (!session || saveButton.disabled) return;
  saveButton.disabled = true;
  const dialog = document.getElementById("noteEditor");
  const topicField = document.getElementById("noteTopic");
  const thoughtsField = document.getElementById("noteAnnotation");
  try {
    if (session.capture) await captureExcerpt(session);
    if (noteEditorSession !== session || !dialog.open) return;
    const note = session.note;
    const topic = topicField.value;
    const annotation = thoughtsField.value;
    const previous = { annotation: note.annotation || "", topic: note.topic || "" };
    if (noteTopicInput.edited || annotation !== previous.annotation) {
      topicField.readOnly = thoughtsField.readOnly = true;
      const result = await chrome.runtime.sendMessage({
        action: "updateNote", noteId: note.id, topic, annotation, previous, topicEdited: noteTopicInput.edited,
      });
      if (!result?.success) {
        throw new Error(result?.error || uiT("couldNotSaveChanges", {}, "Could not save changes."));
      }
    }
    if (noteEditorSession === session && dialog.open) dialog.close();
  } catch (error) {
    if (noteEditorSession === session) document.getElementById("noteEditorStatus").textContent = error.message;
  } finally {
    if (noteEditorSession === session) {
      topicField.readOnly = thoughtsField.readOnly = false;
      saveButton.disabled = false;
    }
  }
}

// ============================================================
// AUTO-SCROLL: Follow video playback in transcript
// ============================================================
// While a video plays, the transcript automatically scrolls to show which
// 30-second chunk is currently being spoken. If the user manually scrolls
// (e.g., to read ahead), auto-scroll pauses and a "Follow playback" button
// appears so they can resume it. Highlight always stays active regardless.

/**
 * Starts polling the video's current time and highlighting/scrolling
 * to the matching transcript entry.
 */
function startPlaybackTracking() {
  if (!transcriptTabIsActive() || !currentTranscript?.length) return;

  // Don't restart if already tracking (preserves user's auto-scroll state)
  if (autoScrollInterval) return;

  const willRestoreReadingPosition =
    pendingTranscriptViewState?.videoId === currentVideoId;
  autoScrollEnabled = !willRestoreReadingPosition;
  document.getElementById("followPlaybackBtn").style.display =
    willRestoreReadingPosition ? "block" : "none";

  // Poll video time every 500ms
  autoScrollInterval = setInterval(() => playbackTrackingTick(), 500);

  // Listen for manual scrolls on the content area
  const contentArea = document.getElementById("contentArea");
  contentArea.removeEventListener("scroll", onContentAreaScroll);
  contentArea.addEventListener("scroll", onContentAreaScroll);
}

/**
 * Stops playback tracking entirely. Called when leaving transcript tab,
 * starting a new digest, or leaving results state.
 */
function stopPlaybackTracking() {
  if (autoScrollInterval) {
    clearInterval(autoScrollInterval);
    autoScrollInterval = null;
  }
  autoScrollEnabled = true; // Reset for next time
  lastAutoScrollTime = 0;
  document.getElementById("followPlaybackBtn").style.display = "none";

  // Remove active highlights
  document
    .querySelectorAll(".transcript-entry.active-playback")
    .forEach((el) => {
      el.classList.remove("active-playback");
    });
}

/**
 * One tick of the playback tracker. Gets current video time from the
 * YouTube tab and highlights + scrolls to the matching transcript entry.
 */
async function playbackTrackingTick() {
  try {
    const generation = digestGeneration;
    const response = await chrome.tabs.sendMessage(youtubeTabId, {
      action: "getCurrentTime", videoId: currentVideoId,
    });
    if (response && generation === digestGeneration) highlightActiveEntry(response.currentTime || 0);
  } catch (error) {
    // Silently ignore: video tab might be closed or navigated away
  }
}

/**
 * Scrolls the transcript to the entry currently being spoken (the one
 * carrying the active-playback highlight). Returns false if nothing is
 * highlighted yet. Stamps lastAutoScrollTime BEFORE scrolling so the scroll
 * events from our own smooth animation aren't mistaken for the user
 * scrolling away (which would re-disable auto-scroll immediately).
 */
function scrollToActiveEntry() {
  const activeEntry = document.querySelector(
    "#transcriptList .transcript-entry.active-playback",
  );
  if (!activeEntry) return false;

  lastAutoScrollTime = Date.now();
  activeEntry.scrollIntoView({ behavior: "smooth", block: "center" });
  return true;
}

/**
 * Finds the transcript entry matching the current playback time,
 * highlights it, and scrolls to it (if auto-scroll is enabled).
 *
 * @param {number} currentSeconds - Current video playback time in seconds
 */
function highlightActiveEntry(currentSeconds) {
  const transcriptList = document.getElementById("transcriptList");
  if (!transcriptList) return;

  const entries = transcriptList.querySelectorAll(".transcript-entry");
  if (entries.length === 0) return;

  // Find the entry whose time range contains the current playback time
  let activeEntry = null;
  entries.forEach((entry, index) => {
    const entrySeconds = parseInt(entry.dataset.seconds);
    const nextEntry = entries[index + 1];
    const nextSeconds = nextEntry
      ? parseInt(nextEntry.dataset.seconds)
      : Infinity;

    if (currentSeconds >= entrySeconds && currentSeconds < nextSeconds) {
      activeEntry = entry;
    }
  });

  if (!activeEntry) return;

  // Skip if this entry is already highlighted (no DOM thrashing)
  if (activeEntry.classList.contains("active-playback")) return;

  // Remove old highlight, add new one
  entries.forEach((e) => e.classList.remove("active-playback"));
  activeEntry.classList.add("active-playback");

  // Only scroll if auto-scroll is enabled
  if (autoScrollEnabled && !transcriptActions?.isReading() &&
      !hasNonCollapsedTextSelection() && !document.querySelector("dialog[open], #explainModal")) {
    lastAutoScrollTime = Date.now();
    activeEntry.scrollIntoView({ behavior: "smooth", block: "center" });
  }
}

/**
 * Scroll event handler for the content area.
 * Detects manual scrolling and disables auto-scroll so the user
 * can read at their own pace without being yanked back.
 */
function onContentAreaScroll() {
  scheduleTranscriptViewStateSave();

  // Ignore scroll events within 1 second of a programmatic scroll
  // (smooth scroll animations can last longer than a simple boolean flag)
  if (Date.now() - lastAutoScrollTime < 1000) return;

  // User scrolled manually: disable auto-scroll and show the button
  if (autoScrollEnabled && autoScrollInterval) {
    autoScrollEnabled = false;
    document.getElementById("followPlaybackBtn").style.display = "block";
  }
}

/**
 * Uses session storage when it is available. Local storage is a safe fallback
 * for older test or browser environments that do not expose session storage.
 */
function getTranscriptViewStateStorage() {
  return chrome.storage.session || chrome.storage.local;
}

// All side panels share each legacy per-video preference map. Serialize its
// read and write so two videos opened in different windows retain both entries.
function saveRecentVideoState(storage, key, videoId, value, limit) {
  const write = async () => {
    const result = await storage.get(key);
    const states = { ...result?.[key], [videoId]: { ...value, updatedAt: Date.now() } };
    const recent = Object.fromEntries(Object.entries(states)
      .sort(([, a], [, b]) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, limit));
    await storage.set({ [key]: recent });
  };
  const locks = globalThis.navigator?.locks;
  return locks ? locks.request(key, write) : write();
}

/**
 * Reads one video's last visible transcript position.
 */
async function loadTranscriptViewState(videoId) {
  if (!videoId) return null;
  try {
    const result = await getTranscriptViewStateStorage().get(
      TRANSCRIPT_VIEW_STATE_KEY,
    );
    const state = result?.[TRANSCRIPT_VIEW_STATE_KEY]?.[videoId];
    const scrollTop = Number(state?.scrollTop);
    if (!Number.isFinite(scrollTop) || scrollTop < 0) return null;
    return { videoId, scrollTop };
  } catch (error) {
    debugLog("Reading position load error", error);
    return null;
  }
}

/**
 * Stores positions for a small recent set of videos. This prevents one value
 * from growing without a limit during a long Chrome session.
 */
async function saveTranscriptViewState(videoId, scrollTop) {
  if (!videoId || !Number.isFinite(scrollTop) || scrollTop < 0) return;
  try {
    await saveRecentVideoState(getTranscriptViewStateStorage(), TRANSCRIPT_VIEW_STATE_KEY,
      videoId, { scrollTop }, 20);
  } catch (error) {
    debugLog("Reading position save error", error);
  }
}

/**
 * Saves the visible position after scrolling stops. Capturing the video ID and
 * position now prevents a later video change from writing the wrong state.
 */
function scheduleTranscriptViewStateSave() {
  if (
    isRestoringTranscriptView ||
    !currentVideoId ||
    !transcriptTabIsActive()
  ) {
    return;
  }
  const contentArea = document.getElementById("contentArea");
  if (!contentArea) return;

  const videoId = currentVideoId;
  const scrollTop = contentArea.scrollTop;
  lastTranscriptScrollTop = scrollTop;
  clearTimeout(transcriptViewStateSaveTimer);
  transcriptViewStateSaveTimer = setTimeout(() => {
    void saveTranscriptViewState(videoId, scrollTop);
  }, 150);
}

/**
 * Saves immediately before the panel closes.
 */
function saveCurrentTranscriptViewState() {
  const contentArea = document.getElementById("contentArea");
  if (!currentVideoId || !contentArea) return Promise.resolve();
  clearTimeout(transcriptViewStateSaveTimer);
  if (transcriptTabIsActive()) captureCurrentTranscriptScrollTop();
  return saveTranscriptViewState(currentVideoId, lastTranscriptScrollTop);
}

/**
 * Returns true only while the Transcript tab is the visible results panel.
 */
function transcriptTabIsActive() {
  return resultTabIsActive("transcript");
}

function resultTabIsActive(tabName) {
  return !document.hidden && tabName === activePanelTab &&
    (digestState === "results" || (tabName === "notes" && Boolean(currentVideoId)));
}

/**
 * Copies the shared scroll area's current value into transcript-only state.
 */
function captureCurrentTranscriptScrollTop() {
  const contentArea = document.getElementById("contentArea");
  if (contentArea) lastTranscriptScrollTop = contentArea.scrollTop;
}

/**
 * Restores the saved position after the transcript becomes visible. Follow
 * Playback stays paused, so the next timer tick cannot move the panel again.
 */
function restorePendingTranscriptViewState(videoId) {
  const state = pendingTranscriptViewState;
  if (!state || state.videoId !== videoId) return;
  const contentArea = document.getElementById("contentArea");

  requestAnimationFrame(() => {
    if (currentVideoId !== videoId || pendingTranscriptViewState !== state ||
        !transcriptTabIsActive() || !contentArea) return;
    pendingTranscriptViewState = null;

    isRestoringTranscriptView = true;
    lastAutoScrollTime = Date.now();
    autoScrollEnabled = false;
    contentArea.scrollTop = state.scrollTop;
    lastTranscriptScrollTop = state.scrollTop;
    document.getElementById("followPlaybackBtn").style.display = "block";
    requestAnimationFrame(() => {
      isRestoringTranscriptView = false;
    });
  });
}

// ============================================================
// UNIVERSAL DISPLAY LANGUAGE: Original / Chinese / aligned bilingual
// ============================================================

async function loadDisplayLanguageMode(videoId) {
  if (!videoId) return "original";
  try {
    const stored = await chrome.storage.local.get(DISPLAY_LANGUAGE_MODE_KEY);
    const mode = stored?.[DISPLAY_LANGUAGE_MODE_KEY]?.[videoId]?.mode;
    return DISPLAY_LANGUAGE_MODES.has(mode) ? mode : "original";
  } catch (error) {
    return "original";
  }
}

async function saveDisplayLanguageMode(videoId, mode) {
  if (!videoId || !DISPLAY_LANGUAGE_MODES.has(mode)) return;
  await saveRecentVideoState(chrome.storage.local, DISPLAY_LANGUAGE_MODE_KEY, videoId, { mode }, 50);
}

function getActiveTranscriptSegments() {
  return groupTranscriptEntries(currentTranscript || []);
}

function transcriptTranslationCacheKey(segment) {
  return `${currentVideoId}:zh:semantic:${segment.id}`;
}

function setTranscriptModeButtons(mode) {
  document.querySelectorAll(".transcript-mode-btn").forEach((button) => {
    const active = button.dataset.transcriptMode === mode;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
}

async function handleDisplayLanguageModeChange(mode) {
  if (!DISPLAY_LANGUAGE_MODES.has(mode)) return;
  if (mode === currentTranscriptMode && !pendingVideoPreferences?.restoreMode) return;
  if (pendingVideoPreferences) pendingVideoPreferences.restoreMode = false;

  hideTranscriptActions();
  currentTranscriptMode = mode;
  void saveDisplayLanguageMode(currentVideoId, mode).catch(error => debugLog("Display preference save failed", error));
  if (mode !== "original") interfaceTranslationFailures.clear();
  translationGeneration += 1;
  interfaceTranslationInFlight = new Set();
  if (transcriptScrollObserver) transcriptScrollObserver.disconnect();
  transcriptScrollObserver = null;
  setTranscriptModeButtons(mode);
  document.getElementById("transcriptModeNotice").textContent = "";

  if (mode === "original") renderTranscript();
  if (currentAnalysis) renderAnalysisResults(currentAnalysis);
  if (savedNotes.length) renderNotes();
  if (activePanelTab === "transcript") translateVisibleTab("transcript");
}

function renderTranscriptSegmentContent(segment, mode, translated, error) {
  const original = renderSubtitleInlineMarkup(segment.text);
  let translationHtml = "";
  if (translated) {
    translationHtml = renderSubtitleInlineMarkup(translated);
  } else if (error) {
    translationHtml = `${escapeHtml(error)}<button class="translation-retry-btn" type="button">Retry</button>`;
  } else {
    translationHtml = "Waiting for translation…";
  }

  if (mode === "bilingual") {
    return `<span class="transcript-copy"><span class="transcript-original">${original}</span><span class="transcript-translation ${translated ? "" : error ? "translation-error" : "translation-pending"}">${translationHtml}</span></span>`;
  }

  return `<span class="transcript-copy"><span class="transcript-translation ${translated ? "" : error ? "translation-error" : "translation-pending"}">${translationHtml}</span></span>`;
}

function renderTranscriptModeRows(segments, mode) {
  const transcriptList = document.getElementById("transcriptList");
  if (!transcriptList) return [];
  hideTranscriptActions();
  transcriptList.innerHTML = "";

  const existingBadge = document.getElementById("transcriptSourceBadge");
  if (existingBadge) existingBadge.remove();

  const rows = [];
  segments.forEach((segment, index) => {
    const div = document.createElement("div");
    const cached = transcriptParagraphCache.get(
      transcriptTranslationCacheKey(segment),
    );
    div.className = `transcript-entry ${cached ? "translated" : "translating"}`;
    div.dataset.seconds = segment.start;
    div.dataset.segmentId = segment.id;
    div.dataset.segmentIndex = index;

    const minutes = Math.floor(segment.start / 60);
    const seconds = Math.floor(segment.start % 60);
    const timestamp = `${minutes}:${String(seconds).padStart(2, "0")}`;
    div.innerHTML = `
      ${transcriptTimeButton(timestamp)}
      ${renderTranscriptSegmentContent(segment, mode, cached, "")}
    `;
    div.addEventListener("click", (event) =>
      seekFromTranscriptEntryClick(event, segment.start),
    );
    transcriptList.appendChild(div);
    rows.push(div);
  });

  // Bilingual mode can find source text before each translation arrives.
  refreshTranscriptSearch({ preserveIndex: false, scroll: false });

  startPlaybackTracking();
  return rows;
}

/**
 * Rebuilds a provider response in source order. Unknown IDs are ignored and
 * missing IDs remain explicit errors, never positional guesses.
 */
function alignTranslatedSegmentBatch(sourceSegments, responseSegments) {
  const translatedById = new Map();
  if (Array.isArray(responseSegments)) {
    responseSegments.forEach((item) => {
      if (!item || typeof item.id !== "string" || typeof item.text !== "string")
        return;
      const text = item.text.trim();
      if (text && !translatedById.has(item.id)) {
        translatedById.set(item.id, text);
      }
    });
  }

  return sourceSegments.map((segment) => ({
    id: segment.id,
    text: translatedById.get(segment.id) || "",
    error: translatedById.has(segment.id) ? "" : "Translation unavailable.",
  }));
}

function updateTranslatedRow(segment, index, alignedItem, generation) {
  if (generation !== translationGeneration) return;
  const row = document.querySelector(
    `.transcript-entry[data-segment-id="${CSS.escape(segment.id)}"]`,
  );
  if (!row) return;

  if (alignedItem.text) {
    transcriptParagraphCache.set(
      transcriptTranslationCacheKey(segment),
      alignedItem.text,
    );
  }

  const copy = row.querySelector(".transcript-copy");
  if (copy) {
    copy.outerHTML = renderTranscriptSegmentContent(
      segment,
      currentTranscriptMode,
      alignedItem.text,
      alignedItem.error,
    );
  }
  row.classList.toggle("translated", !!alignedItem.text);
  row.classList.toggle("translating", false);
  row.classList.toggle("translation-failed", !alignedItem.text);
  transcriptActions?.refreshTranslation(row);

  const retry = row.querySelector(".translation-retry-btn");
  if (retry) {
    ["mousedown", "mouseup"].forEach((eventName) => {
      retry.addEventListener(eventName, (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
    });
    retry.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      retryTranslationSegment(index, generation);
    });
  }
}

let activeTranslationQueue = null;
const pendingTranscriptTranslations = new Map();

// An observer and a newly opened Transcript view can need overlapping batches.
// Share the individual results, including when only part of a batch overlaps.
function sharedTranscriptTranslations(sourceBatch, videoId, targetLanguage) {
  const entries = sourceBatch.map(segment => ({
    segment,
    key: JSON.stringify([videoId, targetLanguage, segment.id, segment.text]),
  }));
  const missing = entries.filter(({ key }) => !pendingTranscriptTranslations.has(key));
  if (missing.length) {
    const sources = missing.map(({ segment }) => ({ id: segment.id, text: segment.text }));
    const batch = sendTranslationMessage({
      action: "translateContent", contentType: "transcriptBatch",
      targetLanguage, videoTitle: currentVideoTitle, content: { segments: sources },
    }).then(result => {
      if (!result?.success) throw new Error(result?.error || "Translation failed.");
      return alignTranslatedSegmentBatch(sources, result.translatedContent?.segments);
    }).catch(error => sources.map(({ id }) => ({ id, text: "", error: error.message || "Translation failed." })));
    missing.forEach(({ key }, index) => {
      const item = batch.then(results => results[index]);
      pendingTranscriptTranslations.set(key, item);
      void item.then(() => pendingTranscriptTranslations.delete(key));
    });
  }
  return Promise.all(entries.map(({ key }) => pendingTranscriptTranslations.get(key)));
}

async function requestTranscriptTranslationBatch(
  indices,
  segments,
  generation,
  videoId,
  mode,
) {
  const sourceBatch = indices.map((index) => segments[index]);
  setTranslatingSpinner(true);
  try {
    const aligned = await sharedTranscriptTranslations(sourceBatch, videoId, "zh");

    const isStale =
      generation !== translationGeneration ||
      videoId !== currentVideoId ||
      mode !== currentTranscriptMode;
    if (isStale) return;

    aligned.forEach((item, batchIndex) => {
      updateTranslatedRow(
        sourceBatch[batchIndex],
        indices[batchIndex],
        item,
        generation,
      );
    });
    refreshTranscriptSearch({ preserveIndex: true, scroll: false });
    await updateCache();
  } catch (error) {
    if (generation !== translationGeneration) return;
    sourceBatch.forEach((segment, batchIndex) => {
      updateTranslatedRow(
        segment,
        indices[batchIndex],
        { id: segment.id, text: "", error: error.message || "Translation failed." },
        generation,
      );
    });
    refreshTranscriptSearch({ preserveIndex: true, scroll: false });
  } finally {
    setTranslatingSpinner(false);
  }
}

function retryTranslationSegment(index, generation) {
  if (generation !== translationGeneration || !activeTranslationQueue) return;
  const row = document.querySelector(
    `.transcript-entry[data-segment-index="${index}"]`,
  );
  if (row) {
    row.classList.add("translating");
    row.classList.remove("translation-failed");
    const translation = row.querySelector(".transcript-translation");
    if (translation) {
      translation.className = "transcript-translation translation-pending";
      translation.textContent = "Retrying…";
    }
  }
  activeTranslationQueue.enqueue(index, true);
}

/**
 * Renders immediately, translates the first small batch, then observes the
 * remaining rows. Batches are sequential so the provider is never flooded.
 */
async function translateTranscript() {
  const segments = getActiveTranscriptSegments();
  if (!segments.length || currentTranscriptMode === "original") return;

  const generation = translationGeneration;
  const videoId = currentVideoId;
  const mode = currentTranscriptMode;
  if (transcriptScrollObserver) transcriptScrollObserver.disconnect();
  const nativeChinese = /^(?:ai-)?zh(?:$|-(?:hans|cn|sg)(?:-|$))/i.test(currentTranscriptLanguage || "");
  if (nativeChinese || (panelConfig && !panelConfig.hasAiKey)) {
    renderTranscript();
    document.getElementById("transcriptModeNotice").textContent = nativeChinese
      ? uiT("transcriptAlreadyZh", {}, "This subtitle track is already in Chinese. Showing its original text.")
      : uiT("transcriptNeedKey", {}, "Showing original subtitles. Add your DeepSeek API key in Vistill Settings to translate them.");
    return;
  }

  const rows = renderTranscriptModeRows(segments, mode);
  const queue = [];
  const queued = new Set();
  let processing = false;

  const processNext = async () => {
    if (processing || queue.length === 0 || generation !== translationGeneration ||
        !transcriptTabIsActive() || activeTranslationQueue?.enqueue !== enqueue)
      return;
    processing = true;
    const indices = queue.splice(0, TRANSLATION_BATCH_SIZE);
    try {
      const untranslated = indices.filter(index => !transcriptParagraphCache.has(transcriptTranslationCacheKey(segments[index])));
      if (untranslated.length) {
        await requestTranscriptTranslationBatch(untranslated, segments, generation, videoId, mode);
      }
    } finally {
      indices.forEach((index) => queued.delete(index));
      processing = false;
      if (queue.length && generation === translationGeneration) processNext();
    }
  };

  const enqueue = (index, force = false) => {
    if (!Number.isInteger(index) || !segments[index]) return;
    const cached = transcriptParagraphCache.has(
      transcriptTranslationCacheKey(segments[index]),
    );
    if ((!force && cached) || queued.has(index)) return;
    queue.push(index);
    queued.add(index);
    // Let all entries reported in the same viewport turn collect before the
    // worker starts, producing one small contextual multi-segment request.
    Promise.resolve().then(processNext);
  };
  activeTranslationQueue = { enqueue };

  transcriptScrollObserver = new IntersectionObserver(
    (observerEntries) => {
      observerEntries
        .filter((entry) => entry.isIntersecting)
        .sort(
          (a, b) =>
            Number(a.target.dataset.segmentIndex) -
            Number(b.target.dataset.segmentIndex),
        )
        .forEach((entry) => enqueue(Number(entry.target.dataset.segmentIndex)));
    },
    {
      root: document.getElementById("contentArea"),
      rootMargin: "320px 0px",
      threshold: 0,
    },
  );

  rows.forEach((row, index) => {
    if (!row.classList.contains("translated")) transcriptScrollObserver.observe(row);
    if (index < TRANSLATION_BATCH_SIZE) enqueue(index);
  });
}

function setTranslatingSpinner(show) {
  if (show) translationWorkCount += 1;
  else translationWorkCount = Math.max(0, translationWorkCount - 1);
  const isTranslating = translationWorkCount > 0;
  const spinner = document.getElementById("langSpinner");
  if (spinner) spinner.classList.toggle("visible", isTranslating);
}

// Pure helpers are exposed for the repository's Node tests. The extension does
// not read this object at runtime.
globalThis.__YTD_TRANSCRIPT_TESTING__ = {
  sendTranslationMessage,
  groupTranscriptEntries,
  splitOversizedThought,
  alignTranslatedSegmentBatch,
  findLiteralTranscriptMatches,
  loadTranscriptViewState,
  saveTranscriptViewState,
  loadDisplayLanguageMode,
  saveDisplayLanguageMode,
  getNavigationUrl,
  renderSubtitleInlineMarkup,
  renderTranscriptSegmentContent,
};
